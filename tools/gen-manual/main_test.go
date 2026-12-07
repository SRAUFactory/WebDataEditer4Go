package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMarkdownToHTML(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		contains []string
	}{
		{
			name:  "headings and paragraph",
			input: "# Title\nIntro line.\n\n## Section\n### Sub",
			contains: []string{
				"<h1>Title</h1>",
				"<p>Intro line.</p>",
				"<h2>Section</h2>",
				"<h3>Sub</h3>",
			},
		},
		{
			name:  "unordered list with nested item",
			input: "* Item 1\n  * Sub item\n* Item 2",
			contains: []string{
				"<ul>",
				"<li>Item 1<ul>",
				"<li>Sub item</li>",
				"</ul></li>",
				"<li>Item 2</li>",
				"</ul>",
			},
		},
		{
			name:  "ordered list with inline code",
			input: "1. Click `新規作成`\n2. Click `作成`",
			contains: []string{
				"<ol>",
				"<li>Click <code>新規作成</code></li>",
				"<li>Click <code>作成</code></li>",
				"</ol>",
			},
		},
		{
			name:  "escapes html special characters",
			input: "# <script>alert(1)</script>\nUse `<b>tag</b>` safely",
			contains: []string{
				"<h1>&lt;script&gt;alert(1)&lt;/script&gt;</h1>",
				"<p>Use <code>&lt;b&gt;tag&lt;/b&gt;</code> safely</p>",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := markdownToHTML(tt.input)
			for _, want := range tt.contains {
				if !strings.Contains(got, want) {
					t.Errorf("expected output to contain %q\ngot:\n%s", want, got)
				}
			}
		})
	}
}

func TestGenerateManualFromFixture(t *testing.T) {
	inPath := filepath.Join("..", "..", "docs", "manual", "README.md")
	data, err := os.ReadFile(inPath)
	if err != nil {
		t.Fatalf("failed to read %s: %v", inPath, err)
	}
	doc := buildFullHTML(string(data))
	for _, want := range []string{
		"<!DOCTYPE html>",
		"<h1>web-data-editor</h1>",
		"<h2>feature</h2>",
		"<code>新規作成</code>",
		"</html>",
	} {
		if !strings.Contains(doc, want) {
			t.Errorf("generated manual HTML missing %q", want)
		}
	}
}
