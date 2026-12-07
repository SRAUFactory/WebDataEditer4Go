import { initWasm, parseData, serializeData, applyTableOperation } from './wasm-client.js';
import {
	createEmptyTable,
	updateCellInRows,
	getSaveFileInfo,
	isLineEndingDisabled,
	saveContentToBrowser,
	copyTextToClipboard
} from './editor-logic.js';
import { el, clearChildren } from './dom-helpers.js';

const state = {
	wasmApi: null,
	wasmReady: false,
	wasmError: null,
	rows: [],
	fileSettings: {
		fileType: 'CSV',
		lfCode: 'LF'
	},
	selectedMenu: null, // 'new' | 'load' | 'save' | 'manual' | null
	newForm: {
		rowCount: 3,
		colCount: 3
	},
	loadForm: {
		fileType: 'CSV',
		lfCode: 'LF',
		file: null
	},
	saveForm: {
		fileType: 'CSV',
		lfCode: 'LF',
		copied: false
	}
};

let copyTimer = null;

const dom = {
	statusBanner: document.getElementById('status-banner'),
	headerMenu: document.getElementById('header-menu'),
	formContainer: document.getElementById('form-container'),
	mainContent: document.getElementById('main-content')
};

function renderStatus() {
	clearChildren(dom.statusBanner);
	if (state.wasmError) {
		dom.statusBanner.className = 'status-banner error';
		dom.statusBanner.textContent = `WASM の読み込みに失敗しました: ${state.wasmError}`;
	} else if (!state.wasmReady) {
		dom.statusBanner.className = 'status-banner loading';
		dom.statusBanner.textContent = 'WebAssembly モジュールを読み込み中...';
	} else {
		dom.statusBanner.className = 'status-banner hidden';
	}
}

function toggleMenu(menu) {
	if (menu === 'save' && state.rows.length === 0) return;
	if (state.selectedMenu === menu) {
		state.selectedMenu = null;
	} else {
		if (menu === 'save') {
			state.saveForm.fileType = state.fileSettings.fileType || 'CSV';
			state.saveForm.lfCode = state.fileSettings.lfCode || 'LF';
			state.saveForm.copied = false;
		}
		state.selectedMenu = menu;
	}
	render();
}

function handleClear() {
	if (!window.confirm('表の全データを削除します。よろしいですか？')) return;
	state.rows = [];
	state.selectedMenu = null;
	render();
}

function renderHeaderMenu() {
	clearChildren(dom.headerMenu);

	const buttons = [
		{ id: 'new', label: '新規作成', onClick: () => toggleMenu('new'), disabled: false },
		{ id: 'load', label: 'ファイル読み込み', onClick: () => toggleMenu('load'), disabled: !state.wasmReady },
		{ id: 'manual', label: 'マニュアル', onClick: () => toggleMenu('manual'), disabled: false },
		{ id: 'clear', label: 'クリア', onClick: handleClear, disabled: false },
		{
			id: 'save',
			label: '保存',
			onClick: () => toggleMenu('save'),
			disabled: !state.wasmReady || state.rows.length === 0
		}
	];

	for (const btn of buttons) {
		const isActive = state.selectedMenu === btn.id;
		dom.headerMenu.appendChild(
			el('button', {
				type: 'button',
				className: isActive ? 'menu-btn active' : 'menu-btn',
				disabled: btn.disabled,
				textContent: btn.label,
				onClick: btn.onClick
			})
		);
	}
}

function createNumberOptions(selectedValue) {
	const options = [];
	for (let i = 1; i <= 50; i++) {
		options.push(
			el('option', {
				value: String(i),
				selected: i === selectedValue,
				textContent: String(i)
			})
		);
	}
	return options;
}

