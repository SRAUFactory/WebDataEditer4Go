import test from 'node:test';
import assert from 'node:assert/strict';

import {
	createEmptyTable,
	updateCellInRows,
	getSaveFileInfo,
	isLineEndingDisabled,
	saveContentToBrowser,
	copyTextToClipboard
} from '../../web/js/editor-logic.js';
import {
	parseData,
	serializeData,
	applyTableOperation
} from '../../web/js/wasm-client.js';

test('createEmptyTable creates specified dimensions filled with empty strings', () => {
	const rows = createEmptyTable(2, 3);
	assert.deepEqual(rows, [
		['', '', ''],
		['', '', '']
	]);
});

test('createEmptyTable validates bounds (1..50)', () => {
	assert.throws(() => createEmptyTable(0, 3), /1〜50/);
	assert.throws(() => createEmptyTable(51, 3), /1〜50/);
	assert.throws(() => createEmptyTable(3, 0), /1〜50/);
	assert.throws(() => createEmptyTable(3, 51), /1〜50/);
});

test('updateCellInRows returns a new 2D array without mutating original', () => {
	const original = [
		['a', 'b'],
		['c', 'd']
	];
	const updated = updateCellInRows(original, 1, 0, 'X');
	assert.deepEqual(updated, [
		['a', 'b'],
		['X', 'd']
	]);
	assert.deepEqual(original, [
		['a', 'b'],
		['c', 'd']
	]);
});

test('getSaveFileInfo returns expected fileName and extension', () => {
	assert.deepEqual(getSaveFileInfo('CSV'), { ext: 'csv', fileName: 'web-data-editor.csv' });
	assert.deepEqual(getSaveFileInfo('TSV'), { ext: 'tsv', fileName: 'web-data-editor.tsv' });
	assert.deepEqual(getSaveFileInfo('JSON'), { ext: 'json', fileName: 'web-data-editor.json' });
	assert.deepEqual(getSaveFileInfo('Markdown'), { ext: 'md', fileName: 'web-data-editor.md' });
});

test('isLineEndingDisabled is true only for JSON', () => {
	assert.equal(isLineEndingDisabled('JSON'), true);
	assert.equal(isLineEndingDisabled('CSV'), false);
	assert.equal(isLineEndingDisabled('TSV'), false);
	assert.equal(isLineEndingDisabled('Markdown'), false);
});

test('saveContentToBrowser uses showSaveFilePicker when available', async () => {
	let writtenContent = null;
	let closed = false;
	let pickerOpts = null;

	const env = {
		showSaveFilePicker: async (opts) => {
			pickerOpts = opts;
			return {
				createWritable: async () => ({
					write: async (c) => {
						writtenContent = c;
					},
					close: async () => {
						closed = true;
					}
				})
			};
		}
	};

	const result = await saveContentToBrowser('a,b\n1,2', 'web-data-editor.csv', env);
	assert.equal(result, 'picker');
	assert.equal(pickerOpts.suggestedName, 'web-data-editor.csv');
	assert.equal(writtenContent, 'a,b\n1,2');
	assert.equal(closed, true);
});

test('saveContentToBrowser falls back to Blob anchor download when showSaveFilePicker is unavailable', async () => {
	let clicked = false;
	let removed = false;
	let revokedUrl = null;
	const createdAnchor = {
		href: '',
		download: '',
		click: () => {
			clicked = true;
		},
		remove: () => {
			removed = true;
		}
	};

	const env = {
		createBlob: (parts, options) => ({ parts, options }),
		createObjectURL: () => 'blob:mock-url',
		revokeObjectURL: (url) => {
			revokedUrl = url;
		},
		createAnchor: () => createdAnchor,
		appendAnchor: () => {}
	};

	const result = await saveContentToBrowser('a\tb', 'web-data-editor.tsv', env);
	assert.equal(result, 'blob');
	assert.equal(createdAnchor.href, 'blob:mock-url');
	assert.equal(createdAnchor.download, 'web-data-editor.tsv');
	assert.equal(clicked, true);
	assert.equal(removed, true);
	assert.equal(revokedUrl, 'blob:mock-url');
});

test('copyTextToClipboard writes text via clipboard API', async () => {
	let copied = '';
	await copyTextToClipboard('| a | b |', {
		writeText: async (text) => {
			copied = text;
		}
	});
	assert.equal(copied, '| a | b |');
});

test('wasm-client wrappers unwrap JSON envelope and throw on error', () => {
	const mockApi = {
		parseData: (content, fmt, lf) => {
			if (content === 'bad') {
				return JSON.stringify({ success: false, error: 'parse failed' });
			}
			return JSON.stringify({ success: true, data: [['h1', 'h2']] });
		},
		serializeData: () => JSON.stringify({ success: true, content: 'h1,h2' }),
		applyTableOperation: () => JSON.stringify({ success: true, data: [['h1', 'h2'], ['', '']] })
	};

	assert.deepEqual(parseData(mockApi, 'h1,h2', 'CSV', 'LF'), [['h1', 'h2']]);
	assert.throws(() => parseData(mockApi, 'bad', 'CSV', 'LF'), /parse failed/);
	assert.equal(serializeData(mockApi, [['h1', 'h2']], 'CSV', 'LF'), 'h1,h2');
	assert.deepEqual(applyTableOperation(mockApi, [['h1', 'h2']], 'insertRow', { index: 0, position: 'after' }), [
		['h1', 'h2'],
		['', '']
	]);
});
