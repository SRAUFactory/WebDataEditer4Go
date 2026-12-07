/**
 * エディタ純粋ロジック層（DOM 非依存）
 * 状態データ生成、ファイル保存・クリップボード連携のビジネスロジックを担当する。
 */

const MIN_DIMENSION = 1;
const MAX_DIMENSION = 50;

const FORMAT_META = {
	CSV: { ext: 'csv' },
	TSV: { ext: 'tsv' },
	JSON: { ext: 'json' },
	Markdown: { ext: 'md' }
};

/**
 * 指定された行数・列数の空テーブル（"" 埋め）を作成する。
 * @param {number} rowCount
 * @param {number} colCount
 * @returns {string[][]}
 */
export function createEmptyTable(rowCount, colCount) {
	if (
		!Number.isInteger(rowCount) ||
		!Number.isInteger(colCount) ||
		rowCount < MIN_DIMENSION ||
		rowCount > MAX_DIMENSION ||
		colCount < MIN_DIMENSION ||
		colCount > MAX_DIMENSION
	) {
		throw new Error(`行数・列数は ${MIN_DIMENSION}〜${MAX_DIMENSION} の整数で指定してください`);
	}

	return Array.from({ length: rowCount }, () => Array(colCount).fill(''));
}

/**
 * 指定セルを更新した新しい二次元配列を返す（元配列は変更しない）。
 * @param {string[][]} rows
 * @param {number} rowIdx
 * @param {number} colIdx
 * @param {string} value
 * @returns {string[][]}
 */
export function updateCellInRows(rows, rowIdx, colIdx, value) {
	return rows.map((row, r) => (r === rowIdx ? row.map((cell, c) => (c === colIdx ? value : cell)) : [...row]));
}

/**
 * ファイル形式に応じた拡張子とデフォルトファイル名を返す。
 * @param {'CSV'|'TSV'|'JSON'|'Markdown'} fileType
 * @returns {{ ext: string, fileName: string }}
 */
export function getSaveFileInfo(fileType) {
	const meta = FORMAT_META[fileType] ?? FORMAT_META.CSV;
	return {
		ext: meta.ext,
		fileName: `web-data-editor.${meta.ext}`
	};
}

/**
 * 改行コード選択を無効化すべき形式かどうかを判定する。
 * @param {'CSV'|'TSV'|'JSON'|'Markdown'} fileType
 * @returns {boolean}
 */
export function isLineEndingDisabled(fileType) {
	return fileType === 'JSON';
}

/**
 * ブラウザ環境でファイルを保存する。
 * showSaveFilePicker が利用可能な場合はそれを使用し、非対応の場合は Blob ダウンロードへフォールバックする。
 * @param {string} content
 * @param {string} fileName
 * @param {object} [env] ブラウザ API（テスト用モック注入可能）
 * @returns {Promise<'picker'|'blob'>}
 */
export async function saveContentToBrowser(content, fileName, env = {}) {
	const picker =
		env.showSaveFilePicker ??
		(typeof window !== 'undefined' && 'showSaveFilePicker' in window
			? window.showSaveFilePicker.bind(window)
			: null);

	if (picker) {
		const opts = {
			suggestedName: fileName,
			types: [
				{
					description: 'Data file',
					accept: {
						'text/plain': ['.csv', '.tsv', '.json', '.md']
					}
				}
			]
		};
		const handle = await picker(opts);
		const writable = await handle.createWritable();
		await writable.write(content);
		await writable.close();
		return 'picker';
	}

	const createBlob = env.createBlob ?? ((parts, options) => new Blob(parts, options));
	const createObjectURL = env.createObjectURL ?? ((blob) => URL.createObjectURL(blob));
	const revokeObjectURL = env.revokeObjectURL ?? ((url) => URL.revokeObjectURL(url));
	const createAnchor = env.createAnchor ?? (() => document.createElement('a'));
	const appendAnchor = env.appendAnchor ?? ((a) => document.body.appendChild(a));

	const blob = createBlob([content], { type: 'text/plain;charset=utf-8' });
	const url = createObjectURL(blob);
	const a = createAnchor();
	a.href = url;
	a.download = fileName;
	appendAnchor(a);
	a.click();
	a.remove();
	revokeObjectURL(url);
	return 'blob';
}

/**
 * テキストをクリップボードへコピーする。
 * @param {string} text
 * @param {{ writeText: (t: string) => Promise<void> }} [clipboard]
 * @returns {Promise<void>}
 */
export async function copyTextToClipboard(
	text,
	clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null
) {
	if (!clipboard || typeof clipboard.writeText !== 'function') {
		throw new Error('クリップボード API が利用できません');
	}
	await clipboard.writeText(text);
}
