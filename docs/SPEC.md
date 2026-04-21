# SPEC.md — plaud-mac-sync 詳細仕様

このドキュメントは `CLAUDE.md` の補助資料。機能・非機能要件、データモデル、処理フローを定義する。

---

## 1. 機能要件

### F-01: 初期設定コマンド

CLI `plaud-mac-sync init` を実行すると対話的に以下の入力を受け付ける。

| 項目 | 必須 | デフォルト | バリデーション |
|---|---|---|---|
| PLAUD JWT | 必須 | なし | `^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$` |
| PLAUD API リージョン | 必須 | なし | `us` / `eu` / `jp` から選択 |
| Anthropic API キー | 必須 | なし | `^sk-ant-` で始まる |
| 保存先ディレクトリ | 必須 | `~/議事録/` | 書き込み権限あり、存在しない場合は作成 |
| ポーリング間隔（秒） | 任意 | 60 | 30 以上 3600 以下 |
| 文字起こし .md 出力 | 任意 | true | boolean |

- JWT と Anthropic キーは Keychain に保存
- その他は `~/.plaud-mac-sync/config.json` に保存
- SQLite DB を `~/.plaud-mac-sync/state.db` に初期化
- 保存先ディレクトリが存在しなければ作成

### F-02: 同期コマンド

CLI `plaud-mac-sync sync` で 1 回分の同期を実行する。

処理手順:
1. Keychain から JWT と API キー読み込み
2. config.json 読み込み
3. PLAUD API にファイル一覧をリクエスト（後述 PLAUD_API.md）
4. SQLite の `processed_files` テーブルと突き合わせ、未処理ファイルを抽出
5. 各未処理ファイルについて:
    a. ファイル詳細取得（文字起こし結果含む）
    b. 音声ダウンロード（m4a、一時ディレクトリに保存）
    c. Claude API でタイトル生成（F-04 参照）
    d. `~/議事録/{yyyy-MM-dd}_{HH-mm}_{generated_title}.m4a` にリネームして移動
    e. `config.transcriptMd` が true なら同名の .md も生成
    f. `processed_files` に記録
6. 結果サマリを stdout に出力（JSON）

終了コード:
- 0: 正常終了（0 件含む）
- 1: 設定エラー（Keychain / config.json 不整合）
- 2: ネットワークエラー
- 3: 認証エラー（JWT 期限切れ等）
- 10: その他エラー

### F-03: launchd 登録 / 解除コマンド

`plaud-mac-sync install-agent`:
- `scripts/LaunchAgent.plist.template` を読み込み
- Node.js 実行パスとスクリプトパス、ポーリング間隔を埋め込み
- `~/Library/LaunchAgents/com.plaud-sync.mac.plist` に書き出し
- `launchctl bootstrap gui/$(id -u)` で登録

`plaud-mac-sync uninstall`:
- `launchctl bootout gui/$(id -u)/com.plaud-sync.mac` で解除
- plist ファイル削除
- Keychain の資格情報削除
- SQLite とログは保持（ユーザーが手動削除可）

### F-04: タイトル生成

入力:
- PLAUD 側で生成された文字起こし全文
- PLAUD 側で生成された AI サマリ（あれば）
- 録音日時

処理:
- Claude API（claude-haiku-4-5 を想定、安価で十分）に以下のプロンプトを送信
- 出力は必ず 1 行、40 文字以内、ファイル名安全（`/`, `:`, 改行を含まない）

プロンプト雛形:
```
以下は会議または面談の文字起こしです。
この会議のタイトルを日本語で 20〜30 文字程度で生成してください。

制約:
- 改行、スラッシュ、コロン、引用符を含めないこと
- 会議の主題と主要参加者または会社名があれば入れる
- 「会議」「ミーティング」などの冗長な語は含めない
- 人名や社名が不明なら主題だけでよい
- 1 行のみ出力し、前後に説明や記号を付けないこと

文字起こし:
{transcript_head_3000chars}

AI サマリ:
{ai_summary_if_available}
```

生成後に以下のサニタイズを必ず実施:
- 制御文字・改行削除
- パス区切り文字を `-` に置換
- 連続する空白を 1 個に
- 先頭末尾の空白削除
- 40 文字超過分はカット
- 結果が空なら `untitled` とする

### F-05: 冪等性保証

- 同じ PLAUD file_id は 2 度ダウンロードしない
- 保存先に同名ファイルが既にある場合は `{title}_{n}.m4a` と連番付与
- ダウンロード途中に失敗した場合は一時ファイルを削除し、次回再試行
- SQLite への書き込みはダウンロード完了後にのみ行う（中途半端な状態を残さない）

---

## 2. 非機能要件

### NF-01: パフォーマンス
- 1 ファイルあたりの処理時間は回線速度次第だが、m4a 10MB で 10 秒以内
- メモリ使用量は常時 100MB 以下
- 同時ダウンロードは 1 つ（直列）で十分、並列化しない

### NF-02: 信頼性
- ネットワーク一時エラーは指数バックオフで最大 3 回リトライ（1s, 2s, 4s）
- トークン期限切れ（401）はリトライせず即終了、通知センター通知
- 部分ダウンロードは次回起動時にクリーンアップ

