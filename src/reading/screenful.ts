const OVERLAP = 32;

/** Instant vertical step with overlap; clamped within the current document. */
export function nextScreenPosition(
  top: number,
  height: number,
  total: number,
  direction: -1 | 1,
): number {
  if (!Number.isFinite(top) || !Number.isFinite(height) || !Number.isFinite(total) || height <= 0)
    return 0;
  const end = Math.max(0, total - height);
  return Math.min(end, Math.max(0, top + direction * Math.max(1, height - OVERLAP)));
}
