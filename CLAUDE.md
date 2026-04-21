# CLAUDE.md — plaud-mac-sync 開発ガイド

このファイルは Claude Code が最初に読むメタ指示書です。必ず最後まで読んでから作業に着手してください。

---

## プロジェクト一言説明

PLAUD NotePin で録音した音声を、PLAUD アプリや NotebookLM などを一切経由せず、Mac のローカルフォルダ `~/議事録/` に「日付+タイトル付き」m4a ファイルとして最短ルートで落とすための Mac 常駐 CLI ツール。

---

## なぜ作るのか（背景）

- 作者は非エンジニアの個人開発者。社内会議・面談の議事録化のために PLAUD NotePin を常用している
- 現状フローは「録音 → PLAUD アプリへ Bluetooth アップロード → 共有 → NotebookLM 手動取り込み」で遅く、毎回ストレス
- PLAUD NotePin は USB 直挿し不可なので、物理的には必ず「デバイス → PLAUD クラウド → 何かの経路 → Mac」になる
- PLAUD クラウド以降を完全自動化するのがこのツールの目的
- Zapier などの有料 SaaS は使わない。自社スタックで自前化する方針

---

## 技術的な大方針（絶対に守ること）

1. 言語は TypeScript。ランタイムは Node.js 20 以上
2. パッケージマネージャは pnpm
3. 単一 CLI バイナリとしてインストール可能にする（`npm link` または `pnpm link --global`）
4. 追加の GUI は作らない。Mac 標準の Finder がユーザー UI
5. 常駐は `launchd` のユーザー LaunchAgent（`~/Library/LaunchAgents/`）で行う。daemon ではなく agent
6. ポーリング間隔はデフォルト 60 秒。設定で変更可
7. 処理済みファイル ID 管理は SQLite（`better-sqlite3`）。JSON で済ませない
8. PLAUD API は非公式のため、呼び出し部分は 1 ファイルに閉じ込めて差し替え可能にする
9. エラー時は必ず構造化ログ（JSON Lines）を `~/.plaud-mac-sync/logs/` に残す
10. シークレット（JWT、API キー）は平文で `config.json` に置かず、macOS Keychain に保存する

---

## コーディング規約

- 厳格モード: `strict: true`、`noUncheckedIndexedAccess: true`
- 関数は副作用を明示。I/O は必ず関数の引数として受け取る（DI パターン）
- `any` 禁止。API レスポンスは zod でパースしてから使う
- エラーは `Error` を継承したカスタムクラス（`PlaudApiError`, `ConfigError`, `SyncError`）
- ログは `pino` を使用
- コメントは日本語で書いてよい。作者が読む

---

## ディレクトリ構造（最終形）

```
plaud-mac-sync/
├── CLAUDE.md              ← このファイル
├── README.md              ← ユーザー向けセットアップ手順
├── docs/
│   ├── SPEC.md            ← 機能要件・非機能要件・データモデル
│   ├── PLAUD_API.md       ← 非公式 PLAUD API の分かっている仕様
│   └── TASKS.md           ← 実装タスク分解
├── src/
│   ├── index.ts           ← CLI エントリポイント
│   ├── commands/
│   │   ├── init.ts        ← 初回セットアップ
│   │   ├── sync.ts        ← 1 回分の同期実行
│   │   ├── install-agent.ts  ← launchd に登録
│   │   └── uninstall.ts
│   ├── plaud/
│   │   ├── client.ts      ← 非公式 API クライアント
│   │   ├── types.ts       ← レスポンス型と zod スキーマ
│   │   └── regions.ts     ← リージョン別 URL
│   ├── storage/
│   │   ├── db.ts          ← SQLite ラッパー
│   │   └── schema.ts
│   ├── title/
│   │   └── generate.ts    ← Claude API で m4a のタイトル生成
│   ├── config/
│   │   ├── loader.ts
│   │   └── keychain.ts    ← macOS Keychain 読み書き
│   └── utils/
│       ├── logger.ts
│       └── errors.ts
├── scripts/
│   └── LaunchAgent.plist.template
├── tests/
├── package.json
├── tsconfig.json
└── .gitignore
```

---

## 開発フェーズ（必ずこの順で進めること）

### Phase 0: 事前確認（Claude Code 作業対象外）
作者が手動で JWT トークンを取得し、curl でファイル一覧が取れることを確認する。ここが終わるまで Phase 1 に入ってはいけない。

### Phase 1: API クライアント実装
`src/plaud/` を最初に完成させる。`client.listFiles()`, `client.getFileDetail(id)`, `client.downloadAudio(id, dest)` の 3 関数のみ。zod スキーマを含む単体テストを書く。

### Phase 2: 同期ロジック
`src/commands/sync.ts` を実装。SQLite の state テーブルで差分判定、ダウンロード、リネーム、保存。ここまでで CLI として `plaud-mac-sync sync` が動く状態にする。

### Phase 3: タイトル生成
`src/title/generate.ts` で Claude API を呼んでファイル名を生成。Phase 2 までは `YYYY-MM-DD_HH-mm_{plaud_title}.m4a` で保存し、Phase 3 以降で上書きする設計。

### Phase 4: launchd 常駐化
`install-agent.ts` で `.plist` を生成し `launchctl load`。`uninstall.ts` で解除。

### Phase 5: 運用整備
ログローテーション、通知センター通知、トークン期限切れ検知、エラー通知。

---

## 参考にすべき既存実装（MIT）

以下 2 つは実際に動いている非公式 PLAUD クライアント。API の呼び方で迷ったら必ず参照すること。丸ごとコピペはしないが、エンドポイントやレスポンス構造の確認に使う。

1. `leonardsellem/plaud-sync-for-obsidian`（TypeScript 製、Obsidian プラグイン）
   - JWT 管理、差分同期、zod スキーマが特に参考になる
2. `openplaud/openplaud`（Next.js 製、セルフホスト置き換えサービス）
   - `src/lib/plaud/` に API クライアントが綺麗に切り出されている

いずれも `docs/PLAUD_API.md` にリンクを記載。

---

## やってはいけないこと

- Playwright や Puppeteer を使った DOM スクレイピング。非公式 REST API が使えるので不要
- 音声ファイルを S3 や外部ストレージに自動アップロード。Phase 5 以降で作者が明示指示したら対応
- 文字起こし API（Whisper 等）のローカル呼び出し。PLAUD 側が既に文字起こし済みのものを使う
- エラー発生時の黙殺。必ず構造化ログに残し、致命的なら非ゼロ終了
- JWT を config.json に平文保存。必ず Keychain に入れる
- プログレスバーやスピナー。CI / launchd で動くので TTY 依存コードは書かない

---

## 完成の定義（DoD）

1. `plaud-mac-sync init` でユーザー対話的に設定が完了する
2. `plaud-mac-sync sync` が冪等に動く（同じファイルを 2 回保存しない）
3. `plaud-mac-sync install-agent` で launchd 登録が完了する
4. NotePin で 5 分テスト録音 → PLAUD アプリに転送 → 60 秒以内に `~/議事録/` に m4a が現れる
5. `~/議事録/` のファイル名に録音日付と会議タイトルが自然に入っている
6. Mac 再起動後も自動で動作する
7. ログが `~/.plaud-mac-sync/logs/sync.jsonl` に追記される

---

## 次にやること

1. `docs/SPEC.md` を読む（機能要件と処理フロー）
2. `docs/PLAUD_API.md` を読む（API の呼び方）
3. `docs/TASKS.md` を読む（細かいタスク分解）
4. Phase 1 から着手