### NF-03: セキュリティ
- JWT と Anthropic キーは平文でディスクに書かない（Keychain 必須）
- ログに JWT 全体を出さない（先頭 8 文字 + `...` + 末尾 4 文字のみ）
- 保存先ディレクトリのパーミッションは 700（ユーザー本人のみ）

### NF-04: 可観測性
- すべての同期実行を `~/.plaud-mac-sync/logs/sync.jsonl` に JSON Lines 形式で記録
- 1 実行 1 オブジェクト、100MB 超えたらローテーション
- 構造: `{ ts, level, event, file_id?, duration_ms?, error? }`

### NF-05: 通知
- Phase 5 で対応。`osascript -e 'display notification ...'` でネイティブ通知
- トークン期限切れ、ディスク不足、連続失敗 3 回以上で通知

---

## 3. データモデル

### SQLite: `~/.plaud-mac-sync/state.db`

```sql
CREATE TABLE IF NOT EXISTS processed_files (
  file_id           TEXT PRIMARY KEY,
  plaud_title       TEXT,
  generated_title   TEXT NOT NULL,
  recorded_at       TEXT NOT NULL,
  duration_seconds  INTEGER,
  saved_path        TEXT NOT NULL,
  file_size_bytes   INTEGER NOT NULL,
  processed_at      TEXT NOT NULL,
  transcript_hash   TEXT,
  raw_metadata      TEXT
);

CREATE INDEX idx_processed_at ON processed_files(processed_at);
CREATE INDEX idx_recorded_at ON processed_files(recorded_at);

CREATE TABLE IF NOT EXISTS sync_runs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  exit_code     INTEGER,
  new_files     INTEGER DEFAULT 0,
  error_message TEXT
);
```

### Config: `~/.plaud-mac-sync/config.json`

```json
{
  "version": 1,
  "region": "jp",
  "saveDirectory": "/Users/yoshihiro/議事録",
  "pollIntervalSeconds": 60,
  "transcriptMd": true,
  "claudeModel": "claude-haiku-4-5-20251001",
  "logLevel": "info"
}
```

Keychain 内に別途保存:
- `plaud-mac-sync.jwt` — PLAUD JWT
- `plaud-mac-sync.anthropic-api-key` — Anthropic キー

---

## 4. 処理フロー（sync コマンド）

```
[起動]
  ↓
[設定読み込み]
  ├ Keychain から JWT 取得
  ├ Keychain から Anthropic API キー取得
  └ config.json 読み込み
  ↓
[sync_runs に開始記録 INSERT]
  ↓
[PLAUD ファイル一覧取得]  ← リトライ 3 回
  ↓
[未処理ファイル抽出]
  ├ SELECT file_id FROM processed_files
  └ PLAUD 側 ID から差集合
  ↓
(未処理ファイルが 0 件なら終了)
  ↓
[各ファイルをループ処理]
  ├ [ファイル詳細取得]
  ├ [音声 m4a ダウンロード → 一時ファイル]
  ├ [文字起こし取得]
  ├ [Claude API でタイトル生成]
  ├ [タイトルサニタイズ]
  ├ [保存先パス決定（重複なら連番付与）]
  ├ [一時ファイル → 保存先に rename]
  ├ [transcriptMd=true なら .md も出力]
  └ [processed_files に INSERT]
  ↓
[sync_runs を UPDATE（完了記録）]
  ↓
[サマリ JSON を stdout 出力]
  ↓
[終了]
```

エラー発生時はその時点で sync_runs に exit_code を記録、ログを書き出し、非ゼロで終了。

---

## 5. LaunchAgent plist テンプレート

`scripts/LaunchAgent.plist.template`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.plaud-sync.mac</string>
  <key>ProgramArguments</key>
  <array>
    <string>__NODE_PATH__</string>
    <string>__SCRIPT_PATH__</string>
    <string>sync</string>
  </array>
  <key>StartInterval</key>
  <integer>__POLL_INTERVAL__</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>__HOME__/.plaud-mac-sync/logs/launchd.stdout.log</string>
  <key>StandardErrorPath</key>
  <string>__HOME__/.plaud-mac-sync/logs/launchd.stderr.log</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string>
    <key>HOME</key>
    <string>__HOME__</string>
    <key>LANG</key>
    <string>ja_JP.UTF-8</string>
  </dict>
</dict>
</plist>
```

`__XXX__` プレースホルダは `install-agent` コマンドが埋める。

---

## 6. テスト戦略

- 単体テスト: zod スキーマ、タイトルサニタイズ、パス重複処理、SQL クエリ
- 統合テスト: PLAUD API はモック（MSW）、実際のエンドポイントは叩かない
- E2E テスト: 手動。NotePin で短い録音を 1 本作り、`sync` が走って `~/議事録/` に降ることを確認

---

## 7. 段階的リリース方針

v0.1.0: Phase 1+2（API クライアント + 同期、タイトルは PLAUD 側のものを流用）
v0.2.0: Phase 3（Claude タイトル生成）
v0.3.0: Phase 4（launchd 常駐）
v0.4.0: Phase 5（通知、ログローテ、トークン切れ検知）

各バージョンで作者が 1 週間運用してから次フェーズに進む。
