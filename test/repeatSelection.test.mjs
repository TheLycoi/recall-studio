import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { loadQuiz, element } from './quizHarness.mjs';

let capture, InboxStore, modal, commands;
const notices = [];
before(async () => {
  globalThis.window ??= globalThis;
  const api = {
    normalizePath: p => p,
    Notice: class { constructor(message) { notices.push(message); } },
    Modal: class {
      contentEl = element();
      open() { modal = this; this.onOpen(); }
      close() { this.onClose(); modal = null; }
    },
  };
  ({ InboxStore } = await loadQuiz('src/store.ts', api));
  capture = await loadQuiz('src/capture.ts', api);
  commands = await loadQuiz('src/commands.ts', api);
});

const passage = '- **Alpha** means first.\n- **Beta** means second.';
async function fixture(t) {
  modal = null; notices.length = 0;
  const file = { path: 'Letters.md', extension: 'md', stat: { mtime: 1, size: passage.length } };
  let body = passage;
  const editor = { getSelection: () => passage, getValue: () => body,
    getCursor: side => ({ line: side === 'from' ? 0 : 1 }), posToOffset: p => p.line ? passage.length : 0 };
  const files = new Map();
  const adapter = { exists: async p => files.has(p), mkdir: async () => {}, read: async p => files.get(p),
    write: async (p, data) => files.set(p, data), remove: async p => files.delete(p),
    rename: async (a, b) => { assert.ok(files.has(a)); assert.ok(!files.has(b)); files.set(b, files.get(a)); files.delete(a); } };
  const app = { vault: { adapter, read: async () => body },
    workspace: { getActiveFile: () => file } };
  const store = new InboxStore(app, 'Inbox');
  await store.load(); t.after(() => store.close());
  const queued = [];
  const plugin = { app, store, settings: { markMode: 'none', contextChars: 20 }, fileAt: () => file,
    activeMarkdown: () => ({ file, editor, getMode: () => 'source' }), generator: { enqueue: h => queued.push(h) } };
  const { makeHighlight, makeCard } = await loadQuiz('src/model.ts');
  const prior = makeHighlight({ sourcePath: file.path, sourceTitle: 'Letters', text: passage.replace('\n', '  '),
    status: 'exported', archived: true, exportedAt: new Date().toISOString() });
  prior.cards.push(makeCard(prior.id, { kind: 'qa', front: 'Old?', back: 'Earlier.', status: 'exported', ankiNoteId: 123 }));
  store.add(prior);
  return { plugin, store, prior, queued, file, edit: () => { body += '!'; },
    send: (opts = {}) => capture.captureSelection(plugin, editor, file, opts) };
}

test('explicit repeats queue immediately, gestures stay quiet', async t => {
  const f = await fixture(t);
  const original = structuredClone(f.prior);
  f.send({gesture:true});
  assert.equal(f.queued.length, 0);
  f.send(); f.send({instruction:'Short'});
  assert.equal(modal, null);
  assert.equal(new Set(f.queued.map(h=>h.id)).size, 2);
  assert.equal(f.queued[1].instruction, 'Short');
  assert.deepEqual(f.prior, original);
  f.send({gesture:true});
  assert.equal(f.queued.length, 2);
});

for (const mode of ['reading', 'pdf']) test(`${mode} selection can also recapture archived text`, async t => {
  const f = await fixture(t);
  const pending = mode === 'pdf'
    ? capture.capturePdfSelection(f.plugin, f.file, { text: passage, page: 9 })
    : capture.captureReadingSelection(f.plugin, {file: f.file}, { getSelection: () => null }, { text: passage });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(modal, null);
  const h = await pending;
  assert.deepEqual(f.queued, [h]);
  assert.equal(h.text, passage);
  assert.equal(h.page, mode === 'pdf' ? 9 : null);
});

test('bulk capture skips the archive and takes only the new highlight', async t => {
  const f = await fixture(t);
  f.plugin.app.vault.read = async () => `==${f.prior.text}== and ==another passage==`;
  assert.equal(await capture.captureMarkdownHighlights(f.plugin, f.file), 1);
  assert.deepEqual(f.queued.map(h => h.text), ['another passage']);
  assert.equal(modal, null);
});

test('Send command reaches the reviewed Inbox and survives reload without reusing an export receipt', async t => {
  const { plugin, store, prior } = await fixture(t);
  const { Generator } = await loadQuiz('src/generator.ts');
  const { LlmClient } = await loadQuiz('src/llm.ts');
  Object.assign(plugin.settings, { provider: 'codex', codexModel: 'strong', reviewModels: {codex: 'cheap'}, concurrency: 1 });
  const calls = [], evidenceQuotes = [passage.split('\n')[0]];
  plugin.refreshStatusBar = () => {};
  plugin.llm = new LlmClient(() => plugin.settings);
  plugin.llm.codex = { async complete(req) {
    calls.push(req.label);
    return req.schema.parse({
      extract: { targets: [], omitted: [] },
      flashcards: { cards: [{kind: 'qa', front: 'What does Alpha mean?', back: 'First.', text: '', evidenceQuotes}], omitted: [] },
      review: { reviews: [{id: 0, status: 'PASS', reason: ''}] },
    }[req.label]);
  } };
  const g = plugin.generator = new Generator(plugin);
  await commands.runNamedCommand(plugin, 'Send selection to inbox');
  assert.equal(modal, null);
  await new Promise(resolve => setImmediate(resolve));
  while (g.pending.size) await Promise.all([...g.pending]);
  assert.deepEqual(calls, ['extract', 'flashcards', 'review']);
  assert.equal(store.counts().toReview, 1, store.all()[0]?.error);
  await g.stop(); store.close();
  const loaded = new InboxStore(plugin.app, 'Inbox');
  await loaded.load(); t.after(() => loaded.close());
  assert.equal(loaded.readOnly, false, notices.join(' '));
  assert.equal(loaded.counts().toReview, 1);
  assert.equal(loaded.all()[0].cards[0].ankiNoteId, undefined);
  assert.equal(loaded.get(prior.id).cards[0].ankiNoteId, 123);
  assert.equal(loaded.get(prior.id).archived, true);
});