function createLineEndingSelect(currentValue, disabled, onChange) {
	const items = [
		{ value: 'LF', label: 'LF' },
		{ value: 'CRLF', label: 'CR+LF' },
		{ value: 'CR', label: 'CR' }
	];
	return el(
		'select',
		{ disabled, onChange },
		items.map((item) =>
			el('option', {
				value: item.value,
				selected: item.value === currentValue,
				textContent: item.label
			})
		)
	);
}

function renderNewForm() {
	const rowSelect = el(
		'select',
		{
			onChange: (e) => {
				state.newForm.rowCount = Number(e.target.value);
			}
		},
		createNumberOptions(state.newForm.rowCount)
	);

	const colSelect = el(
		'select',
		{
			onChange: (e) => {
				state.newForm.colCount = Number(e.target.value);
			}
		},
		createNumberOptions(state.newForm.colCount)
	);

	const submitBtn = el('button', {
		type: 'button',
		className: 'action-btn',
		textContent: '新規作成',
		onClick: () => {
			try {
				state.rows = createEmptyTable(state.newForm.rowCount, state.newForm.colCount);
				state.selectedMenu = null;
				render();
			} catch (err) {
				window.alert(err.message);
			}
		}
	});

	return el('div', { className: 'form', role: 'region', 'aria-label': '新規作成フォーム' }, [
		el('label', {}, ['行数: ', rowSelect]),
		el('label', {}, ['列数: ', colSelect]),
		submitBtn
	]);
}

function renderLoadForm() {
	const formats = ['CSV', 'TSV', 'JSON'];
	const formatSelect = el(
		'select',
		{
			onChange: (e) => {
				state.loadForm.fileType = e.target.value;
				renderForm();
			}
		},
		formats.map((fmt) =>
			el('option', {
				value: fmt,
				selected: fmt === state.loadForm.fileType,
				textContent: fmt
			})
		)
	);

	const lfSelect = createLineEndingSelect(
		state.loadForm.lfCode,
		isLineEndingDisabled(state.loadForm.fileType),
		(e) => {
			state.loadForm.lfCode = e.target.value;
		}
	);

	const fileInput = el('input', {
		type: 'file',
		accept: '.csv,.tsv,.json',
		onChange: (e) => {
			state.loadForm.file = e.target.files?.[0] ?? null;
		}
	});

	const loadBtn = el('button', {
		type: 'button',
		className: 'action-btn',
		textContent: '読み込み',
		onClick: async () => {
			if (!state.loadForm.file) {
				window.alert('読み込むファイルを選択してください');
				return;
			}
			try {
				const text = await state.loadForm.file.text();
				const parsed = parseData(
					state.wasmApi,
					text,
					state.loadForm.fileType,
					state.loadForm.lfCode
				);
				state.rows = parsed;
				state.fileSettings = {
					fileType: state.loadForm.fileType,
					lfCode: state.loadForm.lfCode
				};
				state.loadForm.file = null;
				state.selectedMenu = null;
				render();
			} catch (err) {
				window.alert(`ファイルの読み込みに失敗しました: ${err.message}`);
			}
		}
	});

	return el('div', { className: 'form', role: 'region', 'aria-label': 'ファイル読み込みフォーム' }, [
		el('label', {}, ['ファイル形式: ', formatSelect]),
		el('label', {}, ['改行コード: ', lfSelect]),
		el('label', {}, ['ファイル: ', fileInput]),
		loadBtn
	]);
}

