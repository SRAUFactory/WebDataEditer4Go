/**
 * Go WASM クライアントモジュール（DOM 非依存）
 * window.WebDataEditor (または globalThis.WebDataEditor) の公開関数を呼び出す。
 */

/**
 * WASM からの JSON レスポンスを検証・展開する。
 * @param {string} rawJson
 * @returns {any}
 */
function unwrapResponse(rawJson) {
	let res;
	try {
		res = JSON.parse(rawJson);
	} catch (err) {
		throw new Error(`WASM response parse error: ${err.message}`);
	}
	if (!res || res.success !== true) {
		throw new Error(res?.error || 'Unknown WASM error');
	}
	return res;
}

/**
 * Go WASM モジュールを読み込み、WebDataEditor API が利用可能になるまで待機する。
 * instantiateStreaming が失敗した場合（GitHub Pages 等での MIME タイプ差異）は ArrayBuffer 経由にフォールバックする。
 * @param {string} wasmUrl
 * @param {object} [options]
 * @param {number} [options.timeoutMs=10000]
 * @returns {Promise<object>}
 */
export async function initWasm(wasmUrl = './main.wasm', { timeoutMs = 10000 } = {}) {
	if (globalThis.WebDataEditor) {
		return globalThis.WebDataEditor;
	}
	if (typeof globalThis.Go !== 'function') {
		throw new Error('wasm_exec.js が読み込まれていません (globalThis.Go is not defined)');
	}

	const go = new globalThis.Go();
	let result;

	if (typeof WebAssembly.instantiateStreaming === 'function') {
		try {
			result = await WebAssembly.instantiateStreaming(fetch(wasmUrl), go.importObject);
		} catch {
			// Fallback to ArrayBuffer when server does not serve application/wasm
			const response = await fetch(wasmUrl);
			if (!response.ok) {
				throw new Error(`WASM の取得に失敗しました: ${response.status} ${response.statusText}`);
			}
			const buffer = await response.arrayBuffer();
			result = await WebAssembly.instantiate(buffer, go.importObject);
		}
	} else {
		const response = await fetch(wasmUrl);
		if (!response.ok) {
			throw new Error(`WASM の取得に失敗しました: ${response.status} ${response.statusText}`);
		}
		const buffer = await response.arrayBuffer();
		result = await WebAssembly.instantiate(buffer, go.importObject);
	}

	const readyPromise = new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			reject(new Error('WASM の初期化がタイムアウトしました'));
		}, timeoutMs);

		const finish = () => {
			clearTimeout(timer);
			if (globalThis.WebDataEditor) {
				resolve(globalThis.WebDataEditor);
			}
		};

		if (typeof globalThis.addEventListener === 'function') {
			globalThis.addEventListener('WebDataEditorReady', finish, { once: true });
		}

		const poll = () => {
			if (globalThis.WebDataEditor) {
				finish();
			} else {
				setTimeout(poll, 10);
			}
		};
		poll();
	});

	// go.run() blocks until Go's main() exits, so do not await it here.
	go.run(result.instance);

	return readyPromise;
}

/**
 * テキストデータをパースして二次元配列を返す。
 * @param {object} api
 * @param {string} content
 * @param {'CSV'|'TSV'|'JSON'} format
 * @param {'LF'|'CRLF'|'CR'} lineEnding
 * @returns {string[][]}
 */
export function parseData(api, content, format, lineEnding) {
	const raw = api.parseData(content, format, lineEnding);
	const res = unwrapResponse(raw);
	return res.data ?? [];
}

/**
 * 二次元配列を指定フォーマットのテキストにシリアライズする。
 * @param {object} api
 * @param {string[][]} rows
 * @param {'CSV'|'TSV'|'JSON'|'Markdown'} format
 * @param {'LF'|'CRLF'|'CR'} lineEnding
 * @returns {string}
 */
export function serializeData(api, rows, format, lineEnding) {
	const raw = api.serializeData(JSON.stringify(rows), format, lineEnding);
	const res = unwrapResponse(raw);
	return res.content ?? '';
}

/**
 * テーブル操作（行列の挿入・削除・採番・コピー）を適用した新しい二次元配列を返す。
 * @param {object} api
 * @param {string[][]} rows
 * @param {string} action
 * @param {{ index: number, position?: 'before'|'after' }} params
 * @returns {string[][]}
 */
export function applyTableOperation(api, rows, action, params) {
	const raw = api.applyTableOperation(JSON.stringify(rows), action, JSON.stringify(params));
	const res = unwrapResponse(raw);
	return res.data ?? [];
}
