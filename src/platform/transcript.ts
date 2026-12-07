const MAX_SECONDS = 7 * 24 * 60 * 60;
const TIMESTAMP = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/;

function parseTimestamp(label: string): number | undefined {
  const match = TIMESTAMP.exec(label);
  if (!match) return undefined;
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (seconds > 59 || (minutes > 59 && match[1] !== undefined)) return undefined;
  const total = hours * 3600 + minutes * 60 + seconds;
  return Number.isSafeInteger(total) && total <= MAX_SECONDS ? total : undefined;
}

export function transcriptTime(text: string): number | undefined {
  for (const paragraph of text.split(/\n\s*\n/)) {
    const start = paragraph.trimStart();
    const label =
      /^(?:\*\*(\d+(?::\d{1,2})?:\d{2})\*\*|\[(\d+(?::\d{1,2})?:\d{2})\]\([^\n)]*\)|(\d+(?::\d{1,2})?:\d{2}))(?:\s|$|[·—-])/.exec(
        start,
      );
    if (!label) continue;
    const timestamp = parseTimestamp(label[1] ?? label[2] ?? label[3]);
    if (timestamp !== undefined) return timestamp;
  }
  return undefined;
}

/** A parser-proven paragraph's plain projection; prefixLength counts original UTF-16 units. */
export function transcriptPresentation(text: string): {
  text: string;
  seconds?: number;
  prefixLength: number;
} {
  const prefix = /^\s*(\d+(?::\d{1,2})?:\d{2})(?:\s*[·—-]\s*|\s+|$)/.exec(text);
  const seconds = prefix ? parseTimestamp(prefix[1]) : undefined;
  const prefixLength = seconds === undefined ? 0 : prefix![0].length;
  // Slice only the recognized prefix; never interpret, unescape or trim caption prose.
  return { text: text.slice(prefixLength), seconds, prefixLength };
}

export function formatTime(seconds: number): string {
  const value = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const remainder = value % 60;
  if (hours)
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}
