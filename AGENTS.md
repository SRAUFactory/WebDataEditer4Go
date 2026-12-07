# WebDataEditer4Go Agent Rules

AI エージェント向けの作業ルールです。プロジェクトの目的・機能・開発手順は [README.md](README.md)、仕様は `docs/spec/` を参照してください。このファイルには、それらを前提に「守るべきこと」だけを書きます。

## 1. 開発方針

- **仕様駆動(SDD)**: 作業の前に `docs/spec/` の仕様を更新し、テストを先に書いてから実装する。
  - `docs/spec/features.md`: 機能一覧・UI 挙動
  - `docs/spec/wasm_js_boundary.md`: Go(wasm)と JS の境界(公開関数、JSON の形式、状態の持ち主)
- 仕様にないことを実装しない。仕様と実装が食い違ったら、実装より先に仕様を直す。

## 2. 依存ゼロ

- Go のサードパーティ依存を追加しない(`go.mod` に `require` を増やさない)。標準ライブラリで書く。
- npm パッケージを追加しない(`package.json` を作らない)。bundler も使わず、ES modules のまま配信する。
- Go のバージョンは `go.mod` を正とする。バージョンをこのファイルや他のドキュメントに直書きしない(更新は Issue で管理する)。

## 3. Go と JS の責務の分担

- **状態は JS が持つ。** Go(wasm)はステートレスなデータ変換・テーブル操作エンジンとして作る。
  - Go: CSV/TSV/JSON/Markdown のパースとシリアライズ、行列の挿入・削除・採番・複製
  - JS: UI イベント、DOM の構築と更新、File API・Blob・クリップボードなどのブラウザ API
- Go から JS への戻り値は、`docs/spec/wasm_js_boundary.md` の JSON エンベロープ(`success` / `data` / `content` / `error`)に従う。
- ロジックを JS に書かない。表の操作や形式変換は Go 側の公開関数を呼ぶ。

## 4. セキュリティ(XSS 対策)

- JS で **`innerHTML` を使わない。** DOM は `createElement` と `textContent` で組み立てる。
- ユーザーが入力したデータや読み込んだファイルの内容を、HTML として解釈させない。
- 旧実装(サーバー側レンダリング)は `template.HTML` にエスケープなしで値を埋め込んでおり、XSS の脆弱性があった。再発させない。

## 5. テスト

- Go: `go test ./...`。表形式のテスト(table-driven)で書き、`testdata/` のサンプルをフィクスチャとして使う。
- JS: Node.js 組み込みのテストランナー(`node --test`)を使う。npm パッケージは使わない。
  - ロジック層(wasm ラッパー、状態の受け渡し)を単体でテストする。ブラウザ API はテスト内でモックする。
  - DOM 層はロジックを持たない薄い作りに保つ。
- ブラウザの自動操作によるスモークテストは入れない(npm 依存ゼロの方針と衝突するため)。DOM 層は実機で確認する。

## 6. ビルド

- ビルドコマンド: `go run ./tools/build`（`docs/spec/build.md` に準拠し、マニュアル HTML 生成・WASM ビルド・`wasm_exec.js` コピー・配信物チェック・サイズ表示を一括実行する）
- 内訳（個別コマンド）:
  - マニュアル: `go run ./tools/gen-manual -out web/manual.html`
  - wasm: `GOOS=js GOARCH=wasm go build -trimpath "-ldflags=-s -w" -o web/main.wasm ./cmd/wasm`
  - `wasm_exec.js`: `$(go env GOROOT)/lib/wasm/wasm_exec.js` からコピー（`tools/build` により `main.wasm` と同じツールチェーンから生成される）
- ビルド成果物(`web/main.wasm`, `web/wasm_exec.js`, `web/manual.html`)はコミットしない。

## 7. Issue

- 本文には必ず `## 概要` と `## 実装計画` の見出しを付ける。
- 作業内容が多い場合は、レビューしやすいようフェーズごとの Issue に分ける。親 Issue には、子 Issue へのチェックリストと依存関係を書く。

## 8. Git

- コミットを作成する前に、`git config` で次を設定する(Claude 名義ではなくユーザー名義でコミットするため)。
  - `user.name`: `SRAUFactory`
  - `user.email`: `srau.factory@gmail.com`
- 既定ブランチは `master`。作業ブランチを切り、PR を出して取り込む。`master` に直接コミットしない。
- PR の本文には、対応する Issue を `Closes #<番号>` の形で書く。
