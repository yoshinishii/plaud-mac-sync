import { z } from "zod";

// PLAUD 非公式 API の実レスポンススキーマ。
// openplaud/openplaud 実装と api.plaud.ai に対する curl 検証で確認済み。
// 仕様変更に耐えるため未知フィールドは passthrough。

// trans_result はフラット配列 [{content, start_time, end_time, speaker}]
export const PlaudTranscriptSegmentSchema = z
  .object({
    content: z.string().default(""),
    start_time: z.number().default(0), // ミリ秒
    end_time: z.number().default(0), // ミリ秒
    speaker: z.string().nullable().optional().default(null),
  })
  .passthrough();

export type PlaudTranscriptSegment = z.infer<typeof PlaudTranscriptSegmentSchema>;

// ファイルサマリ（/file/simple/web と /file で返るリスト要素）
// /file/simple/web は trans_result / ai_content を含まない簡易版
// /file/detail/{id} はそれらを含むフル版
export const PlaudFileSummarySchema = z
  .object({
    id: z.string().min(1),
    filename: z.string().nullable().optional().default(""),
    fullname: z.string().default(""), // "xxx.mp3" または "xxx.opus"
    filesize: z.number().default(0),
    filetype: z.string().optional().default(""),
    ori_ready: z.boolean().optional().default(false),
    version: z.number().optional().default(0),
    version_ms: z.number().optional().default(0),
    edit_time: z.number().optional().default(0),
    is_trash: z.boolean().optional().default(false),
    is_trans: z.boolean().nullable().optional(), // 文字起こし完了フラグ（simple のみ）
    is_summary: z.boolean().nullable().optional(),
    start_time: z.number().default(0), // ミリ秒 Unix time
    end_time: z.number().optional().default(0),
    duration: z.number().default(0), // ミリ秒
    timezone: z.number().optional(),
    scene: z.number().optional(),
    trans_result: z.array(PlaudTranscriptSegmentSchema).nullable().optional().default([]),
    ai_content: z.string().nullable().optional().default(""),
    ori_location: z.string().nullable().optional().default(""),
    file_language: z.string().nullable().optional(),
  })
  .passthrough();

export type PlaudFileSummary = z.infer<typeof PlaudFileSummarySchema>;

// /file/simple/web, /file リスト応答
export const PlaudFileListResponseSchema = z
  .object({
    status: z.number(),
    msg: z.string().optional(),
    request_id: z.string().optional().default(""),
    data_file_total: z.number().optional().default(0),
    data_file_list: z.array(PlaudFileSummarySchema),
  })
  .passthrough();

// /file/detail/{id} 応答。data が本体。
export const PlaudFileDetailResponseSchema = z
  .object({
    status: z.number(),
    msg: z.string().optional(),
    request_id: z.string().optional().default(""),
    data: PlaudFileSummarySchema,
  })
  .passthrough();

export type PlaudFileDetail = PlaudFileSummary;

// /file/temp-url/{id}?is_opus=0 応答
export const PlaudTempUrlResponseSchema = z
  .object({
    status: z.number(),
    temp_url: z.string().url().nullable().optional(),
    temp_url_opus: z.string().url().nullable().optional(),
  })
  .passthrough();

export type PlaudTempUrlResponse = z.infer<typeof PlaudTempUrlResponseSchema>;

// fullname から拡張子を抜く（"abc.mp3" → ".mp3"、無ければ ".mp3"）
export function extensionFromFullname(fullname: string): string {
  const m = /\.[A-Za-z0-9]+$/.exec(fullname);
  return m ? m[0].toLowerCase() : ".mp3";
}

// ダウンロード可能条件。
// 文字起こしの有無は問わない（PLAUD 側で文字起こしを使わない運用でも音声だけ落とせるように）。
// 本体ファイルがアップロード済みかは filesize > 0 で簡易判定。S3 側で未完了なら temp-url 取得で失敗し、
// sync の個別 catch で次回に繰り越される。
export function isDownloadable(file: PlaudFileSummary): boolean {
  if (file.is_trash) return false;
  if (!file.fullname) return false;
  if ((file.filesize ?? 0) <= 0) return false;
  return true;
}

// 文字起こしが用意できているかの別判定。.md 生成や Claude タイトル生成の可否に使う。
export function hasTranscript(file: PlaudFileSummary): boolean {
  if ((file.trans_result?.length ?? 0) > 0) return true;
  if (file.ai_content && file.ai_content.trim().length > 0) return true;
  return false;
}
