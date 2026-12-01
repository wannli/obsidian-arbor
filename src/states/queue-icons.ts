import { setIcon, setTooltip } from 'obsidian';
import type { ReadingState } from './states.ts';

export const queueIcons: Record<ReadingState, string> = {
  inbox: 'inbox',
  stream: 'waves',
  later: 'bookmark',
  done: 'archive',
};

/** Keep native SVGs decorative; buttons always retain an explicit accessible name. */
export function queueButtonIcon(
  button: HTMLButtonElement,
  icon: string,
  label: string,
  iconOnly = false,
): void {
  const glyph = button.ownerDocument.createElement('span');
  glyph.className = 'arbor-queue-icon';
  glyph.setAttribute('aria-hidden', 'true');
  setIcon(glyph, icon);
  if (iconOnly) button.replaceChildren(glyph);
  else button.prepend(glyph);
  button.setAttribute('aria-label', label);
  if (iconOnly) setTooltip(button, label);
}
