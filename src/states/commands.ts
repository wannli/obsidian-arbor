import { errorMessage } from '../platform/async.ts';
import { notify } from '../platform/notice.ts';
import type { App, Plugin, TFile } from 'obsidian';
import { QueueView, queueViewType } from './view.ts';
import { queueLabels, readingStates } from './states.ts';
import type { QueueNavigation } from './navigation.ts';
import type { ReadingState } from './states.ts';
import type { WatchPort } from './view.ts';
import type { ReadingQueues } from './states.ts';

export async function revealQueue(app: App, queue?: ReadingState | 'watch'): Promise<void> {
  const existing = app.workspace.getLeavesOfType(queueViewType)[0];
  const leaf =
    existing ??
    (await app.workspace.ensureSideLeaf(queueViewType, 'left', { active: true, reveal: true }));
  if (!leaf) throw new Error('Obsidian could not open the reading queue.');
  if (queue && leaf.view instanceof QueueView)
    await leaf.view.setState({ queue }, { history: false });
  await app.workspace.revealLeaf(leaf);
}

export function registerStateCommands(
  plugin: Plugin,
  queues: ReadingQueues<TFile>,
  navigation: QueueNavigation,
  watchPort?: WatchPort,
): void {
  const app = plugin.app;
  plugin.registerView(queueViewType, (leaf) => new QueueView(leaf, queues, navigation, watchPort));
  plugin.addCommand({
    id: 'open-reading-queues',
    name: 'Open reading queues',
    callback: async () => {
      try {
        await revealQueue(app);
      } catch (error) {
        notify(errorMessage(error));
      }
    },
  });
  plugin.addCommand({
    id: 'open-watch-list',
    name: 'Open Watch list',
    callback: async () => {
      try {
        await revealQueue(app, 'watch');
      } catch (error) {
        notify(errorMessage(error));
      }
    },
  });
  for (const state of readingStates)
    plugin.addCommand({
      id: `open-${state}-list`,
      name: `Open ${queueLabels[state]} reading list`,
      callback: async () => {
        try {
          await revealQueue(app, state);
        } catch (error) {
          notify(errorMessage(error));
        }
      },
    });
  for (const state of ['inbox', 'stream', 'later'] as const)
    plugin.addCommand({
      id: `start-${state}`,
      name: state === 'later' ? 'Read Later' : `Start triaging ${queueLabels[state]}`,
      callback: async () => {
        try {
          const entries = await queues.list(state);
          if (entries[0]) await navigation.open(state, entries, entries[0].path);
          else await revealQueue(app, state);
        } catch (error) {
          notify(errorMessage(error));
        }
      },
    });
  for (const [id, name, action] of [
    ['triage-later-next', 'Triage to Later & next', () => navigation.triage('later')],
    ['triage-done-next', 'Mark Done & next', () => navigation.triage('done')],
    ['next-queue-article', 'Next article in queue', () => navigation.navigate(1)],
    ['previous-queue-article', 'Previous article in queue', () => navigation.navigate(-1)],
    ...(navigation.deletePort
      ? [
          [
            'delete-article-next',
            'Delete article & next',
            () => navigation.triage('delete'),
          ] as const,
        ]
      : []),
  ] as const)
    plugin.addCommand({ id, name, callback: action });
  for (const state of readingStates)
    plugin.addCommand({
      id: `move-to-${state}`,
      name: `Move article to ${queueLabels[state]}`,
      callback: async () => {
        const file = app.workspace.getActiveFile();
        if (!file) {
          notify('Open an article first.');
          return;
        }
        try {
          const result = await queues.move(file.path, state);
          notify(
            result.outcome === 'saved'
              ? `Moved to ${queueLabels[state]}.`
              : `Move not confirmed: ${result.message}`,
          );
        } catch (error) {
          notify(errorMessage(error));
        }
      },
    });
}
