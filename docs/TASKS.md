# TASKS.md — 実装タスク一覧

`CLAUDE.md` と `SPEC.md` を前提に、実装順序でタスクを並べる。各タスクに受け入れ条件（Done の定義）を付ける。上から順に片付けていけば完成する。

---

## Phase 0: 事前調査（作者が手動でやる）

### T-0.1: JWT トークンの取得
- `https://web.plaud.ai` にログイン
- Local Storage の `tokenstr` をコピー
- どのリージョンの API サーバが使われているか Network タブで確認

受け入れ条件:
- トークン文字列を取得済み
- API リージョンを特定済み（us / eu / jp のいずれか）

### T-0.2: curl で API 動作確認
- `docs/PLAUD_API.md` セクション 5 の curl コマンドを実行
- ファイル一覧が返ることを確認
- 任意の 1 件の詳細が返ることを確認
- レスポンス JSON を `docs/sample-responses/` に保存（実装時のスキーマ作成の参考）

受け入れ条件:
- ファイル一覧レスポンス（JSON）を保存済み
- ファイル詳細レスポンス（JSON）を保存済み
- 音声ダウンロード URL にアクセスして m4a が落ちることを確認済み

---

## Phase 1: プロジェクト基盤と API クライアント

### T-1.1: プロジェクト初期化
- `pnpm init` で package.json 作成
- TypeScript, zod, pino, better-sqlite3, commander, keytar をインストール
- ビルド設定（tsup 推奨、ESM ビルド）
- `tsconfig.json` は strict: true、noUncheckedIndexedAccess: true

受け入れ条件:
- `pnpm build` で `dist/` に実行可能な JS が生成される
- `pnpm test` が何も落ちずに通る（テストファイルが 0 件でも OK）

### T-1.2: 型定義と zod スキーマ
`src/plaud/types.ts` に Phase 0 で取得したレスポンスから zod スキーマを書き起こす。

- `PlaudFileListResponseSchema`
- `PlaudFileDetailResponseSchema`
- `PlaudTranscriptSegmentSchema`

受け入れ条件:
- T-0.2 で保存したサンプル JSON が parse を通る
- 存在しないフィールドにアクセスしたら型エラーが出る

### T-1.3: API クライアント実装
`src/plaud/client.ts`:

```ts
export class PlaudClient {
  constructor(opts: { baseUrl: string; token: string; logger: Logger });
  listFiles(opts?: { page?: number; pageSize?: number }): Promise<PlaudFile[]>;
  getFileDetail(id: string): Promise<PlaudFileDetail>;
  downloadAudio(id: string, destPath: string): Promise<void>;
}
```

- fetch は標準 `globalThis.fetch`（Node.js 20+）
- レスポンスは必ず zod で parse してから返す
- 401 は `UnauthorizedError` を throw
- 429/5xx は指数バックオフでリトライ（1s, 2s, 4s）
- ダウンロードはストリーミング

受け入れ条件:
- 単体テストで MSW を使って全メソッドがテスト済み
- 401/429/5xx それぞれの挙動をテスト済み

---

## Phase 2: 設定とストレージ

### T-2.1: Keychain ラッパー
`src/config/keychain.ts`:

```ts
export async function saveSecret(key: "jwt" | "anthropic-key", value: string): Promise<void>;
export async function loadSecret(key: "jwt" | "anthropic-key"): Promise<string>;
export async function deleteSecret(key: "jwt" | "anthropic-key"): Promise<void>;
```

- `keytar` ライブラリ使用
- サービス名は `plaud-mac-sync`、アカウント名は `jwt` / `anthropic-key`

受け入れ条件:
- 保存 → 取得 → 削除のラウンドトリップテスト
- 存在しないキーの取得で `SecretNotFoundError` が出る

### T-2.2: Config ローダ
`src/config/loader.ts`:
- `~/.plaud-mac-sync/config.json` を読み書き
- zod で validate
- デフォルト値の適用（ポーリング間隔 60 秒など）

受け入れ条件:
- 壊れた JSON を読んだら `ConfigError`
- デフォルト値で足りないフィールドが補完される

### T-2.3: SQLite 初期化
`src/storage/db.ts`, `src/storage/schema.ts`:
- `SPEC.md` セクション 3 のスキーマを実装
- マイグレーションは単純に「起動時に CREATE IF NOT EXISTS」でよい
- `markProcessed(file)`, `isProcessed(fileId)`, `listRecent(limit)` 関数

受け入れ条件:
- INSERT / SELECT のラウンドトリップテスト
- 同じ file_id を 2 回 INSERT しようとすると rejected

---

## Phase 3: 同期コマンド本体

