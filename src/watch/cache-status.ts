import { TFile } from 'obsidian';
import type { App } from 'obsidian';
import { SerialQueue, errorMessage } from '../platform/async.ts';
import { fileclassMembership, pinFileclass } from '../platform/fileclass.ts';
import type { FileclassApi } from '../platform/fileclass.ts';
import { assertSyncSettled } from '../platform/sync.ts';
import { frontmatterProperties } from '../platform/note/frontmatter.ts';
import { guardedNoteStore, sameFile } from '../platform/note/guarded-store.ts';
import {
  patchWatchCacheMetadata,
  readWatchCacheMetadata,
} from '../platform/note/watch-cache-metadata.ts';
import type { WatchCacheStatus } from '../platform/note/watch-cache-metadata.ts';
import { youtubeFromProperties } from '../platform/youtube.ts';

export type WatchCacheStatusWriteResult =
  { outcome: 'saved' | 'unchanged' } | { outcome: 'skipped'; message: string };

type Update = { status: WatchCacheStatus; error?: unknown };
const fields = ['video_cache_status', 'video_cache_error'] as const;
const schemaWarning =
  'Update the configured article Fileclass schema: declare video_cache_status and video_cache_error as Input fields. Media caching can continue without YAML status.';

/** Never persist provider output: it may contain signed URLs, cookies, tokens or private paths. */
function errorReason(error: unknown): string | undefined {
  if (error === undefined || error === null || error === '') return;
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (/403|sign.?in|authenticat|cookies?|\bbot\b|login|confirm.*human/iu.test(message))
    return 'The video provider requires authentication or rejected this download (bot/sign-in restrictions). Try again later; Arbor does not import cookies.';
  if (
    /ENOENT|(?:yt-dlp|ffmpeg|ffprobe)(?: executable| binary)?(?: is)? (?:not found|not installed)|(?:yt-dlp|ffmpeg|ffprobe): (?:command )?not found|missing.*(?:yt-dlp|ffmpeg|ffprobe)/iu.test(
      message,
    )
  )
    return 'A required tool is unavailable. Install or update yt-dlp, ffmpeg and ffprobe on desktop.';
  if (
    /video (?:is )?(?:not found|unavailable|not available|private)|private video|video.*(?:removed|deleted)|geo.?block|age.?restrict|members.only/iu.test(
      message,
    )
  )
    return 'The provider reports that this video is unavailable or restricted (private, removed, regional, age or membership restrictions).';
  if (/exceeds|oversize|file.?size|file budget|190\s*(?:MB|megabytes)/iu.test(message))
    return 'The completed video exceeds the 190 MB cache budget; it was not published.';
  if (/offline|network|connection|timed? ?out|timeout/iu.test(message))
    return 'The video download could not finish. Check connectivity and try again later.';
  if (/codec|transcod|encod|format|ffmpeg|ffprobe/iu.test(message))
    return 'The video could not be verified or converted to a compatible MP4. Check the desktop tools.';
  if (/cancel|abort/iu.test(message)) return 'The cache request was cancelled before completion.';
  return 'Video caching failed. Inspect the desktop developer console for details before retrying.';
}

/** Optional operational persistence, never authorization for media download or deletion.
 * Each call inspects the latest saved source. No conflict or uncertain write is retried.
 */
export function createWatchCacheStatusWriter(
  app: App,
  getPlugin: () => unknown,
  articleClass: () => string,
  signal: AbortSignal,
) {
  const queue = new SerialQueue();
  const ready = () => {
    if (signal.aborted) throw new Error('Arbor stopped before the cache status update.');
    if (globalThis.navigator?.onLine === false)
      throw new Error('Cache status deferred while offline.');
    assertSyncSettled(app);
  };
  return Object.freeze({
    write(
      file: TFile,
      videoId: string,
      desired: Update,
      current: () => boolean = () => true,
    ): Promise<WatchCacheStatusWriteResult> {
      // Capture identity at request time, not when a delayed queued update begins.
      const path = file.path;
      const update = { status: desired.status, error: errorReason(desired.error) };
      return queue.run(async () => {
        let dispatched = false;
        try {
          ready();
          if (!/^[A-Za-z0-9_-]{11}$/u.test(videoId)) throw new Error('Invalid cache video ID.');
          const candidate = getPlugin() as { api?: Partial<FileclassApi> } | null;
          const hasSchema = typeof candidate?.api?.getSchema === 'function';
          const session = pinFileclass(
            getPlugin,
            hasSchema ? ['explain', 'getSchema'] : ['explain'],
            signal,
          );
          const className = articleClass().trim();
          let values: Record<string, unknown> | undefined;
          const check = () => {
            session.check();
            if (
              !current() ||
              !(file instanceof TFile) ||
              file.path !== path ||
              !sameFile(app, file) ||
              articleClass().trim() !== className
            )
              throw new Error('Cache status source identity, ownership or configuration changed.');
            if (values) {
              const binding = values[session.bindingProperty];
              if (
                binding !== className &&
                !(
                  Array.isArray(binding) &&
                  binding.every((value) => typeof value === 'string') &&
                  binding.includes(className)
                )
              )
                throw new Error(
                  'The source is no longer bound to the configured article Fileclass.',
                );
              const destination = youtubeFromProperties(values);
              if (destination?.kind !== 'video' || destination.videoId !== videoId)
                throw new Error('The source no longer references this cache video ID.');
              if (
                update.status === 'not_cached'
                  ? values.reading !== 'done'
                  : values.reading === 'done'
              )
                throw new Error('The current reading state does not authorize this cache status.');
            }
          };
          check();
          const explanation = await session.read(() => session.api.explain(path));
          check();
          if (fileclassMembership(explanation, className) !== 'member')
            throw new Error('Fileclass does not positively recognise this cache-status article.');
          const supportsFields = (declarations: { name: string; type: string }[] | undefined) =>
            fields.every((name) =>
              declarations?.some((field) => field.name === name && field.type === 'Input'),
            );
          if (!supportsFields(explanation?.fields)) throw new Error(schemaWarning);
          if (hasSchema) {
            const schema = await session.read(() => session.api.getSchema(className));
            check();
            if (!schema || !supportsFields(schema.fields)) throw new Error(schemaWarning);
          }
          ready();
          const store = guardedNoteStore(app, file, {
            editorPolicy: 'matching',
            check,
            beforeCommit: () => {
              ready();
              check();
              dispatched = true;
            },
          });
          const before = await store.read();
          readWatchCacheMetadata(before); // Reject unsafe YAML before deriving authorization.
          values = frontmatterProperties(before);
          check();
          const replacement = patchWatchCacheMetadata(before, update);
          ready();
          if (replacement === before) return { outcome: 'unchanged' };
          if (!(await store.replaceIfUnchanged(before, replacement))) {
            dispatched = false;
            throw new Error(
              'The source changed before the cache status write; no retry was performed.',
            );
          }
          return { outcome: 'saved' };
        } catch (error) {
          return {
            outcome: 'skipped',
            message: dispatched
              ? `Cache status save is uncertain; inspect the note before retrying. No retry was performed. ${errorMessage(error)}`
              : errorMessage(error),
          };
        }
      });
    },
  });
}
