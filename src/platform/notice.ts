import { Notice } from 'obsidian';

/** One presentation convention; features still own message content and operation outcomes. */
export function notify(message: string, duration?: number, prefix = 'Arbor'): Notice {
  return new Notice(`${prefix}: ${message}`, duration);
}