function renderSaveForm() {
	if (state.rows.length === 0) return null;

	const formats = ['CSV', 'TSV', 'JSON', 'Markdown'];
	const formatSelect = el(
		'select',
		{
			onChange: (e) => {
				state.saveForm.fileType = e.target.value;
				renderForm();
			}
		},
		formats.map((fmt) =>
			el('option', {
				value: fmt,
				selected: fmt === state.saveForm.fileType,
				textContent: fmt
			})
		)
	);

	const lfSelect = createLineEndingSelect(
		state.saveForm.lfCode,
		isLineEndingDisabled(state.saveForm.fileType),
		(e) => {
			state.saveForm.lfCode = e.target.value;
		}
	);

	const saveBtn = el('button', {
		type: 'button',
		className: 'action-btn',
		textContent: '保存 (ダウンロード)',
		onClick: async () => {
			if (state.rows.length === 0) {
				window.alert('保存するデータがありません');
				return;
			}
			try {
				const content = serializeData(
					state.wasmApi,
					state.rows,
					state.saveForm.fileType,
					state.saveForm.lfCode
				);
				const { fileName } = getSaveFileInfo(state.saveForm.fileType);
				await saveContentToBrowser(content, fileName);
				state.fileSettings = {
					fileType: state.saveForm.fileType,
					lfCode: state.saveForm.lfCode
				};
				state.selectedMenu = null;
				render();
			} catch (err) {
				if (err?.name === 'AbortError') return;
				window.alert(`ファイル保存に失敗しました: ${err.message}`);
			}
		}
	});

	const children = [
		el('label', {}, ['ファイル形式: ', formatSelect]),
		state.saveForm.fileType === 'Markdown' &&
			el('span', {
				className: 'info-text',
				textContent: '※ 1行目のデータがヘッダー（見出し）として出力されます'
			}),
		el('label', {}, ['改行コード: ', lfSelect]),
		saveBtn
	];

	if (state.saveForm.fileType === 'Markdown') {
		children.push(
			el('button', {
				type: 'button',
				className: 'action-btn copy-btn',
				textContent: state.saveForm.copied ? 'コピーしました！' : 'クリップボードにコピー',
				onClick: async () => {
					try {
						const content = serializeData(
							state.wasmApi,
							state.rows,
							state.saveForm.fileType,
							state.saveForm.lfCode
						);
						await copyTextToClipboard(content);
						state.saveForm.copied = true;
						if (copyTimer) clearTimeout(copyTimer);
						copyTimer = setTimeout(() => {
							state.saveForm.copied = false;
							if (state.selectedMenu === 'save') renderForm();
						}, 2000);
						renderForm();
					} catch (err) {
						window.alert(`クリップボードへのコピーに失敗しました: ${err.message}`);
					}
				}
			})
		);
	}

	return el('div', { className: 'form', role: 'region', 'aria-label': 'ファイル保存フォーム' }, children);
}

function renderForm() {
	clearChildren(dom.formContainer);
	let formEl = null;
	if (state.selectedMenu === 'new') {
		formEl = renderNewForm();
	} else if (state.selectedMenu === 'load') {
		formEl = renderLoadForm();
	} else if (state.selectedMenu === 'save') {
		formEl = renderSaveForm();
	}
	if (formEl) {
		dom.formContainer.appendChild(formEl);
	}
}

function runTableOp(action, params) {
	if (!state.wasmReady) {
		window.alert('WebAssembly の準備が完了していません');
		return;
	}
	try {
		state.rows = applyTableOperation(state.wasmApi, state.rows, action, params);
		renderMainContent();
	} catch (err) {
		window.alert(`テーブル操作に失敗しました: ${err.message}`);
	}
}

function opBtn(label, title, onClick) {
	return el('button', {
		type: 'button',
		className: 'op-btn',
		title,
		'aria-label': title,
		textContent: label,
		onClick
	});
}

function renderManualPlaceholder() {
	return el('section', { className: 'manual-container', 'aria-label': 'マニュアル' }, [
		el('h2', { textContent: 'マニュアル' }),
		el('p', {
			textContent:
				'マニュアル本文はフェーズ3（Markdown の HTML 事前生成）で組み込まれます。'
		}),
		el('ul', {}, [
			el('li', { textContent: '新規作成: 行数・列数（1〜50）を指定して空の表を作成します。' }),
			el('li', { textContent: 'ファイル読み込み: CSV / TSV / JSON ファイルを読み込んで編集します。' }),
			el('li', { textContent: '表操作: ＋(挿入), -(削除), N(1からの連番採番), C(複製コピー)。' }),
			el('li', { textContent: '保存: CSV / TSV / JSON / Markdown 形式で保存またはコピーします。' })
		])
	]);
}

