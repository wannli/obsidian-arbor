import type { App } from 'obsidian';

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Narrow, read-only compatibility adapter; Obsidian has no public Sync-idle API.
 * Unknown enabled-provider shapes fail closed. This is not a distributed lock.
 */
export function assertSyncSettled(app: App): void {
  const manager = record((app as unknown as { internalPlugins?: unknown }).internalPlugins);
  const plugins = record(manager?.plugins);
  if (!plugins) throw new Error('Feed import deferred: cannot verify Obsidian Sync readiness.');
  const plugin = record(plugins.sync);
  if (!('sync' in plugins) || plugin?.enabled === false) return; // Local-only vault.
  const state = record(plugin?.instance);
  const server = record(state?.server);
  const socket = record(server?.socket);
  const expected = {
    initialized: true,
    dataLoaded: true,
    ready: true,
    initial: false,
    dirty: false,
    pause: false,
    syncing: false,
    error: false,
    scanSpecialFiles: false,
  };
  if (
    plugin?.enabled !== true ||
    !state ||
    Object.entries(expected).some(([key, value]) => state[key] !== value) ||
    socket?.readyState !== 1 ||
    !Array.isArray(server?.dataQueue) ||
    server.dataQueue.length !== 0
  )
    throw new Error(
      'Feed import deferred: Obsidian Sync must be connected, healthy and settled. Finish or resolve Sync, then refresh again.',
    );
}
