import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ConfigError } from "../utils/errors.js";
import { APP_DIR, CONFIG_PATH, DEFAULT_SAVE_DIR } from "../utils/paths.js";

export const ConfigSchema = z.object({
  version: z.literal(1).default(1),
  // PLAUD API リージョン。多くのユーザーは global で足りる。
  region: z.enum(["global", "eu", "apac"]).default("global"),
  saveDirectory: z.string().min(1).default(DEFAULT_SAVE_DIR),
  pollIntervalSeconds: z.number().int().min(30).max(3600).default(60),
  transcriptMd: z.boolean().default(true),
  claudeModel: z.string().default("claude-haiku-4-5-20251001"),
  logLevel: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type AppConfig = z.infer<typeof ConfigSchema>;

export function ensureAppDir(): void {
  if (!fs.existsSync(APP_DIR)) {
    fs.mkdirSync(APP_DIR, { recursive: true, mode: 0o700 });
  }
}

export function loadConfig(): AppConfig {
  ensureAppDir();
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new ConfigError(
      `config.json がありません。先に 'plaud-mac-sync init' を実行してください (${CONFIG_PATH})`,
    );
  }
  let raw: unknown;
  try {
    const text = fs.readFileSync(CONFIG_PATH, "utf-8");
    raw = JSON.parse(text);
  } catch (err) {
    throw new ConfigError(`config.json の読み込みに失敗: ${String(err)}`);
  }
  const result = ConfigSchema.safeParse(raw);
  if (!result.success) {
    throw new ConfigError(`config.json の内容が不正です: ${result.error.message}`);
  }
  return result.data;
}

export function saveConfig(cfg: AppConfig): void {
  ensureAppDir();
  const parsed = ConfigSchema.parse(cfg);
  const tmp = `${CONFIG_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_PATH);
}

export function configExists(): boolean {
  return fs.existsSync(CONFIG_PATH);
}

export function ensureSaveDirectory(dir: string): void {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs)) {
    fs.mkdirSync(abs, { recursive: true, mode: 0o700 });
  }
}
