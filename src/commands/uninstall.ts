import fs from "node:fs";
import os from "node:os";
import { execa } from "execa";
import { confirm } from "@inquirer/prompts";
import { deleteSecret } from "../config/keychain.js";
import { createLogger } from "../utils/logger.js";
import { LAUNCH_AGENT_LABEL, LAUNCH_AGENT_PATH } from "../utils/paths.js";

export interface UninstallOptions {
  yes?: boolean;
}

export async function uninstallCommand(opts: UninstallOptions = {}): Promise<void> {
  const logger = createLogger();

  const ok =
    opts.yes ||
    (await confirm({
      message: "launchd から解除し Keychain の資格情報を削除します。よろしいですか?",
      default: false,
    }));
  if (!ok) {
    console.log("キャンセルしました");
    return;
  }

  const uid = os.userInfo().uid;
  try {
    await execa("launchctl", ["bootout", `gui/${uid}/${LAUNCH_AGENT_LABEL}`]);
    logger.info({ label: LAUNCH_AGENT_LABEL }, "launchctl bootout 完了");
  } catch (err) {
    logger.warn({ err: String(err) }, "bootout 失敗 (未登録の可能性あり)");
  }

  if (fs.existsSync(LAUNCH_AGENT_PATH)) {
    fs.unlinkSync(LAUNCH_AGENT_PATH);
    logger.info({ path: LAUNCH_AGENT_PATH }, "plist を削除しました");
  }

  try { await deleteSecret("jwt"); } catch {}
  try { await deleteSecret("anthropic-key"); } catch {}

  console.log("✅ アンインストール完了");
  console.log("   SQLite DB とログは ~/.plaud-mac-sync/ に残しています (不要なら手動削除)");
}
