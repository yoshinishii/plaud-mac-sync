import type { PlaudFileSummary, PlaudTranscriptSegment } from "../plaud/types.js";

// ミリ秒を MM:SS / HH:MM:SS に
function fmtTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const mm = Math.floor(s / 60).toString().padStart(2, "0");
  const ss = (s % 60).toString().padStart(2, "0");
  return `${mm}:${ss}`;
}

function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${ss.toString().padStart(2, "0")}`;
  return `${m}:${ss.toString().padStart(2, "0")}`;
}

export function segmentsToMarkdown(opts: {
  title: string;
  recordedAt: Date;
  durationMs: number;
  segments: PlaudTranscriptSegment[];
  summary?: string | undefined;
}): string {
  const speakers = Array.from(
    new Set(opts.segments.map((s) => s.speaker).filter((s): s is string => !!s)),
  );
  const dateStr = opts.recordedAt.toISOString().slice(0, 16).replace("T", " ");

  const lines: string[] = [];
  lines.push(`# ${dateStr} ${opts.title}`, "");
  lines.push(`録音時間: ${fmtDuration(opts.durationMs)}`);
  if (speakers.length > 0) lines.push(`参加者: ${speakers.join(", ")}`);
  lines.push("");

  if (opts.summary && opts.summary.trim()) {
    lines.push("## 要約", "", opts.summary.trim(), "");
  }

  lines.push("## 文字起こし", "");
  for (const seg of opts.segments) {
    const who = seg.speaker ? `**${seg.speaker}**` : "**?**";
    lines.push(`${who} (${fmtTime(seg.start_time)}):`, "", seg.content.trim(), "");
  }

  return lines.join("\n");
}

export function buildTranscriptText(file: PlaudFileSummary): string {
  const segs = file.trans_result ?? [];
  return segs
    .map((s) => `${s.speaker ? `[${s.speaker}] ` : ""}${s.content}`)
    .join("\n");
}

// PLAUD の ai_content（Markdown 形式の要約）。無ければ undefined
export function extractSummaryText(file: PlaudFileSummary): string | undefined {
  const s = file.ai_content?.trim();
  return s ? s : undefined;
}
