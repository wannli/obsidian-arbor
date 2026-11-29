export const MAX_CONTENT_BYTES = 2_000_000;
export const MAX_DOM_NODES = 20_000;
export const MAX_DOM_DEPTH = 64;
export const MAX_BOOKMARK_LENGTH = 256;

export function assertContentSize(value: string, message: string): void {
  if (
    value.length > MAX_CONTENT_BYTES ||
    new TextEncoder().encode(value).length > MAX_CONTENT_BYTES
  ) {
    throw new Error(message);
  }
}

/** Template contents are separate fragments; HTML callers must include them explicitly. */
export function assertBoundedTree(
  root: Node,
  message: string,
  options: { includeTemplates?: boolean } = {},
): void {
  const stack = [{ node: root, depth: 0 }];
  let count = 0;
  while (stack.length) {
    const { node, depth } = stack.pop()!;
    if (++count > MAX_DOM_NODES || depth > MAX_DOM_DEPTH) throw new Error(message);
    for (let child = node.lastChild; child; child = child.previousSibling) {
      stack.push({ node: child, depth: depth + 1 });
    }
    if (
      options.includeTemplates &&
      node.nodeType === 1 &&
      (node as Element).localName === 'template'
    ) {
      stack.push({ node: (node as HTMLTemplateElement).content, depth: depth + 1 });
    }
  }
}
