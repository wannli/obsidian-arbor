/** Shared input safety for native preview shortcuts, including mobile hardware keys. */
export function previewInputAllowed(event: KeyboardEvent, root: HTMLElement): boolean {
  const doc = root.ownerDocument;
  const target = event.target;
  const element =
    target && 'nodeType' in target
      ? (target as Node).nodeType === 1
        ? (target as Element)
        : (target as Node).parentElement
      : null;
  return (
    !event.defaultPrevented &&
    !event.isComposing &&
    !event.repeat &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !element?.closest(
      'input, textarea, select, button, [contenteditable]:not([contenteditable="false"])',
    ) &&
    !doc.querySelector('.modal-container, .menu, .suggestion-container') &&
    (!doc.getSelection() || doc.getSelection()!.isCollapsed) &&
    (!doc.activeElement ||
      !doc.activeElement.closest(
        'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
      ))
  );
}
