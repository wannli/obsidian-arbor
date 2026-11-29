// Deliberately small capabilities. Suites supply their own modal, editor, vault,
// frontmatter, and Fileclass behavior rather than inheriting permissive defaults.
export class TFile {
  constructor(path) {
    this.path = path;
    this.extension = 'md';
  }
}

export class MarkdownView {}

export class Notice {
  static messages = [];
  constructor(message) {
    Notice.messages.push(message);
  }
}

export function parseLinktext(text) {
  const at = text.indexOf('#');
  return at < 0
    ? { path: text, subpath: '' }
    : { path: text.slice(0, at), subpath: text.slice(at) };
}
