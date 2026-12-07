package main

import (
	"bytes"
	"compress/gzip"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

type stepError struct {
	step string
	err  error
}

func (e *stepError) Error() string {
	return fmt.Sprintf("[%s] %v", e.step, e.err)
}

func main() {
	outDir := flag.String("out", "web", "output directory for distribution artifacts")
	flag.Parse()

	if err := runBuild(*outDir); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func runBuild(outDir string) error {
	goModVer, goVersion, goRoot, err := preflightCheck()
	if err != nil {
		return &stepError{step: "事前確認", err: err}
	}
	fmt.Printf("[事前確認] go.mod: %s, toolchain: %s, GOROOT: %s\n", goModVer, goVersion, goRoot)

	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return &stepError{step: "事前確認", err: fmt.Errorf("出力ディレクトリの作成に失敗しました: %w", err)}
	}

	if err := buildManual(outDir); err != nil {
		return &stepError{step: "マニュアル", err: err}
	}

	if err := buildWasm(outDir); err != nil {
		return &stepError{step: "wasm", err: err}
	}

	if err := copyWasmExec(goRoot, outDir); err != nil {
		return &stepError{step: "wasm_exec.js", err: err}
	}

	if filepath.Clean(outDir) != "web" {
		if err := copyStaticAssets("web", outDir); err != nil {
			return &stepError{step: "静的アセット", err: err}
		}
	}

	if err := verifyArtifacts(outDir); err != nil {
		return &stepError{step: "配信物チェック", err: err}
	}

	wasmPath := filepath.Join(outDir, "main.wasm")
	rawSize, gzipSize, err := measureWasmSize(wasmPath)
	if err != nil {
		return &stepError{step: "サイズ表示", err: err}
	}
	fmt.Printf("[サイズ表示] main.wasm: %d bytes (%.2f MiB), gzip: %d bytes (%.2f MiB)\n",
		rawSize, float64(rawSize)/(1024*1024),
		gzipSize, float64(gzipSize)/(1024*1024),
	)
	return nil
}

func preflightCheck() (goModVer, goVersion, goRoot string, err error) {
	modBytes, err := os.ReadFile("go.mod")
	if err != nil {
		return "", "", "", fmt.Errorf("go.mod を読み込めません（リポジトリのルートで実行してください）: %w", err)
	}
	goModVer, err = parseGoModVersion(string(modBytes))
	if err != nil {
		return "", "", "", err
	}

	goVersion, err = goEnv("GOVERSION")
	if err != nil {
		return "", "", "", fmt.Errorf("go env GOVERSION の取得に失敗しました: %w", err)
	}
	goRoot, err = goEnv("GOROOT")
	if err != nil {
		return "", "", "", fmt.Errorf("go env GOROOT の取得に失敗しました: %w", err)
	}
	return goModVer, goVersion, goRoot, nil
}

func parseGoModVersion(content string) (string, error) {
	for _, line := range strings.Split(content, "\n") {
		fields := strings.Fields(line)
		if len(fields) == 2 && fields[0] == "go" {
			return fields[1], nil
		}
	}
	return "", errors.New("go.mod に go バージョン指定が見つかりません")
}

func goEnv(name string) (string, error) {
	cmd := exec.Command("go", "env", name)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg != "" {
			return "", fmt.Errorf("%w: %s", err, msg)
		}
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}

func buildManual(outDir string) error {
	outPath := filepath.Join(outDir, "manual.html")
	cmd := exec.Command("go", "run", "./tools/gen-manual", "-out", outPath)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}

func buildWasm(outDir string) error {
	outPath := filepath.Join(outDir, "main.wasm")
	cmd := exec.Command("go", "build", "-trimpath", "-ldflags=-s -w", "-o", outPath, "./cmd/wasm")
	cmd.Env = append(os.Environ(), "GOOS=js", "GOARCH=wasm")
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}

func copyWasmExec(goRoot, outDir string) error {
	src := filepath.Join(goRoot, "lib", "wasm", "wasm_exec.js")
	dst := filepath.Join(outDir, "wasm_exec.js")
	if err := copyFile(src, dst); err != nil {
		return fmt.Errorf("%s から %s へのコピーに失敗しました: %w", src, dst, err)
	}
	fmt.Printf("[wasm_exec.js] Copied %s -> %s\n", src, dst)
	return nil
}

func copyStaticAssets(srcDir, dstDir string) error {
	staticFiles := []string{"index.html", "styles.css"}
	for _, f := range staticFiles {
		if err := copyFile(filepath.Join(srcDir, f), filepath.Join(dstDir, f)); err != nil {
			return err
		}
	}
	return copyDir(filepath.Join(srcDir, "js"), filepath.Join(dstDir, "js"))
}

func copyDir(srcDir, dstDir string) error {
	return filepath.WalkDir(srcDir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(srcDir, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dstDir, rel)
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		return copyFile(path, target)
	})
}

func copyFile(src, dst string) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer out.Close()

	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	return out.Close()
}

func isWasmMagic(data []byte) bool {
	return len(data) >= 4 && data[0] == 0x00 && data[1] == 'a' && data[2] == 's' && data[3] == 'm'
}

func verifyArtifacts(outDir string) error {
	required := []string{
		"index.html",
		"styles.css",
		filepath.Join("js", "app.js"),
		"manual.html",
		"main.wasm",
		"wasm_exec.js",
	}

	for _, rel := range required {
		p := filepath.Join(outDir, rel)
		info, err := os.Stat(p)
		if err != nil {
			return fmt.Errorf("配信物 %s が見つかりません: %w", rel, err)
		}
		if info.Size() == 0 {
			return fmt.Errorf("配信物 %s が空です", rel)
		}
	}

	wasmPath := filepath.Join(outDir, "main.wasm")
	f, err := os.Open(wasmPath)
	if err != nil {
		return err
	}
	defer f.Close()

	header := make([]byte, 4)
	n, err := io.ReadFull(f, header)
	if err != nil || n < 4 || !isWasmMagic(header) {
		return errors.New("main.wasm の先頭が WebAssembly マジックナンバー (\\0asm) ではありません")
	}

	return nil
}

func measureWasmSize(wasmPath string) (rawSize int64, gzipSize int64, err error) {
	data, err := os.ReadFile(wasmPath)
	if err != nil {
		return 0, 0, err
	}
	rawSize = int64(len(data))

	var buf bytes.Buffer
	gw, err := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	if err != nil {
		return 0, 0, err
	}
	if _, err := gw.Write(data); err != nil {
		return 0, 0, err
	}
	if err := gw.Close(); err != nil {
		return 0, 0, err
	}
	return rawSize, int64(buf.Len()), nil
}
