import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import Module from 'node:module';
let m;
const modals = [], notices = [];
class Modal {
  constructor(app) { this.app = app; this.contentEl = { rows: [], createEl() {}, empty() { this.rows = []; } }; modals.push(this); }
  open() { this.onOpen(); }
  close() { this.closed = true; this.onClose?.(); }
}
class Control {
  options = {}; inputEl = {};
  addOption(k, v) { this.options[k] = v; return this; }
  addOptions(v) { Object.assign(this.options, v); return this; }
  setValue(v) { this.value = v; return this; }
  onChange(f) { this.change = v => { this.value = v; return f(v); }; return this; }
  onClick(f) { this.click = f; return this; }
  setPlaceholder() { return this; } setButtonText(v) { this.label = v; return this; }
  setDisabled() { return this; } setLimits() { return this; } setDynamicTooltip() { return this; }
}
class Setting {
  constructor(root) { root.rows.push(this); this.settingEl = { show() {}, hide() {} }; }
  setName(v) { this.name = v; return this; } setDesc(v) { this.description = v; return this; } setHeading() { return this; }
  addDropdown(f) { this.dropdown = new Control(); f(this.dropdown); return this; }
  addText(f) { this.text = new Control(); f(this.text); return this; }
  addTextArea(f) { return this.addText(f); } addSlider(f) { return this.addText(f); } addToggle(f) { return this.addText(f); }
  addButton(f) { this.button = new Control(); f(this.button); return this; }
}
before(async () => {
  const out = await build({ entryPoints: ['src/settings.ts'], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['obsidian'], logLevel: 'silent' });
  const mod = new Module('agent-settings');
  mod.require = id => id === 'obsidian' ? { Setting, Modal, Notice: class { constructor(text) { notices.push(text); } }, PluginSettingTab: class { constructor() { this.containerEl = { rows: [], empty() { this.rows.length = 0; }, insertBefore() {} }; } } } : Module.createRequire(import.meta.url)(id);
  mod._compile(out.outputFiles[0].text, 'agent-settings'); m = mod.exports;
});
for (const provider of ['codex', 'deepseek', 'opencode']) test(`${provider}: Strong and Cheap persist independently without reviving retired stages`, () => {
  let saved;
  const host = { settings: { ...m.DEFAULT_SETTINGS, provider, modelMode: 'split', knownModels: ['test-writer','test-budget'], reviewModels: { codex:'a',deepseek:'b',opencode:'c' }, extractModels: { [provider]:'ignored' }, cheapModels: { codex: 'old-reader' }, graderModels: { deepseek: 'old-grader' } }, saveSettings() { saved = JSON.stringify(this.settings); } };
  const prior = structuredClone(host.settings);
  const tab = new m.RecallSettingTab({}, host); tab.display();
  const row = name => { const value = tab.containerEl.rows.find(r => r.name === name); assert.ok(value, name); return value; };
  row('Writer'); row('Human review');
  assert.ok(!tab.containerEl.rows.some(r => /^(Agents|Model mode|Grader|Model roles|Model$|(?:Extractor|Repair|Recheck|Reviewer) model)/.test(r.name)));
  assert.deepEqual(tab.containerEl.rows.filter(r=>r.dropdown && / model$/.test(r.name)).map(r=>r.name),['Strong model','Cheap model']);
  assert.equal(row('Cheap model').dropdown.value,prior.reviewModels[provider]);
  assert.equal(row('Cheap model').dropdown.options['test-budget'],'test-budget');
  row('Cheap model').dropdown.change('test-budget');
  row('Strong model').dropdown.change('test-writer'); row('Strong model effort').dropdown.change('high');
  assert.equal(host.settings[`${provider}Model`], 'test-writer');
  assert.equal(host.settings.effort, 'high');
  assert.deepEqual(host.settings.cheapModels, prior.cheapModels);
  assert.deepEqual(host.settings.graderModels, prior.graderModels);
  for (const other of ['codex','deepseek','opencode'].filter(p => p !== provider)) assert.equal(host.settings[`${other}Model`],prior[`${other}Model`]);
  host.settings = JSON.parse(saved); tab.display();
  assert.equal(row('Strong model').dropdown.value, 'test-writer');
  assert.equal(row('Strong model effort').dropdown.value, 'high');
  assert.deepEqual(host.settings.reviewModels, {...prior.reviewModels,[provider]:'test-budget'});
  assert.deepEqual(host.settings.extractModels,prior.extractModels);
  assert.equal(row('Cheap model').dropdown.value,'test-budget');
  for (const role of ['Strong','Cheap']) {
    row(`${role} model`).dropdown.change('__custom__');
    row(`${role} model ID`).text.change(`  custom/${role}  `);
  }
  host.settings = JSON.parse(saved); tab.display();
  assert.equal(row('Strong model').dropdown.value,'custom/Strong');
  assert.equal(row('Cheap model').dropdown.value,'custom/Cheap');
  assert.match(row('Cheap model').dropdown.options[''],/writer only/i);
  row('Cheap model').dropdown.change('');
  assert.equal(JSON.parse(saved).reviewModels[provider],'');
  assert.equal(JSON.parse(saved)[`${provider}Model`],'custom/Strong');
  assert.equal(host.settings.modelMode, 'split', 'retired choices are preserved, not rewritten by rendering');
});

