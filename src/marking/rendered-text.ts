/** DOM prose offsets include hard breaks, whether the renderer emits <br> or <br>\n. */
export function renderedClippingProse(root: Node): {
  text: string;
  nodes: { node: Text; from: number; to: number }[];
} {
  const document = root.ownerDocument!;
  const walker = document.createTreeWalker(root, 5);
  let text = '';
  const nodes: { node: Text; from: number; to: number }[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
    if (element?.closest('.arbor-note-pills, .arbor-queue-footer, .arbor-queue-topbar')) continue;
    if (node.nodeType === 3) {
      const value = node as Text;
      nodes.push({ node: value, from: text.length, to: text.length + value.length });
      text += value.data;
    } else if (
      (node as Element).tagName === 'BR' &&
      !(node.nextSibling?.nodeType === 3 && node.nextSibling.textContent?.startsWith('\n'))
    ) {
      text += '\n';
    }
  }
  return { text, nodes };
}
