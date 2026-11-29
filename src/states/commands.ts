import { errorMessage } from '../platform/async.ts';
import { notify } from '../platform/notice.ts';
import type { Plugin, TFile } from 'obsidian';
import { QueueView, queueViewType } from './view.ts';
import { queueLabels, readingStates } from './states.ts';
import type { ReadingQueues } from './states.ts';

export function registerStateCommands(plugin: Plugin, queues: ReadingQueues<TFile>): void {
  const app = plugin.app;
  plugin.registerView(queueViewType, (leaf) => new QueueView(leaf, queues));
  plugin.addCommand({
    id: 'open-reading-queues',
    name: 'Open reading queues',
    callback: async () => {
      const leaf = app.workspace.getLeavesOfType(queueViewType)[0] ?? app.workspace.getLeaf(true);
      if (leaf.view.getViewType() !== queueViewType)
        await leaf.setViewState({ type: queueViewType, active: true });
      await app.workspace.revealLeaf(leaf);
    },
  });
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
