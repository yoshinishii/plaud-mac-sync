import path from "node:path";
import { confirm, input, password, select } from "@inquirer/prompts";
import {
  ConfigSchema,
  configExists,
  ensureAppDir,
  ensureSaveDirectory,
  loadConfig,
  saveConfig,
  type AppConfig,
} from "../config/loader.js";
import { saveSecret } from "../config/keychain.js";
import { DB } from "../storage/db.js";
import { createLogger } from "../utils/logger.js";
import { DEFAULT_SAVE_DIR } from "../utils/paths.js";

export async function initCommand(): Promise<void> {
  const logger = createLogger({ level: "info" });

  if (configExists()) {
    const overwrite = await confirm({
      message: "既存の設定が見つかりました。上書きしますか?",
      default: false,
    });
    if (!overwrite) {
      logger.info("init を中止しました");
      return;
    }
  }

  // JWT
  const jwt = (
    await password({
      message: "PLAUD JWT トークン (web.plaud.ai の Local Storage tokenstr):",
      mask: "*",
      validate: (v) => {
        const s = v.trim().replace(/^bearer\s+/i, "");
        if (!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s)) {
          return "JWT の形式ではありません (eyJ... で始まる3セグメント)";
        }
        return true;
      },
    })
  )
    .trim()
    .replace(/^bearer\s+/i, "");

  // リージョン
  const region = (await select({
    message: "PLAUD API リージョン:",
    choices: [
      { name: "Global (api.plaud.ai) — 通常はこれ", value: "global" },
      { name: "EU (api-euc1.plaud.ai)", value: "eu" },
      { name: "APAC (api-apse1.plaud.ai)", value: "apac" },
    ],
  })) as "global" | "eu" | "apac";

  // Anthropic
  const anthropicKey = await password({
    message: "Anthropic API キー (sk-ant-...):",
    mask: "*",
    validate: (v) => (v.trim().startsWith("sk-ant-") ? true : "sk-ant- で始まる必要があります"),
  });

  // 保存先
  const saveDirectory = path.resolve(
    await input({
      message: "保存先ディレクトリ:",
      default: DEFAULT_SAVE_DIR,
    }),
  );

  // ポーリング間隔
  const pollRaw = await input({
    message: "ポーリング間隔 (秒):",
    default: "60",
    validate: (v) => {
      const n = Number(v);
      if (!Number.isInteger(n)) return "整数を入れてください";
      if (n < 30 || n > 3600) return "30〜3600 の範囲で";
      return true;
    },
  });
  const pollIntervalSeconds = Number(pollRaw);

  const transcriptMd = await confirm({
    message: "文字起こしを .md として保存しますか?",
    default: true,
  });

  // 組み立て
  const draft: AppConfig = ConfigSchema.parse({
    region,
    saveDirectory,
    pollIntervalSeconds,
    transcriptMd,
  });

  // 書き込み
  ensureAppDir();
  ensureSaveDirectory(draft.saveDirectory);
  await saveSecret("jwt", jwt);
  await saveSecret("anthropic-key", anthropicKey.trim());
  saveConfig(draft);

  // SQLite 初期化
  const db = new DB();
  db.close();

  // 読み直して確認
  const persisted = loadConfig();
  logger.info(
    { region: persisted.region, saveDirectory: persisted.saveDirectory },
    "init 完了",
  );
  console.log("\n✅ 初期設定完了");
  console.log(`  リージョン: ${persisted.region}`);
  console.log(`  保存先:     ${persisted.saveDirectory}`);
  console.log(`  ポーリング: ${persisted.pollIntervalSeconds} 秒`);
  console.log(`  .md 出力:   ${persisted.transcriptMd ? "ON" : "OFF"}`);
  console.log("\n次に 'plaud-mac-sync sync' を実行して動作確認してください。");
}
