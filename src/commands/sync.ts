import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { loadConfig, ensureSaveDirectory } from "../config/loader.js";
import { loadSecret, tryLoadSecret } from "../config/keychain.js";
import { PlaudClient } from "../plaud/client.js";
import { regionBaseUrl } from "../plaud/regions.js";
import { extensionFromFullname, hasTranscript, isDownloadable } from "../plaud/types.js";
import { DB } from "../storage/db.js";
import {
  ClaudeTitleGenerator,
  FallbackTitleGenerator,
  type TitleGenerator,
} from "../title/generate.js";
import {
  buildTranscriptText,
  extractSummaryText,
  segmentsToMarkdown,
} from "../title/transcript.js";
import { UnauthorizedError, ConfigError, PlaudApiError } from "../utils/errors.js";
import { createLogger } from "../utils/logger.js";
import { APP_DIR } from "../utils/paths.js";
import { nextAvailablePath, sanitizeTitle } from "../utils/sanitize.js";

export interface SyncResult {
  exitCode: number;
  newFiles: Array<{ file_id: string; saved_path: string; title: string }>;
  errorMessage?: string;
}

export interface SyncOptions {
  dryRun?: boolean;
}

export async function syncCommand(opts: SyncOptions = {}): Promise<SyncResult> {
  const cfg = loadConfig();
  const logger = createLogger({ level: cfg.logLevel });

  const jwt = await loadSecret("jwt");
  const anthropicKey = await tryLoadSecret("anthropic-key");

  ensureSaveDirectory(cfg.saveDirectory);
  ensureTmpDir();

  const db = new DB();
  const runId = db.startSyncRun();

  const result: SyncResult = { exitCode: 0, newFiles: [] };

  try {
    const client = new PlaudClient({
      baseUrl: regionBaseUrl(cfg.region),
      token: jwt,
      logger,
    });

    const titleGen: TitleGenerator = anthropicKey
      ? new ClaudeTitleGenerator({
          apiKey: anthropicKey,
          model: cfg.claudeModel,
          logger,
        })
      : new FallbackTitleGenerator();

    logger.info({ event: "sync_start", runId, region: cfg.region }, "sync 開始");

    const all = await client.listFiles();

    const processedIds = db.listProcessedIds();
    const pending = all.filter(
      (f) => !processedIds.has(f.id) && isDownloadable(f),
    );

    logger.info(
      {
        event: "pending_scan",
        total_listed: all.length,
        pending: pending.length,
      },
      "未処理ファイル抽出",
    );

    for (const summary of pending) {
      try {
        // /file/ の応答に trans_result と ai_content が既に含まれているので detail 追加取得は不要
        const file = summary;
        const recordedAt = new Date(file.start_time); // ミリ秒
        const durationMs = file.duration ?? 0;

        const datePart = formatDate(recordedAt);
        const timePart = formatTime(recordedAt);

        const hasTrans = hasTranscript(file);
        const transcriptText = hasTrans ? buildTranscriptText(file) : "";
        const summaryText = hasTrans ? extractSummaryText(file) : undefined;
        // トランスクリプトが無ければ Claude を呼ばずに PLAUD 側タイトルをそのまま使う
        const generatedTitleRaw = hasTrans
          ? await titleGen.generate({
              transcript: transcriptText,
              summary: summaryText,
              recordedAt,
              fallbackTitle: file.filename || summary.filename || "untitled",
            })
          : (file.filename || summary.filename || "untitled");
        const generatedTitle = sanitizeTitle(generatedTitleRaw);

        const ext = extensionFromFullname(file.fullname || summary.fullname);
        const fileName = `${datePart}_${timePart}_${generatedTitle}${ext}`;
        const desiredPath = path.join(cfg.saveDirectory, fileName);
        const finalPath = nextAvailablePath(desiredPath, (p) => fs.existsSync(p));

        if (opts.dryRun) {
          logger.info(
            {
              event: "dry_run_plan",
              file_id: summary.id,
              saved_path: finalPath,
              title: generatedTitle,
            },
            "dry-run: ダウンロードせず計画のみ",
          );
          result.newFiles.push({
            file_id: summary.id,
            saved_path: finalPath,
            title: generatedTitle,
          });
          continue;
        }

        // 並列 sync（launchd + 手動）で tmp ファイルを取り合わないよう PID を挟む。
        // 併せて、ダウンロード直前にも processed_files を再チェックして二重 DL を避ける。
        if (db.isProcessed(summary.id)) {
          logger.debug({ file_id: summary.id }, "他プロセスで処理済み、スキップ");
          continue;
        }
        const tmpPath = path.join(getTmpDir(), `${summary.id}.${process.pid}${ext}.part`);
        try {
          await client.downloadAudio(summary.id, tmpPath);
          // rename 直前にも最終チェック（他プロセスが先にリネーム完了しているかも）
          if (db.isProcessed(summary.id)) {
            try { fs.unlinkSync(tmpPath); } catch {}
            continue;
          }
          fs.renameSync(tmpPath, finalPath);
        } catch (err) {
          if (fs.existsSync(tmpPath)) {
            try { fs.unlinkSync(tmpPath); } catch {}
          }
          throw err;
        }

        // Markdown は文字起こし or AI 要約がある場合だけ出す（空の .md を作らない）
        if (cfg.transcriptMd && hasTrans) {
          const md = segmentsToMarkdown({
            title: generatedTitle,
            recordedAt,
            durationMs,
            segments: file.trans_result ?? [],
            summary: summaryText,
          });
          const mdPath = finalPath.replace(/\.[^.]+$/, ".md");
          fs.writeFileSync(mdPath, md, { encoding: "utf-8", mode: 0o600 });
        }

        const stat = fs.statSync(finalPath);
        db.markProcessed({
          file_id: summary.id,
          plaud_title: file.filename || summary.filename || null,
          generated_title: generatedTitle,
          recorded_at: recordedAt.toISOString(),
          duration_seconds: Math.round(durationMs / 1000),
          saved_path: finalPath,
          file_size_bytes: stat.size,
          transcript_hash: hashText(transcriptText),
          raw_metadata: JSON.stringify({
            filename: file.filename,
            fullname: file.fullname,
            filesize: file.filesize,
            duration_ms: durationMs,
          }),
        });

        logger.info(
          {
            event: "file_saved",
            file_id: summary.id,
            saved_path: finalPath,
            title: generatedTitle,
            size: stat.size,
          },
          "保存完了",
        );

        result.newFiles.push({
          file_id: summary.id,
          saved_path: finalPath,
          title: generatedTitle,
        });
      } catch (err) {
        if (err instanceof UnauthorizedError) throw err;
        logger.error(
          { event: "file_failed", file_id: summary.id, err: String(err) },
          "個別ファイル処理失敗、次へ",
        );
      }
    }

    db.finishSyncRun(runId, { exitCode: 0, newFiles: result.newFiles.length });
    logger.info(
      { event: "sync_done", new_files: result.newFiles.length },
      "sync 完了",
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (err instanceof UnauthorizedError) {
      result.exitCode = 3;
    } else if (err instanceof ConfigError) {
      result.exitCode = 1;
    } else if (err instanceof PlaudApiError) {
      result.exitCode = 2;
    } else {
      result.exitCode = 10;
    }
    result.errorMessage = msg;
    db.finishSyncRun(runId, {
      exitCode: result.exitCode,
      newFiles: result.newFiles.length,
      errorMessage: msg,
    });
    logger.error({ event: "sync_failed", err: msg, exitCode: result.exitCode }, "sync 失敗");
  } finally {
    db.close();
  }

  console.log(JSON.stringify({
    new_files: result.newFiles.length,
    files: result.newFiles,
    exit_code: result.exitCode,
    ...(result.errorMessage ? { error: result.errorMessage } : {}),
  }, null, 2));

  return result;
}

function ensureTmpDir(): void {
  const dir = getTmpDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function getTmpDir(): string {
  return path.join(APP_DIR, "tmp");
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatTime(d: Date): string {
  const h = String(d.getHours()).padStart(2, "0");
  const m = String(d.getMinutes()).padStart(2, "0");
  return `${h}-${m}`;
}

function hashText(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
}
