import { Platform, TFile } from 'obsidian';
import type { Plugin } from 'obsidian';
import { delay } from '../platform/async.ts';
import { notify } from '../platform/notice.ts';
import { assertSyncSettled } from '../platform/sync.ts';
import { youtubeDestination } from '../platform/youtube.ts';
import { WatchCacheCoordinator } from './cache.ts';
import type { CacheEntry } from './cache.ts';

interface CacheHostOptions {
  getFileclass: () => unknown;
  articleClass: () => string;
  refreshMetadata?: (file: TFile) => Promise<void>;
}

/** Desktop-only automatic work. The Node module is never initialized on mobile. */
export async function registerWatchVideoCache(
  plugin: Plugin,
  entries: () => Promise<readonly CacheEntry[]>,
  signal: AbortSignal,
  options?: CacheHostOptions,
): Promise<WatchCacheCoordinator | undefined> {
  if (!Platform.isDesktopApp || signal.aborted) return;
  const adapter = plugin.app.vault.adapter;
  if (!('getBasePath' in adapter) || typeof adapter.getBasePath !== 'function') return;
  const root: unknown = adapter.getBasePath();
  if (typeof root !== 'string') return;
  const { createDesktopVideoCache } = await import('./desktop-cache.mjs');
  if (signal.aborted) return;
  const writer = options
    ? (await import('./cache-status.ts')).createWatchCacheStatusWriter(
        plugin.app,
        options.getFileclass,
        options.articleClass,
        signal,
      )
    : undefined;
  if (signal.aborted) return;
  const warnings = new Set<string>();
  const warn = (message: string) => {
    if (signal.aborted || warnings.has(message)) return;
    if (warnings.size >= 16) return;
    warnings.add(message);
    console.warn('Arbor video cache:', message);
    notify(message);
  };
  const port = createDesktopVideoCache(root);
  const coordinator = new WatchCacheCoordinator({
    ...port,
    entries,
    signal,
    ready: () => {
      if (signal.aborted || navigator.onLine === false) return false;
      try {
        assertSyncSettled(plugin.app);
        return true;
      } catch {
        // Sync does not expose a public idle event. Recheck on the bounded poll below.
        return false;
      }
    },
    update: writer
      ? async (id, status, error) => {
          let confirmed = true;
          const refs = await entries();
          for (const entry of refs) {
            if (signal.aborted) return false;
            if (youtubeDestination(entry.url)?.videoId !== id) continue;
            if ((status === 'not_cached') !== (entry.state === 'done')) continue;
            const file = plugin.app.vault.getAbstractFileByPath(entry.path);
            if (!(file instanceof TFile)) continue;
            try {
              const result = await writer.write(file, id, { status, error });
              if (result.outcome === 'skipped') {
                confirmed = false;
                if (result.message) warn(result.message);
                continue;
              }
              if (result.outcome !== 'saved') continue;
              await options?.refreshMetadata?.(file);
              // Our metadata write (or a reader's progress flush) legitimately starts
              // Sync. Wait boundedly rather than cancelling our own media job or
              // weakening the coordinator's fresh readiness/publication guards.
              const deadline = Date.now() + 30_000;
              while (!signal.aborted && navigator.onLine !== false && Date.now() < deadline) {
                try {
                  assertSyncSettled(plugin.app);
                  break;
                } catch {
                  await delay(100);
                }
              }
            } catch (cause) {
              confirmed = false;
              warn(
                `Video cache status could not be saved. Inspect the note before retrying. ${cause instanceof Error ? cause.message : ''}`,
              );
            }
          }
          return confirmed;
        }
      : undefined,
    report: (error) => console.warn('Arbor video cache:', error),
  });
  plugin.addCommand({
    id: 'cache-watch-videos',
    name: 'Cache all Watch videos',
    checkCallback: (checking) => {
      if (signal.aborted) return false;
      if (!checking) {
        coordinator.request({ retryFailed: true });
        notify(
          'Watch video caching requested. Work waits for an online, settled Sync connection; see video_cache_status and video_cache_error in Properties.',
        );
      }
      return true;
    },
  });
  const request = () => coordinator.request();
  plugin.register(() => coordinator.dispose());
  plugin.registerEvent(plugin.app.metadataCache.on('changed', request));
  plugin.registerEvent(plugin.app.vault.on('create', request));
  plugin.registerEvent(plugin.app.vault.on('modify', request));
  plugin.registerEvent(plugin.app.vault.on('delete', request));
  plugin.registerEvent(plugin.app.vault.on('rename', request));
  plugin.registerDomEvent(window, 'online', request);
  plugin.registerInterval(window.setInterval(request, 30_000));
  plugin.app.workspace.onLayoutReady(request);
  return coordinator;
}
