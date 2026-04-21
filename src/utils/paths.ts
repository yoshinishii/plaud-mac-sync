import os from "node:os";
import path from "node:path";

export const APP_DIR = path.join(os.homedir(), ".plaud-mac-sync");
export const CONFIG_PATH = path.join(APP_DIR, "config.json");
export const DB_PATH = path.join(APP_DIR, "state.db");
export const LOG_DIR = path.join(APP_DIR, "logs");
export const TMP_DIR = path.join(APP_DIR, "tmp");

export const DEFAULT_SAVE_DIR = path.join(os.homedir(), "議事録");

export const LAUNCH_AGENT_LABEL = "com.plaud-sync.mac";
export const LAUNCH_AGENT_PATH = path.join(
  os.homedir(),
  "Library",
  "LaunchAgents",
  `${LAUNCH_AGENT_LABEL}.plist`,
);
