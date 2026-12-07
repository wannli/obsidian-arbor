/** Ordinary attachments: hidden cache folders do not travel through Obsidian Sync. */
export const WATCH_VIDEO_FOLDER = 'attachments/arbor-videos';
// Leave headroom below Sync Plus's 200 MB per-file ceiling.
export const MAX_LOCAL_VIDEO_BYTES = 190_000_000;

export function localVideoPath(videoId: string): string {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) throw new Error('Invalid YouTube video ID.');
  return `${WATCH_VIDEO_FOLDER}/${videoId}.mp4`;
}
