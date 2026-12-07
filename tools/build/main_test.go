package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseGoModVersion(t *testing.T) {
	tests := []struct {
		name    string
		content string
		want    string
		wantErr bool
	}{
		{
			name:    "valid go.mod",
			content: "module github.com/SRAUFactory/WebDataEditer4Go\n\ngo 1.27.4\n",
			want:    "1.27.4",
		},
		{
			name:    "missing go directive",
			content: "module example.com/test\n",
			wantErr: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := parseGoModVersion(tt.content)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("expected error, got nil")
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != tt.want {
				t.Errorf("got %q, want %q", got, tt.want)
			}
		})
	}
}

func TestIsWasmMagic(t *testing.T) {
	tests := []struct {
		name string
		data []byte
		want bool
	}{
		{name: "valid wasm magic", data: []byte{0x00, 'a', 's', 'm', 0x01, 0x00, 0x00, 0x00}, want: true},
		{name: "too short", data: []byte{0x00, 'a', 's'}, want: false},
		{name: "wrong magic", data: []byte{'#', '!', '/', 'b'}, want: false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := isWasmMagic(tt.data); got != tt.want {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}
}

func TestVerifyArtifacts(t *testing.T) {
	createValidDir := func(t *testing.T) string {
		t.Helper()
		dir := t.TempDir()
		files := map[string][]byte{
			"index.html":   []byte("<html></html>"),
			"styles.css":   []byte("body {}"),
			"js/app.js":    []byte("console.log(1);"),
			"manual.html":  []byte("<h1>Manual</h1>"),
			"main.wasm":    {0x00, 'a', 's', 'm', 0x01, 0x00, 0x00, 0x00},
			"wasm_exec.js": []byte("// go wasm"),
		}
		for rel, content := range files {
			p := filepath.Join(dir, rel)
			if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(p, content, 0o644); err != nil {
				t.Fatal(err)
			}
		}
		return dir
	}

	t.Run("all valid artifacts", func(t *testing.T) {
		dir := createValidDir(t)
		if err := verifyArtifacts(dir); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
	})

	t.Run("missing file", func(t *testing.T) {
		dir := createValidDir(t)
		if err := os.Remove(filepath.Join(dir, "manual.html")); err != nil {
			t.Fatal(err)
		}
		err := verifyArtifacts(dir)
		if err == nil || !strings.Contains(err.Error(), "manual.html") {
			t.Fatalf("expected error mentioning manual.html, got: %v", err)
		}
	})

	t.Run("empty file", func(t *testing.T) {
		dir := createValidDir(t)
		if err := os.WriteFile(filepath.Join(dir, "styles.css"), []byte{}, 0o644); err != nil {
			t.Fatal(err)
		}
		err := verifyArtifacts(dir)
		if err == nil || !strings.Contains(err.Error(), "styles.css") {
			t.Fatalf("expected error mentioning styles.css, got: %v", err)
		}
	})

	t.Run("invalid wasm magic", func(t *testing.T) {
		dir := createValidDir(t)
		if err := os.WriteFile(filepath.Join(dir, "main.wasm"), []byte("not wasm"), 0o644); err != nil {
			t.Fatal(err)
		}
		err := verifyArtifacts(dir)
		if err == nil || !strings.Contains(err.Error(), "WebAssembly") {
			t.Fatalf("expected error mentioning WebAssembly magic, got: %v", err)
		}
	})
}

func TestMeasureWasmSize(t *testing.T) {
	dir := t.TempDir()
	wasmPath := filepath.Join(dir, "main.wasm")
	sample := append([]byte{0x00, 'a', 's', 'm', 0x01, 0x00, 0x00, 0x00}, make([]byte, 1024)...)
	if err := os.WriteFile(wasmPath, sample, 0o644); err != nil {
		t.Fatal(err)
	}

	rawSize, gzipSize, err := measureWasmSize(wasmPath)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if rawSize != int64(len(sample)) {
		t.Errorf("rawSize = %d, want %d", rawSize, len(sample))
	}
	if gzipSize <= 0 || gzipSize >= rawSize {
		t.Errorf("unexpected gzipSize = %d (rawSize = %d)", gzipSize, rawSize)
	}
}
