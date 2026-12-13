import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectMessages, lintSource } from '../dist/index.mjs';

function check(body, expected, sources = []) {
  const code = `import {t} from '@fluentic/i18n';\n${body}`;
  const warnings = [];
  const messages = collectMessages(code, 'lookup.tsx', undefined, (warning) => warnings.push(warning));
  const lint = lintSource(code, 'lookup.tsx');
  assert.deepEqual(warnings.map(({ code }) => code), Array(expected).fill('dynamic-message'));
  assert.deepEqual(lint.diagnostics.map(({ code }) => code), Array(expected).fill('dynamic-message'));
  assert.deepEqual(messages.map(({ source }) => source), sources);
  assert.deepEqual(lint.messages, messages);
}

test('string object lookups warn without implicitly extracting map values', () => {
  check(
    `const a = {a: 'value'}; const alias = a;
    const message = alias[key];
    const view = <div>{t.text(a[key])}</div>;
    t.text(message); t.text(a.a); t.text(a['a']); t.text(a?.[key]);`,
    5,
  );
});

test('descriptor maps and guarded nullable aliases stay warning-free', () => {
  check(
    `import {dateBasisLabels} from './engine-format';
    const message = basis.success ? dateBasisLabels[basis.data] : undefined;
    if (message) t.text(message);
    const labels = {a: t.msg('Value')};
    const alias = labels;
    t.text(alias[key]);
    const optional = valid ? alias[key] : undefined;
    if (optional) t.text(optional);
    t.text(alias[key] ?? undefined);
    t.text(valid && alias[key]);`,
    0,
    ['Value'],
  );
});

test('known keys distinguish strings from descriptors and respect duplicate properties', () => {
  check(
    `const labels = {text: 'Raw', descriptor: t.msg('Marked'), overwritten: 'Old', overwritten: t.msg('New')};
    const key = 'descriptor';
    t.text(labels[key]); t.text(labels.overwritten); t.text(labels.missing);
    t.text(labels.text); t.text(labels[dynamicKey]);`,
    2,
    ['Marked', 'New'],
  );
});

test('string fallbacks warn while global undefined does not; shadowing is respected', () => {
  check(
    `import {labels} from './labels';
    const conditional = valid ? labels[key] : undefined;
    t.text(conditional);
    const fallback = labels[key] ?? 'Fallback'; t.text(fallback);
    const guarded = valid && 'Guarded'; t.text(guarded);
    const nullable = valid ? 'Raw' : undefined; t.text(nullable);
    {const undefined = 'Shadowed'; const value = valid ? labels[key] : undefined; t.text(value);}`,
    4,
  );
});

test('unknown maps, spreads, getters and cycles do not produce speculative warnings', () => {
  check(
    `import {labels} from './labels';
    t.text(labels[key]);
    const spread = {a: 'Old', ...labels}; t.text(spread[key]);
    const getter = {get a() {return labels[key]}}; t.text(getter.a);
    const computed = {[key]: 'Unknown', ...labels}; t.text(computed[key]);
    const a = b; const b = a; t.text(a[key]);
    const recursive = {a: recursive[key]}; t.text(recursive[key]);`,
    0,
  );
});
