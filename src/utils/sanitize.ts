// ファイル名・タイトルの共通サニタイザ。
// SPEC F-04 の要件を満たす: 制御文字削除、パス区切り置換、長さ制限。

const MAX_TITLE_LEN = 40;

export function sanitizeTitle(input: string): string {
  if (!input) return "untitled";

  let s = input
    .replace(/[\r\n\t]/g, " ") // 改行・タブは空白に
    .replace(/[\u0000-\u001F\u007F]/g, "") // 残る制御文字は削除
    .replace(/[\\/:*?"<>|]/g, "-") // OS 予約文字
    .replace(/\s+/g, " ") // 連続空白
    .trim();

  // 先頭/末尾のドット・ハイフンを避ける（Finderで隠しファイル化するため）
  s = s.replace(/^[.\-\s]+|[.\-\s]+$/g, "");

  if (!s) return "untitled";

  // 文字数制限（Unicodeコードポイント単位で切る）
  const chars = [...s];
  if (chars.length > MAX_TITLE_LEN) {
    s = chars.slice(0, MAX_TITLE_LEN).join("");
  }

  return s || "untitled";
}

// 同名ファイルがあった場合 _2, _3 ... と連番を付ける
export function nextAvailablePath(basePath: string, exists: (p: string) => boolean): string {
  if (!exists(basePath)) return basePath;

  const ext = basePath.slice(basePath.lastIndexOf("."));
  const stem = basePath.slice(0, basePath.lastIndexOf("."));

  for (let i = 2; i < 1000; i++) {
    const candidate = `${stem}_${i}${ext}`;
    if (!exists(candidate)) return candidate;
  }
  throw new Error(`保存先のファイル名が1000件連番しても被っています: ${basePath}`);
}