test('system prompt editor saves, reloads, cancels and restores only its selected prompt', async () => {
  let saved;
  const host = { settings: { ...m.DEFAULT_SETTINGS, systemPrompts: { reader: 'Keep reader unchanged' } }, async saveSettings() { saved = JSON.stringify(this.settings); } };
  const tab = new m.RecallSettingTab({}, host); tab.display();
  const open = () => { tab.containerEl.rows.find(r => r.name === 'Flashcard Writer').button.click(); return modals.at(-1); };
  const control = (modal, label) => modal.contentEl.rows.find(r => r.button?.label === label)?.button;
  let modal = open(); let editor = modal.contentEl.rows.find(r => r.text).text;
  assert.match(editor.value, /Write flashcard drafts/);
  editor.change('My writing instructions');
  assert.equal(host.settings.systemPrompts.flashcardWriter, undefined, 'typing must not save');
  control(modal, 'Cancel').click(); assert.equal(host.settings.systemPrompts.flashcardWriter, undefined);
  modal = open(); editor = modal.contentEl.rows.find(r => r.text).text; editor.change('My writing instructions');
  await control(modal, 'Save').click(); assert.equal(modal.closed, true);
  host.settings = JSON.parse(saved); tab.display(); modal = open(); editor = modal.contentEl.rows.find(r => r.text).text;
  assert.equal(editor.value, 'My writing instructions');
  control(modal, 'Restore default').click(); assert.match(editor.value, /Write flashcard drafts/);
  assert.equal(host.settings.systemPrompts.flashcardWriter, 'My writing instructions', 'reset is a draft until saved');
  await control(modal, 'Save').click(); assert.equal(host.settings.systemPrompts.flashcardWriter, undefined);
  assert.equal(host.settings.systemPrompts.reader, 'Keep reader unchanged');
});

test('retired Learn controls stay absent while every system prompt remains editable', () => {
  const legacy = { learnSkillPath: '/old/skill', learnDataPath: '/old/data', learnPythonPath: '/old/python' };
  const host = { settings: { ...m.DEFAULT_SETTINGS, ...legacy }, saveSettings() { throw Error('Rendering must not save'); } };
  const tab = new m.RecallSettingTab({}, host); tab.display();
  const names = tab.containerEl.rows.map(r => r.name ?? '');
  assert.ok(!names.some(n => /LearnHarness|Open Learn|Skill folder|Python executable/.test(n)));
  assert.deepEqual(tab.containerEl.rows.filter(r => r.button?.label === 'Open prompt').map(r => r.name), ['20 Rules', 'Knowledge Extractor', 'Flashcard Writer', 'Flashcard Reviewer', 'Targeted Repair', 'Recheck']);
  for (const name of ['20 Rules', 'Knowledge Extractor', 'Flashcard Writer', 'Flashcard Reviewer', 'Targeted Repair', 'Recheck']) {
    assert.equal(tab.containerEl.rows.find(r => r.name === name)?.button?.label, 'Open prompt', name);
  }
  for (const [key, value] of Object.entries(legacy)) {
    assert.equal(host.settings[key], value);
    assert.equal(Object.hasOwn(m.DEFAULT_SETTINGS, key), false);
  }
});

test('prompt editor refuses invalid or stale changes and retains a failed-save draft', async () => {
  const host = { settings: { ...m.DEFAULT_SETTINGS }, async saveSettings() { throw Error('Synthetic disk failure'); } };
  const tab = new m.RecallSettingTab({}, host); tab.display();
  const open = () => { tab.containerEl.rows.find(r => r.name === 'Flashcard Writer').button.click(); return modals.at(-1); };
  let modal = open(), editor = modal.contentEl.rows.find(r => r.text).text;
  const save = modal => modal.contentEl.rows.find(r => r.button?.label === 'Save').button.click();
  for (const bad of ['', 'a'.repeat(30001)]) { editor.change(bad); await save(modal); assert.equal(modal.closed, undefined); assert.equal(host.settings.systemPrompts, undefined); }
  editor.change('unsaved draft'); await save(modal);
  assert.equal(host.settings.systemPrompts?.flashcardWriter, undefined); assert.equal(editor.value, 'unsaved draft');
  assert.match(notices.at(-1), /could not save/i);
  modal = open(); editor = modal.contentEl.rows.find(r => r.text).text; editor.change('older draft');
  host.settings.systemPrompts = { flashcardWriter: 'newer change' }; await save(modal);
  assert.equal(host.settings.systemPrompts.flashcardWriter, 'newer change'); assert.match(notices.at(-1), /changed/i);
});
