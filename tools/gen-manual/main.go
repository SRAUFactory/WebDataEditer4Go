package main

import (
	"flag"
	"fmt"
	"html"
	"os"
	"path/filepath"
	"strings"
	"unicode"
)

func main() {
	inPath := flag.String("in", filepath.Join("docs", "manual", "README.md"), "input markdown file")
	outPath := flag.String("out", filepath.Join("web", "manual.html"), "output HTML file")
	flag.Parse()

	src, err := os.ReadFile(*inPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to read %s: %v\n", *inPath, err)
		os.Exit(1)
	}

	htmlDoc := buildFullHTML(string(src))

	if err := os.MkdirAll(filepath.Dir(*outPath), 0o755); err != nil {
		fmt.Fprintf(os.Stderr, "failed to create output dir: %v\n", err)
		os.Exit(1)
	}
	if err := os.WriteFile(*outPath, []byte(htmlDoc), 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "failed to write %s: %v\n", *outPath, err)
		os.Exit(1)
	}
	fmt.Printf("Generated %s from %s\n", *outPath, *inPath)
}

func buildFullHTML(md string) string {
	body := markdownToHTML(md)
	return fmt.Sprintf(`<!DOCTYPE html>
<html lang="ja">
<head>
	<meta charset="UTF-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1.0" />
	<title>マニュアル - Web Data Editor</title>
	<style>
		body {
			margin: 0;
			padding: 1.25rem 1.5rem;
			font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans JP', sans-serif;
			line-height: 1.65;
			color: #222222;
			background: #ffffff;
		}
		h1, h2, h3 {
			color: #17407d;
			margin-top: 1.25rem;
			margin-bottom: 0.5rem;
		}
		h1 {
			margin-top: 0;
			border-bottom: 2px solid #e0e7f1;
			padding-bottom: 0.35rem;
		}
		p {
			margin: 0.4rem 0;
		}
		ul, ol {
			margin: 0.4rem 0;
			padding-left: 1.5rem;
		}
		li {
			margin: 0.25rem 0;
		}
		code {
			background: #f2f5fa;
			border: 1px solid #dce4f0;
			border-radius: 3px;
			padding: 0.1rem 0.35rem;
			font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
			font-size: 0.9em;
		}
	</style>
</head>
<body>
%s
</body>
</html>
`, body)
}

// formatInline escapes HTML and converts backtick inline code spans to <code>...</code>.
func formatInline(text string) string {
	var b strings.Builder
	for len(text) > 0 {
		start := strings.IndexByte(text, '`')
		if start < 0 {
			b.WriteString(html.EscapeString(text))
			break
		}
		end := strings.IndexByte(text[start+1:], '`')
		if end < 0 {
			b.WriteString(html.EscapeString(text))
			break
		}
		b.WriteString(html.EscapeString(text[:start]))
		b.WriteString("<code>")
		b.WriteString(html.EscapeString(text[start+1 : start+1+end]))
		b.WriteString("</code>")
		text = text[start+1+end+1:]
	}
	return b.String()
}

// parseOrderedItem checks if trimmed line starts with "<digits>. ".
func parseOrderedItem(trimmed string) (string, bool) {
	i := 0
	for i < len(trimmed) && unicode.IsDigit(rune(trimmed[i])) {
		i++
	}
	if i > 0 && i+1 < len(trimmed) && trimmed[i] == '.' && trimmed[i+1] == ' ' {
		return trimmed[i+2:], true
	}
	return "", false
}

// normalizeLineIndent strips a single common leading space (present in the legacy README.md) while keeping relative indentation.
func normalizeLines(md string) []string {
	md = strings.ReplaceAll(md, "\r\n", "\n")
	raw := strings.Split(md, "\n")
	if len(raw) > 0 && strings.HasPrefix(raw[0], " #") {
		for i, l := range raw {
			raw[i] = strings.TrimPrefix(l, " ")
		}
	}
	return raw
}

func markdownToHTML(md string) string {
	lines := normalizeLines(md)
	var out strings.Builder

	inUL := false
	inNestedUL := false
	inOL := false
	openLI := false

	closeLists := func() {
		if inNestedUL {
			out.WriteString("</ul>")
			inNestedUL = false
		}
		if openLI {
			out.WriteString("</li>\n")
			openLI = false
		}
		if inUL {
			out.WriteString("</ul>\n")
			inUL = false
		}
		if inOL {
			out.WriteString("</ol>\n")
			inOL = false
		}
	}

	for _, rawLine := range lines {
		trimmed := strings.TrimSpace(rawLine)
		if trimmed == "" {
			closeLists()
			continue
		}

		// Headings
		if strings.HasPrefix(trimmed, "### ") {
			closeLists()
			out.WriteString("<h3>" + formatInline(strings.TrimPrefix(trimmed, "### ")) + "</h3>\n")
			continue
		}
		if strings.HasPrefix(trimmed, "## ") {
			closeLists()
			out.WriteString("<h2>" + formatInline(strings.TrimPrefix(trimmed, "## ")) + "</h2>\n")
			continue
		}
		if strings.HasPrefix(trimmed, "# ") {
			closeLists()
			out.WriteString("<h1>" + formatInline(strings.TrimPrefix(trimmed, "# ")) + "</h1>\n")
			continue
		}

		// Nested unordered list (2+ leading spaces before * or -)
		if (strings.HasPrefix(rawLine, "  * ") || strings.HasPrefix(rawLine, "  - ")) && inUL {
			itemText := strings.TrimSpace(rawLine)[2:]
			if !inNestedUL {
				out.WriteString("<ul>\n")
				inNestedUL = true
			}
			out.WriteString("<li>" + formatInline(itemText) + "</li>\n")
			continue
		}

		// Top-level unordered list
		if strings.HasPrefix(trimmed, "* ") || strings.HasPrefix(trimmed, "- ") {
			if inOL {
				closeLists()
			}
			if inNestedUL {
				out.WriteString("</ul>")
				inNestedUL = false
			}
			if openLI {
				out.WriteString("</li>\n")
				openLI = false
			}
			if !inUL {
				out.WriteString("<ul>\n")
				inUL = true
			}
			out.WriteString("<li>" + formatInline(trimmed[2:]))
			openLI = true
			continue
		}

		// Ordered list
		if itemText, ok := parseOrderedItem(trimmed); ok {
			if inUL {
				closeLists()
			}
			if !inOL {
				out.WriteString("<ol>\n")
				inOL = true
			}
			out.WriteString("<li>" + formatInline(itemText) + "</li>\n")
			continue
		}

		// Paragraph
		closeLists()
		out.WriteString("<p>" + formatInline(trimmed) + "</p>\n")
	}

	closeLists()
	return strings.TrimRight(out.String(), "\n")
}
