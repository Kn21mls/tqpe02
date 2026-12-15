import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {localizeSettings, qualityDescription} from '../settings-copy.js';

test('the settings panel translates all headings and controls without changing values', async () => {
  const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
  const nodes = [...html.matchAll(/data-setting-copy="([^"]+)"/g)].map(([,settingCopy]) => ({dataset:{settingCopy}, textContent: ''}));
  assert.ok(nodes.length >= 22);
  const root = {querySelectorAll: () => nodes};
  localizeSettings(root, 'ru');
  assert.ok(nodes.every(node => node.textContent.length));
  const russian = nodes.map(node => node.textContent);
  localizeSettings(root, 'en');
  assert.ok(nodes.every((node,i) => node.textContent && (node.dataset.settingCopy === 'potato' || node.textContent !== russian[i])));
  assert.equal(nodes.find(node=>node.dataset.settingCopy==='quality').textContent, 'Graphics preset');
});

test('graphics presets describe current behavior in both languages and handle unknown stored values', () => {
  assert.match(qualityDescription('en', 'potato'), /lowers resolution/);
  assert.match(qualityDescription('ru', 'adaptive'), /разрешение рендера/);
  assert.equal(qualityDescription('en', 'constructor'), qualityDescription('en', 'medium'));
});
