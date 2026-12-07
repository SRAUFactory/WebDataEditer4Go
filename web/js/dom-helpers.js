/**
 * 安全な DOM 生成ヘルパー
 * document.createElement と textContent のみを使用し、HTML 文字列のパースを行わない。
 */

/**
 * DOM 要素を生成する。
 * @param {string} tag
 * @param {Record<string, any>} [props]
 * @param {Array<Node|string|null|undefined|false>} [children]
 * @returns {HTMLElement}
 */
export function el(tag, props = {}, children = []) {
	const node = document.createElement(tag);

	for (const [key, value] of Object.entries(props)) {
		if (value === undefined || value === null || value === false) continue;

		if (key === 'className') {
			node.className = String(value);
		} else if (key === 'textContent') {
			node.textContent = String(value);
		} else if (key === 'value') {
			node.value = String(value);
		} else if (key === 'disabled' || key === 'selected' || key === 'checked') {
			node[key] = Boolean(value);
		} else if (key.startsWith('on') && typeof value === 'function') {
			node.addEventListener(key.slice(2).toLowerCase(), value);
		} else {
			node.setAttribute(key, value === true ? '' : String(value));
		}
	}

	for (const child of children) {
		if (child === undefined || child === null || child === false) continue;
		node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
	}

	return node;
}

/**
 * 指定要素の子要素をすべて安全に削除する。
 * @param {HTMLElement} node
 */
export function clearChildren(node) {
	node.replaceChildren();
}
