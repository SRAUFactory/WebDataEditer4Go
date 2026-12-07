import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

import {
	parseData,
	serializeData,
	applyTableOperation
} from '../../web/js/wasm-client.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

let tmpDir;
let wasmApi;

test.before(async () => {
	// Locate GOROOT and build wasm into a temporary directory
	const goroot = execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim();
	const wasmExecPath = path.join(goroot, 'lib', 'wasm', 'wasm_exec.js');

	tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wde-wasm-test-'));
	const wasmOutPath = path.join(tmpDir, 'main.wasm');

	execFileSync('go', ['build', '-o', wasmOutPath, './cmd/wasm'], {
		cwd: repoRoot,
		env: { ...process.env, GOOS: 'js', GOARCH: 'wasm' }
	});

	// Load Go's wasm_exec.js (sets globalThis.Go)
	await import(wasmExecPath);

	const go = new globalThis.Go();
	const wasmBytes = await fs.readFile(wasmOutPath);
	const { instance } = await WebAssembly.instantiate(wasmBytes, go.importObject);

	// Run Go WASM in background (main blocks on <-c)
	go.run(instance);

	// Wait until globalThis.WebDataEditor is registered
	for (let i = 0; i < 100; i++) {
		if (globalThis.WebDataEditor) {
			wasmApi = globalThis.WebDataEditor;
			break;
		}
		await new Promise((r) => setTimeout(r, 10));
	}
	assert.ok(wasmApi, 'WebDataEditor should be registered on globalThis');
});

test.after(async () => {
	if (tmpDir) {
		await fs.rm(tmpDir, { recursive: true, force: true });
	}
});

test('WASM integration: parseData with testdata fixtures', async () => {
	const fixtures = [
		{ file: 'sample-lf.csv', format: 'CSV' },
		{ file: 'sample-crlf.csv', format: 'CSV' },
		{ file: 'sample-cr.csv', format: 'CSV' },
		{ file: 'sample-jp.csv', format: 'CSV' },
		{ file: 'sample-html-tag.csv', format: 'CSV' },
		{ file: 'sample-lf.tsv', format: 'TSV' },
		{ file: 'sample-crlf.tsv', format: 'TSV' },
		{ file: 'sample-cr.tsv', format: 'TSV' }
	];

	for (const fx of fixtures) {
		const content = await fs.readFile(path.join(repoRoot, 'testdata', fx.file), 'utf8');
		const rows = parseData(wasmApi, content, fx.format, 'LF');
		assert.ok(Array.isArray(rows) && rows.length > 0, `${fx.file} should parse into non-empty rows`);
	}
});

test('WASM integration: parseData and serializeData roundtrip with multiline CSV', () => {
	const csv = '"a,b","c\nd"\n"1","2"';
	const rows = parseData(wasmApi, csv, 'CSV', 'LF');
	assert.deepEqual(rows, [
		['a,b', 'c\nd'],
		['1', '2']
	]);

	const md = serializeData(wasmApi, rows, 'Markdown', 'LF');
	assert.equal(md, '| a,b | c d |\n| --- | --- |\n| 1 | 2 |');
});

test('WASM integration: applyTableOperation performs row/col operations', () => {
	let rows = [
		['a', 'b'],
		['c', 'd']
	];
	rows = applyTableOperation(wasmApi, rows, 'insertRow', { index: 0, position: 'after' });
	assert.deepEqual(rows, [
		['a', 'b'],
		['', ''],
		['c', 'd']
	]);

	rows = applyTableOperation(wasmApi, rows, 'assignCol', { index: 1 });
	assert.deepEqual(rows, [
		['a', '1'],
		['', '2'],
		['c', '3']
	]);

	rows = applyTableOperation(wasmApi, rows, 'deleteRow', { index: 1 });
	assert.deepEqual(rows, [
		['a', '1'],
		['c', '3']
	]);
});
