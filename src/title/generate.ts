import Anthropic from "@anthropic-ai/sdk";
import type { Logger } from "../utils/logger.js";
import { sanitizeTitle } from "../utils/sanitize.js";

export interface TitleGenerateInput {
  transcript: string;
  summary?: string | undefined;
  recordedAt: Date;
  fallbackTitle?: string | undefined; // PLAUD 側のタイトル（API失敗時のフォールバック）
}

export interface TitleGenerator {
  generate(input: TitleGenerateInput): Promise<string>;
}

const PROMPT_TEMPLATE = (transcript: string, summary: string | undefined) => `以下は会議または面談の文字起こしです。
この会議のタイトルを日本語で 20〜30 文字程度で生成してください。

制約:
- 改行、スラッシュ、コロン、引用符を含めないこと
- 会議の主題と主要参加者または会社名があれば入れる
- 「会議」「ミーティング」などの冗長な語は含めない
- 人名や社名が不明なら主題だけでよい
- 1 行のみ出力し、前後に説明や記号を付けないこと

文字起こし:
${transcript.slice(0, 3000)}

AI サマリ:
${summary ?? "(なし)"}`;

export class ClaudeTitleGenerator implements TitleGenerator {
  private readonly client: Anthropic;
  private readonly model: string;
  private readonly logger: Logger;

  constructor(opts: { apiKey: string; model: string; logger: Logger }) {
    this.client = new Anthropic({ apiKey: opts.apiKey });
    this.model = opts.model;
    this.logger = opts.logger;
  }

  async generate(input: TitleGenerateInput): Promise<string> {
    const transcript = (input.transcript ?? "").trim();
    // 文字起こしが空ならフォールバックタイトルを使う（API 呼ばない）
    if (!transcript) {
      const fb = sanitizeTitle(input.fallbackTitle ?? "");
      return fb === "untitled" ? "untitled" : fb;
    }

    try {
      const res = await this.client.messages.create({
        model: this.model,
        max_tokens: 128,
        messages: [
          {
            role: "user",
            content: PROMPT_TEMPLATE(transcript, input.summary),
          },
        ],
      });
      const text = res.content
        .filter((c): c is Anthropic.TextBlock => c.type === "text")
        .map((c) => c.text)
        .join("")
        .trim();

      const sanitized = sanitizeTitle(text);
      if (sanitized === "untitled" && input.fallbackTitle) {
        return sanitizeTitle(input.fallbackTitle);
      }
      return sanitized;
    } catch (err) {
      this.logger.warn({ err: String(err) }, "タイトル生成に失敗、フォールバックを使用");
      return sanitizeTitle(input.fallbackTitle ?? "");
    }
  }
}

// タイトル生成が不要な場合（Phase 2 時点）のためのスタブ
export class FallbackTitleGenerator implements TitleGenerator {
  async generate(input: TitleGenerateInput): Promise<string> {
    return sanitizeTitle(input.fallbackTitle ?? "");
  }
}
