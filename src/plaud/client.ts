import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { PlaudApiError, UnauthorizedError } from "../utils/errors.js";
import { maskToken, type Logger } from "../utils/logger.js";
import { withRetry } from "../utils/retry.js";
import {
  PlaudFileDetailResponseSchema,
  PlaudFileListResponseSchema,
  PlaudTempUrlResponseSchema,
  type PlaudFileDetail,
  type PlaudFileSummary,
  type PlaudTempUrlResponse,
} from "./types.js";

export interface PlaudClientOptions {
  baseUrl: string;
  token: string;
  logger: Logger;
  fetchImpl?: typeof globalThis.fetch;
}

// PLAUD 非公式 API クライアント。
// openplaud/openplaud の実装と実サーバーへの curl 検証で確認したエンドポイントを使う。
export class PlaudClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly logger: Logger;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(opts: PlaudClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.token = opts.token.replace(/^bearer\s+/i, "").trim();
    this.logger = opts.logger;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  // ファイル一覧: GET /file
  // /file/simple/web は trans_result / ai_content を含まない簡易版。
  // /file は同じ構造でそれらを含むため、1 回で必要な情報が揃う。末尾スラッシュ必須（無いと 307）。
  async listFiles(): Promise<PlaudFileSummary[]> {
    const body = await this.requestJson(`/file/`);
    const parsed = PlaudFileListResponseSchema.parse(body);
    if (parsed.status !== 0) {
      throw new PlaudApiError(
        `listFiles エラー: status=${parsed.status} msg=${parsed.msg ?? ""}`,
        { status: 200, code: parsed.status, detail: parsed },
      );
    }
    return parsed.data_file_list;
  }

  // 詳細: GET /file/detail/{id}
  // 旧実装の名残。現状 /file が全部返すので使用していない。将来的に必要なら別スキーマで復活させる。
  async getFileDetail(id: string): Promise<PlaudFileDetail> {
    const body = await this.requestJson(`/file/detail/${encodeURIComponent(id)}`);
    const parsed = PlaudFileDetailResponseSchema.parse(body);
    if (parsed.status !== 0) {
      throw new PlaudApiError(
        `getFileDetail エラー: status=${parsed.status} msg=${parsed.msg ?? ""}`,
        { status: 200, code: parsed.status, detail: parsed },
      );
    }
    return parsed.data;
  }

  // 署名付き URL 取得: GET /file/temp-url/{id}?is_opus=0
  async getTempUrl(id: string, opts: { includeOpus?: boolean } = {}): Promise<PlaudTempUrlResponse> {
    const isOpus = opts.includeOpus ? "1" : "0";
    const body = await this.requestJson(
      `/file/temp-url/${encodeURIComponent(id)}?is_opus=${isOpus}`,
    );
    const parsed = PlaudTempUrlResponseSchema.parse(body);
    if (parsed.status !== 0) {
      throw new PlaudApiError(
        `getTempUrl エラー: status=${parsed.status}`,
        { status: 200, code: parsed.status, detail: parsed },
      );
    }
    return parsed;
  }

  // 音声をダウンロード。S3 署名付き URL を取得してストリーミング保存。
  async downloadAudio(
    fileId: string,
    destPath: string,
    opts: { preferOpus?: boolean } = {},
  ): Promise<void> {
    const temp = await this.getTempUrl(fileId, { includeOpus: opts.preferOpus });
    const url = (opts.preferOpus && temp.temp_url_opus) || temp.temp_url;
    if (!url) {
      throw new PlaudApiError("temp-url 応答に有効な URL が含まれません", { status: 200 });
    }

    await withRetry(
      async () => {
        const res = await this.fetchImpl(url);
        if (!res.ok) {
          throw new PlaudApiError(`音声ダウンロード失敗: HTTP ${res.status}`, {
            status: res.status,
          });
        }
        if (!res.body) {
          throw new PlaudApiError("音声ダウンロードのレスポンスに body がありません", {
            status: res.status,
          });
        }
        const writeStream = fs.createWriteStream(destPath);
        await pipeline(Readable.fromWeb(res.body as never), writeStream);
      },
      {
        maxAttempts: 3,
        initialDelayMs: 1000,
        shouldRetry: (err) => isRetryable(err),
        onRetry: (attempt, err) => {
          this.logger.warn({ attempt, err: String(err) }, "音声ダウンロードをリトライ");
        },
      },
    );
  }

  // 内部: JSON 応答を取得。401 は UnauthorizedError、429/5xx はリトライ対象。
  private async requestJson(path: string): Promise<unknown> {
    const url = `${this.baseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
    this.logger.debug({ url, token: maskToken(this.token) }, "PLAUD API リクエスト");

    return await withRetry(
      async () => {
        const res = await this.fetchImpl(url, {
          headers: {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/json",
            "User-Agent": "plaud-mac-sync/0.1",
          },
        });

        if (res.status === 401) {
          throw new UnauthorizedError();
        }
        if (!res.ok) {
          throw new PlaudApiError(`PLAUD API エラー: HTTP ${res.status} ${res.statusText}`, {
            status: res.status,
          });
        }

        const text = await res.text();
        try {
          return JSON.parse(text);
        } catch {
          throw new PlaudApiError(`JSON パース失敗: ${text.slice(0, 200)}`, {
            status: res.status,
          });
        }
      },
      {
        maxAttempts: 3,
        initialDelayMs: 1000,
        shouldRetry: (err) => isRetryable(err),
        onRetry: (attempt, err) => {
          this.logger.warn({ attempt, err: String(err) }, "PLAUD API リクエストをリトライ");
        },
      },
    );
  }
}

function isRetryable(err: unknown): boolean {
  if (err instanceof UnauthorizedError) return false;
  if (err instanceof PlaudApiError) {
    if (err.status === 429) return true;
    if (err.status >= 500 && err.status < 600) return true;
    return false;
  }
  return err instanceof TypeError;
}
