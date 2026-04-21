# plaud-mac-sync

**PLAUD NotePin で録音した音声を Mac の `~/議事録/` に"勝手に降ってくる"CLI ツール。**

PLAUD アプリの「共有」ボタンも NotebookLM の手動取り込みもなし。NotePin で録音するだけで、Mac に `2026-04-22_週次定例_業務改善MTG.m4a` みたいな日付＋タイトル付きの m4a が自動で保存される。

## ⚠️ 免責事項

本ツールは PLAUD の **非公式 REST API** を使用しています。Plaud 社とは一切関係ありません。PLAUD 側の仕様変更により予告なく動作しなくなる可能性があります。**個人利用の範囲でご自身の責任においてご利用ください。**

---

## 🚀 Claude Code で一発セットアップ（初心者向け）

ターミナルで Node.js や pnpm を叩いたことがない人はこっち。Claude Code にこのプロンプトをコピペするだけで全部やってくれます。

```
以下のリポジトリを私の Mac にセットアップしてください。
https://github.com/yoshinishii/plaud-mac-sync

手順:
1. Homebrew が入っていなければ入れてください
2. Node.js 20 以上が入っていなければ入れてください
3. pnpm が入っていなければ入れてください
4. リポジトリを ~/tools/plaud-mac-sync にクローンしてください
5. pnpm install → pnpm build → pnpm link --global を実行してください
6. plaud-mac-sync init を実行して、私が JWT と Anthropic API キーを入力できるようにしてください

JWT の取り方は README の「JWT トークンの取得」セクションを見ながら案内してください。
```

これだけ。あとはターミナルでやりとりしながら初期設定を終わらせれば完了です。

---

## 🔧 手動セットアップ（エンジニア向け）

### 必要なもの

- macOS（Apple Silicon 推奨）
- Node.js 20 以上
- pnpm
- PLAUD アカウント（PLAUD NotePin / NotePin S / Note / Note Pro いずれか）
- Anthropic API キー（Claude によるタイトル生成に使う。月額 10 円以下で足りるはず）

### 1. インストール

```bash
git clone https://github.com/yoshinishii/plaud-mac-sync.git
cd plaud-mac-sync
pnpm install
pnpm build
pnpm link --global
```

### 2. PLAUD の JWT トークンを取得

Safari または Chrome で `https://web.plaud.ai` を開き、普段の PLAUD アカウントでログイン。開発者ツールを開く。

- Chrome: 右クリック → 検証 → Application タブ → Local Storage → `https://web.plaud.ai` → `tokenstr` の Value をコピー
- Safari: 環境設定で開発メニューを有効化後、開発 → Web インスペクタ → ストレージ → Local Storage → `tokenstr` の Value をコピー

コピーした文字列は `eyJhbGciOi...` のように始まる長い JWT。約 10 ヶ月で期限切れになるので、切れたらこの手順を繰り返す。

### 3. 初期設定

```bash
plaud-mac-sync init
```

対話形式で以下を聞かれる。

- PLAUD JWT トークン（上で取得したもの）
- PLAUD API リージョン（global / eu / apac から選ぶ）
- Anthropic API キー
- 保存先フォルダ（デフォルト `~/議事録/`）
- ポーリング間隔秒（デフォルト 60）
- 文字起こし .md を出力するか（デフォルト true）

入力した JWT と API キーは macOS Keychain に保存される。`config.json` には平文で残らない。

### 4. 動作確認

```bash
plaud-mac-sync sync
```

これで直近の録音が `~/議事録/` に降ってくれば成功。

### 5. 常駐化

```bash
plaud-mac-sync install-agent
```

これで `~/Library/LaunchAgents/com.plaud-sync.mac.plist` が作成され、Mac ログイン時に自動起動。以後ポーリング間隔ごとに同期が走る。

## 日常利用

NotePin で録音する。PLAUD アプリを開いて Bluetooth 同期を完了させる（これだけは NotePin の物理仕様上どうしても必要）。PLAUD クラウドに上がると、最大でポーリング間隔ぶんだけ待てば `~/議事録/` にファイルが現れる。

## 解除したいとき

```bash
plaud-mac-sync uninstall
```

launchd から解除され、Keychain 内の資格情報も削除される。ローカルの SQLite DB と過去ログは `~/.plaud-mac-sync/` 配下に残るので、不要なら手動で削除。

## よくある質問

### Q: PLAUD が仕様変更したら壊れる？
A: 壊れる可能性はある。非公式 API を叩いているため、PLAUD 側のアップデートでエンドポイントが変わると動かなくなる。その場合は `src/plaud/` の中を修正する必要がある。`leonardsellem/plaud-sync-for-obsidian` などのコミュニティ実装が追従しているか確認するとヒントが得られる。

### Q: PLAUD のサブスクは必要？
A: NotePin デバイスを使っている時点で AI Starter プランは入っていると思われる。このツール自体は追加課金不要だが、PLAUD クラウドが動いていないと録音ファイルが取得できない。

### Q: 他のマシンでも動く？
A: macOS 前提で書いてある。Linux / Windows 対応は Phase 外。Keychain と launchd が動かないので大きな改修が必要。

### Q: 文字起こしは誰がやってる？
A: PLAUD クラウドが既に文字起こし済みの結果を返してくる。本ツールはそれをローカルの `.md` に書き出しているだけ。Whisper などのローカル実行はしていない。

### Q: Anthropic API キーなしでも動く？
A: 動く。`init` の時点でキーを空にしておけば、ファイル名は PLAUD 側の元タイトルがそのまま使われる。Claude Haiku でタイトル生成する機能が無効になるだけ。

## 詳しい仕様

- `docs/SPEC.md` — 機能要件と処理フロー
- `docs/PLAUD_API.md` — 非公式 API の叩き方
- `docs/TASKS.md` — 実装タスク一覧
- `docs/使い方.html` — ブラウザで読むユーザーマニュアル
- `CLAUDE.md` — Claude Code 向け開発ガイド

## ライセンス

MIT License. 詳細は `LICENSE` を参照。