function renderDataTable() {
	if (state.rows.length === 0) {
		return el('div', { className: 'empty-state' }, [
			el('p', { textContent: 'データがありません。「新規作成」または「ファイル読み込み」から開始してください。' })
		]);
	}

	const colCount = state.rows[0]?.length ?? 0;

	const headerCells = [];
	for (let colIdx = 0; colIdx < colCount; colIdx++) {
		const controls = [
			colIdx === 0 &&
				opBtn('＋', `列 ${colIdx + 1} の左に列を挿入`, () =>
					runTableOp('insertCol', { index: 0, position: 'before' })
				),
			opBtn('＋', `列 ${colIdx + 1} の右に列を挿入`, () =>
				runTableOp('insertCol', { index: colIdx, position: 'after' })
			),
			opBtn('-', `列 ${colIdx + 1} を削除`, () => runTableOp('deleteCol', { index: colIdx })),
			opBtn('N', `列 ${colIdx + 1} に連番を採番`, () => runTableOp('assignCol', { index: colIdx })),
			opBtn('C', `列 ${colIdx + 1} を右に複製`, () => runTableOp('copyCol', { index: colIdx }))
		];

		headerCells.push(
			el('th', {}, [
				el('span', { textContent: `列 ${colIdx + 1}` }),
				el('div', { className: 'col-controls' }, controls)
			])
		);
	}
	headerCells.push(el('th', { textContent: '行操作' }));

	const thead = el('thead', {}, [el('tr', {}, headerCells)]);

	const bodyRows = state.rows.map((row, rowIdx) => {
		const cells = row.map((cell, colIdx) =>
			el('td', {}, [
				el('input', {
					type: 'text',
					value: cell,
					'aria-label': `行 ${rowIdx + 1} 列 ${colIdx + 1}`,
					onInput: (e) => {
						state.rows = updateCellInRows(state.rows, rowIdx, colIdx, e.target.value);
					}
				})
			])
		);

		const rowControls = [
			rowIdx === 0 &&
				opBtn('＋', `行 ${rowIdx + 1} の上に新しい行を挿入`, () =>
					runTableOp('insertRow', { index: 0, position: 'before' })
				),
			opBtn('＋', `行 ${rowIdx + 1} の下に新しい行を挿入`, () =>
				runTableOp('insertRow', { index: rowIdx, position: 'after' })
			),
			opBtn('-', `行 ${rowIdx + 1} を削除`, () => runTableOp('deleteRow', { index: rowIdx })),
			opBtn('N', `行 ${rowIdx + 1} に連番を採番`, () => runTableOp('assignRow', { index: rowIdx })),
			opBtn('C', `行 ${rowIdx + 1} を下に複製`, () => runTableOp('copyRow', { index: rowIdx }))
		];

		cells.push(el('td', { className: 'row-controls' }, rowControls));
		return el('tr', {}, cells);
	});

	const tbody = el('tbody', {}, bodyRows);

	return el('div', { className: 'table-wrapper' }, [
		el('table', { className: 'data-table' }, [thead, tbody])
	]);
}

function renderMainContent() {
	clearChildren(dom.mainContent);
	if (state.selectedMenu === 'manual') {
		dom.mainContent.appendChild(renderManualPlaceholder());
	} else {
		dom.mainContent.appendChild(renderDataTable());
	}
}

function render() {
	renderStatus();
	renderHeaderMenu();
	renderForm();
	renderMainContent();
}

async function bootstrap() {
	render();
	try {
		const api = await initWasm('./main.wasm');
		state.wasmApi = api;
		state.wasmReady = true;
		render();
	} catch (err) {
		state.wasmError = err.message;
		render();
	}
}

bootstrap();
