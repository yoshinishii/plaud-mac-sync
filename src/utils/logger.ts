import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import pino, { type Logger } from "pino";

export type { Logger };

const LOG_DIR = path.join(os.homedir(), ".plaud-mac-sync", "logs");
const LOG_FILE = path.join(LOG_DIR, "sync.jsonl");

function ensureLogDir(): void {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

export function createLogger(opts: { level?: string; pretty?: boolean } = {}): Logger {
  ensureLogDir();
  const level = opts.level ?? process.env["PLAUD_LOG_LEVEL"] ?? "info";

  // ファイルとstderrの両方に書くためmultistream
  const streams: pino.StreamEntry[] = [
    { level: level as pino.Level, stream: fs.createWriteStream(LOG_FILE, { flags: "a" }) },
    { level: level as pino.Level, stream: process.stderr },
  ];

  return pino(
    {
      level,
      base: { pid: process.pid },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: {
        level: (label) => ({ level: label }),
      },
    },
    pino.multistream(streams),
  );
}

// JWT を全文出さないためのマスク
export function maskToken(token: string): string {
  if (token.length <= 12) return "***";
  return `${token.slice(0, 8)}...${token.slice(-4)}`;
}
