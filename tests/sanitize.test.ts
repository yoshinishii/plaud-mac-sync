import { describe, expect, it } from "vitest";
import { sanitizeTitle, nextAvailablePath } from "../src/utils/sanitize.js";

describe("sanitizeTitle", () => {
  it("空入力は untitled", () => {
    expect(sanitizeTitle("")).toBe("untitled");
  });
  it("改行は除去", () => {
    expect(sanitizeTitle("経営\n会議")).toBe("経営 会議");
  });
  it("パス区切りは - に", () => {
    expect(sanitizeTitle("売上/予算 2026")).toBe("売上-予算 2026");
  });
  it("40文字超はカット", () => {
    const long = "あ".repeat(60);
    expect([...sanitizeTitle(long)].length).toBe(40);
  });
  it("制御文字は削除", () => {
    expect(sanitizeTitle("a\u0000b\u0007c")).toBe("abc");
  });
  it("先頭末尾のドット・空白は削除", () => {
    expect(sanitizeTitle("  .会議.  ")).toBe("会議");
  });
});

describe("nextAvailablePath", () => {
  it("存在しなければそのまま返す", () => {
    expect(nextAvailablePath("/tmp/a.m4a", () => false)).toBe("/tmp/a.m4a");
  });
  it("既存あれば _2 を付ける", () => {
    const existing = new Set(["/tmp/a.m4a"]);
    expect(nextAvailablePath("/tmp/a.m4a", (p) => existing.has(p))).toBe("/tmp/a_2.m4a");
  });
  it("2件存在なら _3", () => {
    const existing = new Set(["/tmp/a.m4a", "/tmp/a_2.m4a"]);
    expect(nextAvailablePath("/tmp/a.m4a", (p) => existing.has(p))).toBe("/tmp/a_3.m4a");
  });
});
