import { PluginSettingTab, Setting } from 'obsidian';
import type { App, Plugin } from 'obsidian';
import { SerialQueue, errorMessage } from './platform/async.ts';

interface SettingsEffects {
  beforeArticleClassChange(): void;
  articleClassChanged(): void;
  clippingClassChanged(): void;
}

/** Serialises merged settings writes without dropping settings owned by other features. */
export class ArborConfiguration {
  articleClass = 'article';
  clippingClass = 'clipping';
  linkPassageByDefault = true;
  private readonly saving = new SerialQueue();

  constructor(
    private readonly storage: Pick<Plugin, 'loadData' | 'saveData'>,
    private readonly effects: SettingsEffects,
  ) {}

  async load(): Promise<void> {
    const saved: unknown = await this.storage.loadData();
    if (!saved || typeof saved !== 'object') return;
    if ('linkPassageByDefault' in saved && typeof saved.linkPassageByDefault === 'boolean')
      this.linkPassageByDefault = saved.linkPassageByDefault;
    if (
      'clippingClass' in saved &&
      typeof saved.clippingClass === 'string' &&
      saved.clippingClass.trim()
    )
      this.clippingClass = saved.clippingClass.trim();
    if (
      'articleClass' in saved &&
      typeof saved.articleClass === 'string' &&
      saved.articleClass.trim()
    )
      this.articleClass = saved.articleClass.trim();
  }

  private saveSettings(patch: Record<string, unknown>): Promise<void> {
    return this.saving.run(async () => {
      const saved: unknown = await this.storage.loadData();
      await this.storage.saveData({
        ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}),
        ...patch,
      });
    });
  }

  async setLinkPassageByDefault(value: boolean): Promise<void> {
    this.linkPassageByDefault = value;
    await this.saveSettings({ linkPassageByDefault: value });
  }
  async setClippingClass(name: string): Promise<void> {
    if (!name.trim()) return;
    this.clippingClass = name.trim();
    this.effects.clippingClassChanged();
    await this.saveSettings({ clippingClass: this.clippingClass });
  }

  async setArticleClass(name: string): Promise<void> {
    if (!name.trim()) return;
    this.effects.beforeArticleClassChange();
    this.articleClass = name.trim();
    await this.saveSettings({ articleClass: this.articleClass });
    this.effects.articleClassChanged();
  }
}

export type SettingsHost = Plugin & {
  readonly articleClass: string;
  readonly clippingClass: string;
  readonly linkPassageByDefault: boolean;
  setLinkPassageByDefault(value: boolean): Promise<void>;
  setArticleClass(name: string): Promise<void>;
  setClippingClass(name: string): Promise<void>;
  configuration(): { folder: string; bindingProperty: string };
  addFeedDialog(): void;
  refreshFeeds(): Promise<void>;
  loadSchemas(): Promise<void>;
};

export class ArborSettings extends PluginSettingTab {
  private readonly arbor: SettingsHost;
  constructor(app: App, plugin: SettingsHost) {
    super(app, plugin);
    this.arbor = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName('Reading queues').setHeading();
    new Setting(containerEl)
      .setName('Article class')
      .setDesc('Fileclass membership used for reading queues. This does not reclassify notes.')
      .addText((text) =>
        text.setValue(this.arbor.articleClass).onChange(async (value) => {
          await this.arbor.setArticleClass(value);
        }),
      );
    new Setting(containerEl).setName('Marking').setHeading();
    new Setting(containerEl)
      .setName('Clipping class')
      .setDesc('Fileclass used by Keep clipping. This does not reclassify existing notes.')
      .addText((text) =>
        text
          .setValue(this.arbor.clippingClass)
          .onChange((value) => this.arbor.setClippingClass(value)),
      );
    new Setting(containerEl)
      .setName('Link passages by default')
      .setDesc(
        'Initial source-link choice for Link or create note. Each operation can override it; existing destinations remain unchanged.',
      )
      .addToggle((toggle) =>
        toggle
          .setValue(this.arbor.linkPassageByDefault)
          .onChange((value) => this.arbor.setLinkPassageByDefault(value)),
      );
    new Setting(containerEl).setName('Feeds').setHeading();
    new Setting(containerEl)
      .setName('Add subscription')
      .setDesc('Save a feed URL locally. No network request until Refresh feeds.')
      .addButton((button) =>
        button.setButtonText('Add feed').onClick(() => this.arbor.addFeedDialog()),
      );
    new Setting(containerEl)
      .setName('Refresh feeds')
      .setDesc('Explicitly fetch enabled RSS/Atom subscriptions and import recent entries.')
      .addButton((button) =>
        button.setButtonText('Refresh').onClick(() => {
          void this.arbor.refreshFeeds();
        }),
      );
    new Setting(containerEl).setName('Supplied schemas').setHeading();
    let description: string;
    try {
      const config = this.arbor.configuration();
      description = `Create twelve supplied schemas (article, feed, clipping and nine minimal semantic types) in ${config.folder}/. Existing paths stay untouched. Fileclass binding property: ${config.bindingProperty}.`;
    } catch (error) {
      description = errorMessage(error);
    }
    new Setting(containerEl)
      .setName('Load Fileclass schemas')
      .setDesc(description)
      .addButton((button) =>
        button
          .setButtonText('Load')
          .setTooltip('Load supplied Fileclass schemas')
          .setCta()
          .onClick(async () => {
            button.setDisabled(true);
            try {
              await this.arbor.loadSchemas();
            } finally {
              button.setDisabled(false);
            }
          }),
      );
    containerEl.createEl('p', {
      text: 'This action never changes Fileclass settings or Automatic Note Mover rules. Other installed plugins, including Fileclass Canvas automation, can react to new schema files using their existing configuration.',
    });
    const documentation = containerEl.createEl('p');
    documentation.createEl('a', {
      text: 'Supported workflows and verification limits',
      attr: { href: 'https://github.com/wannli/obsidian-arbor#readme' },
    });
  }
}
