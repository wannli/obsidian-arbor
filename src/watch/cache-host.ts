import { Platform } from 'obsidian';
import type { Plugin } from 'obsidian';
import { assertSyncSettled } from '../platform/sync.ts';
import { WatchCacheCoordinator } from './cache.ts';
import type { CacheEntry } from './cache.ts';

/** Desktop-only automatic work. The Node module is never initialized on mobile. */
export async function registerWatchVideoCache(
  plugin: Plugin,
  entries: () => Promise<readonly CacheEntry[]>,
  signal: AbortSignal,
): Promise<WatchCacheCoordinator | undefined> {
  if (!Platform.isDesktopApp || signal.aborted) return;
  const adapter = plugin.app.vault.adapter;
  if (!('getBasePath' in adapter) || typeof adapter.getBasePath !== 'function') return;
  const root: unknown = adapter.getBasePath();
  if (typeof root !== 'string') return;
  const { createDesktopVideoCache } = await import('./desktop-cache.mjs');
  if (signal.aborted) return;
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
    report: (error) => console.warn('Arbor video cache:', error),
  });
  plugin.addCommand({
    id: 'cache-watch-videos',
    name: 'Cache Watch videos now',
    checkCallback: (checking) => {
      if (signal.aborted) return false;
      if (!checking) coordinator.request({ retryFailed: true });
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
