import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execa } from "execa";
import { loadConfig } from "../config/loader.js";
import { createLogger } from "../utils/logger.js";
import { LAUNCH_AGENT_LABEL, LAUNCH_AGENT_PATH } from "../utils/paths.js";

export async function installAgentCommand(): Promise<void> {
  const logger = createLogger();
  const cfg = loadConfig();

  const nodePath = process.execPath;
  const scriptPath = resolveInstalledScriptPath();
  const templatePath = resolveTemplatePath();

  if (!fs.existsSync(templatePath)) {
    throw new Error(`LaunchAgent テンプレートが見つかりません: ${templatePath}`);
  }

  const template = fs.readFileSync(templatePath, "utf-8");
  const plist = template
    .replaceAll("__NODE_PATH__", nodePath)
    .replaceAll("__SCRIPT_PATH__", scriptPath)
    .replaceAll("__POLL_INTERVAL__", String(cfg.pollIntervalSeconds))
    .replaceAll("__HOME__", os.homedir());

  // 書き込み
  const launchAgentsDir = path.dirname(LAUNCH_AGENT_PATH);
  fs.mkdirSync(launchAgentsDir, { recursive: true });
  fs.writeFileSync(LAUNCH_AGENT_PATH, plist, { mode: 0o644 });
  logger.info({ path: LAUNCH_AGENT_PATH }, "plist を書き出しました");

  // 既存があれば一旦 bootout
  const uid = os.userInfo().uid;
  await bootoutIgnoreError(uid);

  // bootstrap
  await execa("launchctl", ["bootstrap", `gui/${uid}`, LAUNCH_AGENT_PATH]);
  logger.info({ label: LAUNCH_AGENT_LABEL }, "launchctl bootstrap 完了");

  console.log(`✅ launchd に登録しました: ${LAUNCH_AGENT_LABEL}`);
  console.log(`   ${cfg.pollIntervalSeconds} 秒ごとに sync が走ります`);
  console.log(`   plist: ${LAUNCH_AGENT_PATH}`);
}

async function bootoutIgnoreError(uid: number): Promise<void> {
  try {
    await execa("launchctl", ["bootout", `gui/${uid}/${LAUNCH_AGENT_LABEL}`]);
  } catch {
    // 未登録なら無視
  }
}

function resolveInstalledScriptPath(): string {
  // tsup で単一バンドル化しているので import.meta.url = dist/index.js 自体
  const here = fileURLToPath(import.meta.url);
  if (!fs.existsSync(here)) {
    throw new Error(`エントリポイントが見つかりません: ${here}`);
  }
  return here;
}

function resolveTemplatePath(): string {
  // dist/index.js から ../scripts/LaunchAgent.plist.template
  const here = fileURLToPath(import.meta.url);
  const pkgRoot = path.resolve(path.dirname(here), "..");
  return path.join(pkgRoot, "scripts", "LaunchAgent.plist.template");
}
