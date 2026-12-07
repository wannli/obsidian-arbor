import { JSDOM } from 'jsdom';
export { TFile, MarkdownView, Notice } from './obsidian.mjs';

export class ItemView {
  constructor(leaf) {
    this.app = leaf.app;
    this.leaf = leaf;
    this.contentEl = leaf.contentEl;
    this.scope = null;
  }
  registerEvent() {}
  addAction(icon, label, callback) {
    if (!this.actionsEl) {
      this.actionsEl = this.contentEl.ownerDocument.createElement('div');
      this.actionsEl.className = 'view-actions';
      this.contentEl.before(this.actionsEl);
    }
    const action = this.contentEl.ownerDocument.createElement('button');
    action.textContent = label;
    action.setAttribute('aria-label', label);
    action.dataset.icon = icon;
    action.addEventListener('click', callback);
    this.actionsEl.append(action);
    return action;
  }
  async open(parent) {
    parent.append(this.contentEl);
    this._loaded = true;
    await this.onOpen();
  }
  async setState() {}
}
export class Scope {
  bindings = [];
  register(modifiers, key, callback) {
    this.bindings.push({ modifiers, key, callback });
  }
}
export class Menu {
  static latest;
  constructor() {
    this.items = [];
    Menu.latest = this;
  }
  addItem(callback) {
    const item = {
      setTitle(v) {
        this.title = v;
        return this;
      },
      setIcon(v) {
        this.icon = v;
        return this;
      },
      setChecked(v) {
        this.checked = v;
        return this;
      },
      setDisabled(v) {
        this.disabled = v;
        return this;
      },
      onClick(v) {
        this.click = v;
        return this;
      },
    };
    callback(item);
    this.items.push(item);
    return this;
  }
  showAtMouseEvent() {}
}
export function setIcon(el, icon) {
  const svg = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.dataset.icon = icon;
  svg.classList.add('svg-icon');
  el.replaceChildren(svg);
}
export function setTooltip(el, label) {
  // Native Obsidian uses aria-label as the tooltip text.
  el.setAttribute('aria-label', label);
  el.dataset.tooltip = label;
}
export function documentFixture(html = '<div id="content"></div>') {
  const window = new JSDOM(html).window;
  const proto = window.HTMLElement.prototype;
  proto.empty = function () {
    this.replaceChildren();
  };
  proto.createEl = function (tag, opts = {}) {
    const el = window.document.createElement(tag);
    if (opts.text) el.textContent = opts.text;
    if (opts.cls) el.className = opts.cls;
    if (opts.href) el.setAttribute('href', opts.href);
    for (const [key, value] of Object.entries(opts.attr ?? {})) el.setAttribute(key, value);
    this.append(el);
    return el;
  };
  proto.createDiv = function (opts) {
    return this.createEl('div', opts);
  };
  return window.document;
}
