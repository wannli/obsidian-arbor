import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { parse, stringify } from 'yaml';

const root = fileURLToPath(new URL('../../', import.meta.url));
const bundle = await build({
  stdin: {
    contents: `export * from './src/marking/store.ts'; export * from './src/marking/typed-note-service.ts'; export * from './src/marking/typed-note-ui.ts'; export * from './src/marking/field-autosave.ts'; export * from './src/marking/fileclass.ts'; export * from './src/marking/highlights/index.ts'; export * from 'obsidian';`,
    resolveDir: root,
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  plugins: [
    {
      name: 'host',
      setup(builder) {
        builder.onResolve({ filter: /^obsidian$/ }, () => ({
          path: 'obsidian',
          namespace: 'host',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'host' }, () => ({
          resolveDir: root,
          contents: `
      export {parse as parseYaml} from 'yaml';
      export function getFrontMatterInfo(text) {const m=/^---\\r?\\n([\\s\\S]*?)\\r?\\n---(?:\\r?\\n|$)/.exec(text);return {exists:!!m,frontmatter:m?.[1]??'',contentStart:m?.[0].length??0};}
      export function parseLinktext(text) {const at=text.indexOf('#');return at<0?{path:text,subpath:''}:{path:text.slice(0,at),subpath:text.slice(at)};}
      export class MarkdownView {}
      export class Menu {
        static opened=[];
        items=[];
        addItem(fn){const item={setTitle:v=>{item.title=v;return item;},setIcon:()=>item,onClick:cb=>{item.click=cb;return item;}};fn(item);this.items.push(item);return this;}
        addSeparator(){return this;}
        onHide(fn){this.hidden=fn;}
        showAtPosition(position,doc){this.position=position;this.doc=doc;Menu.opened.push(this);return this;}
        hide(){this.didHide=true;this.hidden?.();return this;}
      }
      export class Notice { static messages=[]; constructor(text) {Notice.messages.push(text);} }
      // Native Modal.open owns selection for focus restoration; subclasses must not reuse it.
      export class Modal {
        static opened=[]; constructor(app){this.app=app;this.contentEl=app.doc.createElement('div');}
        setTitle(title){this.title=title;} open(){this.selection={win:this.app.doc.defaultView,range:null,focusEl:null,focusVisible:false};Modal.opened.push(this);this.app.doc.body.append(this.contentEl);this.onOpen?.();}
        close(){if(this.didClose)return;this.didClose=true;this.onClose?.();this.contentEl.remove();}
        onClose(){this.contentEl.empty();}
      }
      export class SuggestModal extends Modal {constructor(app){super(app);this.inputEl=app.doc.createElement('input');} setPlaceholder(value){this.placeholder=value;} }
      // Native popover owns arrow/Enter interaction; tests exercise our selection callbacks/lifecycle.
      export class AbstractInputSuggest {
        static instances=[];
        constructor(app,input){this.input=input;this.handlers=[];this.scope={register:(modifiers,key,fn)=>this.handlers.push({modifiers,key,fn})};AbstractInputSuggest.instances.push(this);}
        setValue(value){this.input.value=value;} close(){this.didClose=true;}
      }
      export class Setting {
        static rows=[];
        constructor(el){this.el=el;this.buttons=[];Setting.rows.push(this);}
        setName(name){this.name=name;return this;} setDesc(desc){this.desc=desc;return this;}
        addText(fn){const inputEl=this.el.ownerDocument.createElement('input');this.el.append(inputEl);const text={inputEl,setValue:v=>{this.draft=v;inputEl.value=v;return text;},setPlaceholder:v=>{inputEl.placeholder=v;return text;},onChange:cb=>{this.change=value=>{inputEl.value=value;cb(value);};return text;}};this.text=text;fn(text);return this;}
        addToggle(fn){const toggle={setValue:v=>{this.draft=v;return toggle;},onChange:cb=>{this.change=cb;return toggle;}};fn(toggle);return this;}
        addDropdown(fn){const dropdown={options:{},addOption:(key,label)=>{dropdown.options[key]=label;return dropdown;},setValue:v=>{this.draft=v;return dropdown;},onChange:cb=>{this.change=cb;return dropdown;}};this.dropdown=dropdown;fn(dropdown);return this;}
        addButton(fn){const buttonEl=this.el.ownerDocument.createElement('button');this.el.append(buttonEl);const button={buttonEl,setButtonText:v=>{button.title=v;buttonEl.textContent=v;return button;},setCta:()=>button,setDisabled:v=>{button.disabled=v;buttonEl.disabled=v;return button;},onClick:cb=>{button.click=cb;buttonEl.addEventListener('click',cb);return button;}};this.buttons.push(button);fn(button);return this;}
      }
    `,
        }));
      },
    },
  ],
});
export const host = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
);
export const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
};
export function fixture() {
  const dom = new JSDOM('<html><head></head><body></body></html>');
  const proto = dom.window.HTMLElement.prototype;
  proto.empty = function () {
    this.replaceChildren();
  };
  proto.setText = function (text) {
    this.textContent = text;
  };
  proto.createEl = function (tag, options = {}) {
    const el = this.ownerDocument.createElement(tag);
    el.textContent = options.text ?? '';
    for (const [k, v] of Object.entries(options.attr ?? {})) el.setAttribute(k, v);
    this.append(el);
    return el;
  };
  host.Modal.opened = [];
  host.Menu.opened = [];
  host.AbstractInputSuggest.instances = [];
  host.Setting.rows = [];
  host.Notice.messages = [];
  const files = new Map(),
    schemas = new Map(),
    writes = [],
    opened = [];
  const props = (file) => {
    const fm = host.getFrontMatterInfo(file.content);
    return fm.exists ? parse(fm.frontmatter) : {};
  };
  const add = (path, content) => {
    const file = {
      path,
      content,
      extension: 'md',
      get basename() {
        return this.path.split('/').at(-1).replace(/\.md$/, '');
      },
    };
    files.set(path, file);
    return file;
  };
  const define = (name, fields = []) => {
    schemas.set(name, { fields });
    add(`Classes/${name}.md`, `---\n${stringify({ fields })}---\n`);
  };
  const field = (name, type = 'Input', options = {}) => ({
    id: name,
    name,
    type,
    path: '',
    options,
  });
  define('clipping', [field('origin', 'Input', { required: true })]);
  define('person');
  define('Book', [
    field('written_by', 'File', { baseFile: 'People.base', viewName: 'People' }),
    field('supports', 'MultiFile'),
    field('summary'),
  ]);
  const source = add('Article.md', 'Before **rich words** after. ^passage\n');
  const clipping = add(
    'Clip.md',
    '---\nkind: clipping\norigin: "[[Article#^passage]]"\ncustom: keep\n---\n\n> **rich words**\n\nPersonal writing.\n',
  );
  const person = add(
    'People/Person.md',
    '---\nkind: person\naliases: [Alias]\norigin: original\n---\n\nUnchanged person body.\n',
  );
  const rootFolder = { path: '' },
    folder = { path: 'Notes' };
  const token = {
    settings: { classFilesPath: 'Classes', fileClassAlias: 'kind', globalFileClass: '' },
    api: { version: '1.1' },
  };
  const classes = (file) => {
    const raw = props(file).kind;
    const own = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
    const global = token.settings.globalFileClass;
    return global && !own.includes(global) ? [global, ...own] : own;
  };
  const effective = (file) => {
    const map = new Map();
    for (const name of classes(file))
      for (const field of schemas.get(name)?.fields ?? []) {
        const key = field.path + '/' + field.name;
        map.delete(key);
        map.set(key, { ...field, owner: name, isRoot: !field.path });
      }
    return [...map.values()];
  };
  const app = {
    doc: dom.window.document,
    vault: {
      getFileByPath: (path) => files.get(path) ?? null,
      getAbstractFileByPath: (path) =>
        path === '' ? rootFolder : path === 'Notes' ? folder : (files.get(path) ?? null),
      getMarkdownFiles: () => [...files.values()],
      read: async (file) => file.content,
      process: async (file, update) => {
        const content = update(file.content);
        writes.push({ kind: 'process', file });
        file.content = content;
        return content;
      },
      create: async (path, content) => {
        if (files.has(path)) throw new Error('occupied');
        writes.push({ kind: 'create', path });
        return add(path, content);
      },
    },
    metadataCache: {
      getFileCache: (file) => ({
        frontmatter: props(file),
        footnotes: [...file.content.matchAll(/^\[\^([a-zA-Z0-9-]+)\]:/gmu)].map((match) => ({
          id: match[1],
        })),
      }),
      getFirstLinkpathDest: (path, from) => {
        path = path.replace(/\.md$/, '');
        return (
          [...files.values()].find(
            (f) => f.path.replace(/\.md$/, '') === path || f.basename === path,
          ) ?? null
        );
      },
    },
    fileManager: {
      getNewFileParent: () => folder,
      generateMarkdownLink: (file, _from, subpath = '') =>
        `[[${file.path.replace(/\.md$/, '')}${subpath}]]`,
    },
    workspace: {
      iterateAllLeaves: (callback) => views.forEach((view) => callback({ view })),
      getLeaf: (newTab) => ({ openFile: async (file) => opened.push({ file, newTab }) }),
    },
  };
  const views = [];
  Object.assign(token.api, {
    listFileClasses: async () => [...schemas.keys()].map((name) => ({ name })),
    getSchema: async (name) => structuredClone(schemas.get(name) ?? null),
    explain: async (path) => {
      const file = files.get(path);
      if (!file || !classes(file).length) return null;
      return {
        fileClasses: classes(file),
        fields: effective(file)
          .filter((f) => f.isRoot)
          .map((f) => ({ name: f.name, type: f.type, value: props(file)[f.name] ?? null })),
      };
    },
    getFields: async (path) =>
      effective(files.get(path)).map(({ name, type, owner, path, isRoot }) => ({
        name,
        type,
        owner,
        path,
        isRoot,
      })),
    getValue: async (path, name) => props(files.get(path))[name] ?? null,
    allowedValues: async () => ['One', 'Two'],
    fileCandidates: async () => [{ display: 'Person', link: '[[People/Person]]' }],
    listNotes: async (name) =>
      [...files.values()]
        .filter((file) => classes(file).includes(name))
        .map((file) => ({ path: file.path })),
    setValue: async (path, name, value) => {
      const file = files.get(path),
        fm = host.getFrontMatterInfo(file.content);
      file.content = `---\n${stringify({ ...props(file), [name]: value })}---\n${file.content.slice(fm.contentStart)}`;
      writes.push({ kind: 'field', file, name, value });
      return { ok: true };
    },
  });
  const controller = new AbortController(),
    get = () => token;
  const service = () => host.typedNoteService(app, get, 'clipping', controller.signal);
  const move = (file, path) => {
    files.delete(file.path);
    file.path = path;
    files.set(path, file);
  };
  const view = (file, content) => {
    const v = new host.MarkdownView();
    Object.assign(v, {
      file,
      getViewType: () => 'markdown',
      getMode: () => 'source',
      editor: { getValue: () => content },
    });
    views.push(v);
    return v;
  };
  return {
    dom,
    files,
    schemas,
    writes,
    app,
    token,
    source,
    clipping,
    person,
    controller,
    get,
    service,
    props,
    add,
    define,
    field,
    move,
    view,
    opened,
    dispose() {
      controller.abort();
      dom.window.close();
    },
  };
}
