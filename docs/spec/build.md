# WebDataEditer4Go 仕様書: ビルドと配信物

本仕様書は、WebDataEditer4Go のビルドツール (`tools/build`) および GitHub Pages 向け配信物 (`web/`) の構成と手順を定義するものです。

---

## 1. 配信物の構成

配信対象ディレクトリ（既定: `web/`）には、ES modules・素の HTML/CSS・Go WASM ランタイムを含み、bundler や npm パッケージを使用しない。

- **リポジトリ管理ファイル（静的アセット）**:
  - `web/index.html`
  - `web/styles.css`
  - `web/js/app.js`
  - `web/js/dom-helpers.js`
  - `web/js/editor-logic.js`
  - `web/js/wasm-client.js`
- **ビルド生成物（`.gitignore` 対象）**:
  - `web/manual.html` (`tools/gen-manual` により生成)
  - `web/main.wasm` (`./cmd/wasm` を `GOOS=js GOARCH=wasm` でビルド)
  - `web/wasm_exec.js` (`$(go env GOROOT)/lib/wasm/wasm_exec.js` からコピー)

---

## 2. ビルドツール (`tools/build`) 仕様

### 2.1. 実行方法・前提条件
- リポジトリのルートディレクトリ（`go.mod` が存在するディレクトリ）で実行する:
  ```bash
  go run ./tools/build [-out web]
  ```
- `-out` フラグ: 配信物の出力先ディレクトリを指定する（既定値: `web`）。
- ルート以外で実行した場合（`go.mod` が読み込めない場合）はエラー終了する。
- 依存関係は Go 標準ライブラリのみを使用し、外部コマンドは `go` のみを用いる（`cp` や `gzip` 等の外部コマンドに依存しない）。

### 2.2. ビルド手順
いずれかの手順で失敗した場合は、即座に `[手順名] 原因` の形式で標準エラー出力に表示し、終了コード `1` で終了する。

1. **事前確認 (`[事前確認]`)**:
   - `go env GOVERSION` と `go env GOROOT` を取得し、`go.mod` に記載された `go` ディレクティブのバージョンと合わせて表示する。
2. **マニュアル生成 (`[マニュアル]`)**:
   - `go run ./tools/gen-manual -out <out>/manual.html` を実行する。
3. **WASM ビルド (`[wasm]`)**:
   - サブプロセスの環境変数にのみ `GOOS=js` と `GOARCH=wasm` を設定し、以下を実行する:
     `go build -trimpath -ldflags=-s -w -o <out>/main.wasm ./cmd/wasm`
   - （`-ldflags=-s -w` は 1 つの引数として渡す）
4. **wasm_exec.js コピー (`[wasm_exec.js]`)**:
   - 手順 1 で取得した `GOROOT` の `lib/wasm/wasm_exec.js` を `<out>/wasm_exec.js` へコピーする。
   - 出力先が `web` 以外の場合は、`web/` 配下の静的アセット（`index.html`、`styles.css`、`js/`）も `<out>/` にコピーする。
5. **配信物チェック (`[配信物チェック]`)**:
   - `<out>/` に `index.html`、`styles.css`、`js/app.js`、`manual.html`、`main.wasm`、`wasm_exec.js` が存在し、かつファイルサイズが 0 バイトより大きいことを検証する。
   - `<out>/main.wasm` の先頭 4 バイトが WebAssembly のマジックナンバー（`\x00asm`）であることを検証する。
6. **サイズ表示 (`[サイズ表示]`)**:
   - `<out>/main.wasm` の生サイズ（バイト）と、`compress/gzip`（`gzip.BestCompression`）で圧縮した後のサイズ（バイト）を計算・表示する。

---

## 3. Go バージョン一致の保証

- 手順 1・3・4 を同一プロセス・同一環境で実行することで、`go` コマンドが選択した単一のツールチェーン（`GOTOOLCHAIN=auto` による自動切り替え時を含む）から `main.wasm` のビルドと `wasm_exec.js` のコピーを行う。
- バージョンの大小比較ロジックは実装せず、`go.mod` の要件を満たさない場合は `go` コマンド自身のエラー検出に委ねる。