### T-3.1: init コマンド
`src/commands/init.ts`:
- `prompts` または `@inquirer/prompts` で対話 UI
- JWT と Anthropic キーを Keychain に保存
- config.json を生成
- SQLite DB を初期化
- 保存先ディレクトリを作成

受け入れ条件:
- 初回実行で全項目の対話が完了する
- 2 回目以降は「既存設定を上書きしますか」と聞く
- 途中キャンセル（Ctrl+C）で config.json が中途半端な状態で残らない

### T-3.2: sync コマンド（タイトル生成なし版）
`src/commands/sync.ts`:
- SPEC.md セクション 4 の処理フローをそのまま実装
- この時点ではタイトルは PLAUD 側の `title` フィールドをそのまま使う
- ファイル名フォーマット: `YYYY-MM-DD_HH-mm_{plaud_title}.m4a`
- Sanitize（パス区切り文字置換等）は必ず適用

受け入れ条件:
- NotePin で録音した 1 本が `~/議事録/` に現れる
- 同じコマンドを 2 回実行しても同じファイルが重複保存されない
- sync_runs テーブルに実行履歴が残る

### T-3.3: 文字起こし .md 出力
config の `transcriptMd: true` なら同名の .md を生成。

`docs/PLAUD_API.md` セクション 3.4 の出力例に従う。

受け入れ条件:
- m4a と同じディレクトリに同名の .md が出る
- Markdown として正しく開ける
- 話者分離された segments が時刻付きで出力される

---

## Phase 4: タイトル生成

### T-4.1: Claude API クライアント
`src/title/generate.ts`:
- `@anthropic-ai/sdk` を使う
- モデルは `claude-haiku-4-5-20251001`
- SPEC.md F-04 のプロンプトをテンプレート化
- 出力はサニタイズ関数を通す

受け入れ条件:
- 空入力 → `untitled`
- 改行混じり入力 → 改行除去済み
- 50 文字超 → 40 文字にカット
- パス区切り文字混じり → `-` に置換

### T-4.2: sync コマンドへの組み込み
- 既存の T-3.2 の実装で、ファイル名生成部分をタイトル生成器に差し替え
- タイトル生成失敗時はフォールバックで PLAUD 側のタイトルを使う（エラーで止めない）

受け入れ条件:
- 新規録音に対して自動生成タイトルでファイルが保存される
- タイトル生成 API が落ちても同期自体は止まらない

---

## Phase 5: 常駐化

### T-5.1: install-agent コマンド
`src/commands/install-agent.ts`:
- `scripts/LaunchAgent.plist.template` を読み込み
- プレースホルダを埋める
- `~/Library/LaunchAgents/com.plaud-sync.mac.plist` に書き出し
- `launchctl bootstrap gui/$(id -u) {plist}` を execa で実行
- 既に登録済みなら一度 bootout してから bootstrap

受け入れ条件:
- `launchctl list | grep plaud-mac-sync` で登録が確認できる
- 次回ログイン時に自動起動する（Mac 再起動で検証）

### T-5.2: uninstall コマンド
- `launchctl bootout` で解除
- plist ファイル削除
- Keychain の資格情報削除
- DB とログは残す（ユーザーに選択肢を提示）

受け入れ条件:
- `launchctl list` から消える
- Keychain から資格情報が消える

---

## Phase 6: 運用整備

### T-6.1: ログローテーション
- `pino` の rotate 機能または独自実装
- 100MB 超で古いものを `.1.log`, `.2.log` とローテート
- 3 世代まで保持

### T-6.2: 通知センター通知
`src/utils/notify.ts`:
- `osascript -e 'display notification "msg" with title "タイトル"'` を execa で実行
- トークン期限切れ、連続失敗 3 回、ディスク不足で通知

### T-6.3: トークン期限検知
- sync 開始時に JWT をデコード（jsonwebtoken）、exp を確認
- 残り 7 日以内なら通知で警告

### T-6.4: ドライランモード
`plaud-mac-sync sync --dry-run`:
- 実際にはダウンロードせず、対象ファイル ID と生成予定タイトルをログ出力のみ

---

## 優先度サマリ

作者が最速で動くものを手に入れたい場合は、以下の最小セットで v0.1 を出せる:

- T-0.1, T-0.2（事前調査）
- T-1.1, T-1.2, T-1.3（基盤と API）
- T-2.1, T-2.2, T-2.3（設定とストレージ）
- T-3.1, T-3.2（init と sync）

所要時間目安: Claude Code で 2〜4 時間。手動実行で `~/議事録/` にファイルが降るところまで達成できる。

v0.2 以降（タイトル生成、launchd、通知）は運用しながら追加でよい。
