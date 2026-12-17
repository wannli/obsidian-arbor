import { fixture, host } from '../tests/helpers/typed-note-fixture.mjs';

// Real menu -> picker -> alias query. Model indexed metadata/link resolution;
// exclude native Base evaluation and disk latency from both measurements.
for (const size of [1102, 10000]) {
  const f = fixture();
  try {
    const rows = [],
      meta = new Map();
    for (let i = 0; i < size; i++) {
      const file = f.add('People/Name ' + i + '.md', '');
      meta.set(file, { frontmatter: { kind: 'person', aliases: ['Alias ' + i] } });
      rows.push({ display: file.basename, link: '[[' + file.path.slice(0, -3) + ']]' });
    }
    const cache = f.app.metadataCache,
      { getFileCache, getFirstLinkpathDest } = cache;
    cache.getFileCache = (file) => meta.get(file) ?? getFileCache(file);
    cache.getFirstLinkpathDest = (path, from) =>
      f.files.get(path + '.md') ?? getFirstLinkpathDest(path, from);
    const api = f.token.api,
      explain = api.explain;
    let inspections = 0;
    api.explain = async (path) => {
      if (!meta.has(f.files.get(path))) return explain(path);
      inspections++;
      return { fileClasses: ['person'], fields: [] };
    };
    api.fileCandidates = async () => rows;
    await (await f.service()).classify(f.clipping, 'Book');
    f.clipping.content = f.clipping.content.replace('rich words', 'Alias ' + (size - 1));
    const ui = new host.TypedNoteUI(
      f.app,
      f.get,
      () => 'clipping',
      f.controller.signal,
      () => {},
      // The pill already has a parsed, rendered quotation in the highlight index.
      () => 'Alias ' + (size - 1),
    );
    const anchor = f.app.doc.createElement('button');
    f.app.doc.body.append(anchor);
    const runs = [];
    const saves = [];
    const original = f.clipping.content;
    for (let i = 0; i < 12; i++) {
      const start = performance.now();
      await ui.menu(f.clipping.path, anchor);
      const menu = performance.now();
      await host.Menu.opened
        .at(-1)
        .items.find((x) => x.title === 'Supports…')
        .click();
      const picker = host.Modal.opened.at(-1);
      picker.getSuggestions('');
      const opened = performance.now();
      if (
        !picker
          .getSuggestions('Alias ' + (size - 1))
          .some((c) => c.file?.basename === 'Name ' + (size - 1))
      )
        throw new Error('Missing match');
      const end = performance.now();
      runs.push([menu - start, opened - menu, end - opened, end - start]);
      picker.close();
    }
    for (let i = 0; i < 12; i++) {
      await ui.menu(f.clipping.path, anchor);
      const shortcut = host.Menu.opened
        .at(-1)
        .items.find((x) => x.title === 'Supports: Name ' + (size - 1));
      if (!shortcut) break;

      const before = performance.now();
      await shortcut.click();
      saves.push(performance.now() - before);
      if (f.props(f.clipping).supports?.[0] !== rows.at(-1).link)
        throw new Error('Wrong destination');
      f.clipping.content = original;
    }
    const cold = runs.shift();
    const median = cold.map((_, i) => runs.map((row) => row[i]).sort((a, b) => a - b)[5]);
    console.log({
      size,
      inspections,
      shortcutSaveMedianMs: saves.length
        ? +saves
            .slice(1)
            .sort((a, b) => a - b)[5]
            .toFixed(2)
        : undefined,
      ms: 'menu, picker, search, total',
      cold: cold.map((n) => +n.toFixed(2)),
      warm: median.map((n) => +n.toFixed(2)),
    });
  } finally {
    f.dispose();
  }
}
