# PLAUD_API.md — 非公式 PLAUD API リファレンス（検証済み）

PLAUD の非公式 API を実際に叩いて確認した仕様。2026-04 時点で `api.plaud.ai` 配下で稼働中。
openplaud/openplaud の実装と curl 検証を照合して確定させた。**PLAUD 側の仕様変更でいつでも壊れる可能性がある**。

---

## 1. ベース URL

| リージョン | ベース URL | 備考 |
|---|---|---|
| Global | `https://api.plaud.ai` | 大半のユーザーはここ |
| EU | `https://api-euc1.plaud.ai` | Frankfurt 配置 |
| APAC | `https://api-apse1.plaud.ai` | Singapore 配置 |

仕様書初期に書かれていた `api-us.plaud.ai` / `api-jp.plaud.ai` は **存在しない**（DNS NXDOMAIN）。

---

## 2. 認証

- JWT ベアラートークンを `Authorization: Bearer {token}` ヘッダに乗せる
- トークンは `https://web.plaud.ai` の Local Storage の `tokenstr` から取得
- 寿命は観測上 10 ヶ月。切れると 401
- 先頭に `bearer ` プレフィックスを含めて保存しているユーザーもいるが、送信時は除去する

---

## 3. エンドポイント（確認済み）

### 3.1 ファイル一覧（リッチ版）

```
GET /file/
```

末尾スラッシュ必須（無いと 307 リダイレクト）。クエリなし。

レスポンス:
```json
{
  "status": 0,
  "msg": "success",
  "request_id": "",
  "data_file_total": 11,
  "data_file_list": [
    {
      "id": "54c373682c77cab9e3db8d9903890dad",
      "filename": "09-25 会議概要...",
      "fullname": "54c373682c77cab9e3db8d9903890dad.mp3",
      "filesize": 19001025,
      "duration": 4750000,          // ミリ秒
      "start_time": 1168306860000,  // ミリ秒 Unix epoch
      "end_time": 1168311610000,
      "is_trash": false,
      "ori_ready": false,
      "trans_result": [              // フラット配列
        {
          "content": "...",
          "start_time": 0,           // ミリ秒
          "end_time": 19160,
          "speaker": "Speaker 1"
        }
      ],
      "ai_content": "# 会議概要\n...",  // Markdown 形式の AI 要約
      "ori_location": "audiofiles/xxx.mp3"
    }
  ]
}
```

**status 判定**: `status === 0` が成功。それ以外はエラー。HTTP 200 でも status が非 0 なら失敗扱い。

### 3.2 ファイル一覧（簡易版）

```
GET /file/simple/web?skip=0&limit=99999&is_trash=0&sort_by=edit_time&is_desc=true
```

リッチ版と同じ構造だが `trans_result` と `ai_content` は **含まれない**。代わりに `is_trans: true/false` フラグで文字起こし完了を判定できる。大量ファイル時にメタデータだけ欲しい場合に使う。

本ツールは `/file/` を使い、1 リクエストで全部取る方針。

### 3.3 ファイル詳細

```
GET /file/detail/{file_id}
```

レスポンスはリストと**完全に別スキーマ**:
- `data.file_id` (← `id` ではない)
- `data.file_name` (← `filename` ではない)
- `data.file_version` (← `version` ではない)
- `data.content_list`, `data.pre_download_content_list`, `data.download_path_mapping`, `data.embeddings`, `data.extra_data`

本ツールでは `/file/` が trans_result / ai_content を含むので **使っていない**。

### 3.4 署名付き音声 URL 取得

```
GET /file/temp-url/{file_id}?is_opus=0
```

- `is_opus=1` で mp3 と opus の両方、`is_opus=0` で mp3 のみ

レスポンス:
```json
{
  "status": 0,
  "temp_url": "https://plaud-bucket.s3.amazonaws.com/audiofiles/xxx.mp3?AWSAccessKeyId=...&Signature=...&Expires=...",
  "temp_url_opus": null
}
```

S3 の presigned URL。有効期限は Expires クエリで約 1 時間。

### 3.5 音声ダウンロード

`temp_url` または `temp_url_opus` に対して素の `GET`。Authorization ヘッダは **付けない**（URL 自体が署名済み）。

バイナリは mp3 または opus。拡張子はサーバー側 `fullname` から取る。

### 3.6 ユーザー情報

```
GET /user/me
```

サブスク状態、リージョン、メンバーシップ情報が取れる。本ツールでは未使用。

---

## 4. `PATCH /file/download` について

`OPTIONS /file/download` は `allow: PATCH` を返すため「PATCH が download の正解」に見えるが、実際に PATCH しても `{"status":-1,"msg":"file not found","data_file":null,"temp_file_id":null}` と返ってきて何も起きない。

これは恐らく **バルク ZIP エクスポート用の別フロー**（`temp_file_id` を生成してから別エンドポイントで回収する）で、単体ファイルダウンロードには `/file/temp-url/{id}` を使うのが正解。

---

## 5. エラーレスポンス

| HTTP | 意味 | 対処 |
|---|---|---|
| 401 | JWT 期限切れ / 無効 | 即終了、再取得を促す |
| 307 | リダイレクト | 末尾スラッシュ忘れ |
| 405 Method Not Allowed | メソッド違い。`allow` ヘッダ確認 | 別メソッドへ |
| 422 Unprocessable Entity | Pydantic バリデーション失敗 | body のフィールド名確認 |
| 429 | レート制限 | 指数バックオフ |
| 500/502/504 | サーバーエラー | 指数バックオフ |

レスポンス JSON の `status` は独自コード。`status === 0` が成功。

---

## 6. 参考実装

1. https://github.com/openplaud/openplaud — `src/lib/plaud/client.ts` が決定打。本ドキュメントも主にこれを参照
2. https://github.com/leonardsellem/plaud-sync-for-obsidian — Obsidian プラグイン。listing・detail 実装あり（音声 DL はなし）
3. https://github.com/DmytroLitvinov/python-plaud-ai — **公式** Developer Platform 用。本ツールとは無関係

---

## 7. 既知の制約

- PLAUD のアップデートで API パス/スキーマが変わる可能性あり
- レート制限の閾値は非公開。1 分ポーリングなら問題なし
- JWT を奪われると録音全て閲覧可能。Keychain 以外に置かないこと
- 個人利用の範囲で使う。PLAUD 利用規約的にグレー
