import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultRuntime } from '../../i18n/dist/adapter.js';
import { t } from '../../i18n/dist/compiled.js';
import { collectMessages, lintSource, transform } from '../dist/index.mjs';

defaultRuntime.ready = true;
defaultRuntime.jsxHandler = (_options, render) => render();

function evaluate(source) {
  const result = transform(`import {t} from '@fluentic/i18n';\n${source}`, { filename: 'conditional.tsx' });
  return new Function('_tc', 't', result.code.replace(/^import .*;$/gm, '') + '\nreturn result;')(t, t);
}

for (const method of ['text', 'jsx', 'msg']) {
  test(`${method}: direct nested branches compile and preserve condition evaluation`, () => {
    const source = `import {t} from '@fluentic/i18n';
      const HELLO = 'Hello';
      const scoped = t.context('greeting').note('Greeting');
      const render = (flag, other) => scoped.${method}(flag ? HELLO : other ? 'Good' + 'bye' : \`Welcome\`);`;
    const records = collectMessages(source, 'conditional.tsx');
    assert.deepEqual(records.map(({ source }) => source), ['Hello', 'Goodbye', 'Welcome']);
    assert.ok(records.every(({ context, notes }) => context === 'greeting' && notes[0] === 'Greeting'));
    assert.deepEqual(lintSource(source, 'conditional.tsx').diagnostics, []);
    assert.deepEqual(lintSource(source, 'conditional.tsx').messages, records);
    const compiled = transform(source, { filename: 'conditional.tsx' });
    assert.match(compiled.code, /const HELLO = 'Hello'/);
    assert.match(compiled.code, /flag \? \[/);
    assert.match(compiled.code, /other \? \[/);
    for (const flag of [true, false]) {
      const result = evaluate(`let calls = 0;
        const choose = () => { calls++; return ${flag}; };
        const value = t.${method}(choose() ? 'Hello' : false ? 'Unused' : 'Goodbye');
        const result = [${method === 'msg' ? 't.text(value)' : 'value'}, calls];`);
      assert.equal(result[1], 1);
      assert.equal([result[0]].flat(Infinity).join(''), flag ? 'Hello' : 'Goodbye');
    }
  });
}

test('unknown branches and descriptor references stay untouched; declarations are not inlined', () => {
  const source = `import {t} from '@fluentic/i18n';
    const label = flag ? 'A' : 'B';
    const descriptor = t.msg('Descriptor');
    t.text(label);
    t.text(flag ? descriptor : 'Fallback');
    t.text(flag ? external : 'Other');`;
  assert.deepEqual(collectMessages(source, 'case.ts').map(({ source }) => source), ['Descriptor', 'Fallback', 'Other']);
  const { code } = transform(source, { filename: 'case.ts' });
  assert.match(code, /const label = flag \? 'A' : 'B'/);
  assert.match(code, /_tc.text\(label\)/);
  assert.match(code, /flag \? descriptor : \[/);
  assert.match(code, /flag \? external : \[/);
  assert.equal(
    evaluate(`const descriptor = t.msg('Descriptor');
    const result = t.text(true ? descriptor : 'Fallback');`),
    'Descriptor',
  );
  assert.equal(evaluate(`const result = t.text(false ? unavailable : 'Fallback');`), 'Fallback');
  assert.throws(() =>
    evaluate(`const external = String('dynamic');
    const result = t.text(true ? external : 'Fallback');`), /requires compiled messages/);
});

test('string aliases, templates and TypeScript wrappers resolve only at the call site', () => {
  const source = `import {t} from '@fluentic/i18n';
    const first = 'Hello'; const alias = first; const suffix = 'world';
    t.text((flag ? (alias as string) : \`Hello \${suffix}\`) satisfies string);`;
  assert.deepEqual(collectMessages(source, 'case.ts').map(({ source }) => source), ['Hello', 'Hello world']);
  const { code } = transform(source, { filename: 'case.ts' });
  assert.match(code, /const alias = first/);
  assert.match(code, /flag \? \[/);
  assert.doesNotMatch(code, /flag \? \(alias/);
});

test('rich JSX conditional messages render both branches with shared parameters', () => {
  for (const flag of [true, false]) {
    const result = evaluate(`const result = t.jsx(${flag}
      ? 'Friday and Saturday have <strong>{percent}% of the check-ins</strong> and the highest ADR. ADR here is for the stay night.'
      : 'Friday and Saturday have <strong>{percent}% of the check-ins</strong>. ADR here is for the stay night.',
      {percent: 30, strong: t.tag(parts => parts.join('').toUpperCase())});`);
    assert.equal(
      [result].flat(Infinity).join(''),
      'Friday and Saturday have 30% OF THE CHECK-INS' +
        (flag ? ' and the highest ADR.' : '.') + ' ADR here is for the stay night.',
    );
  }
});

test('lint checks every branch and considers parameters used in either branch', () => {
  const source = `import {t} from '@fluentic/i18n';
    t.text(flag ? 'Hello {name}' : 'Goodbye {other}', {name: 'Ada', other: 'Bob', unused: 1});`;
  const lint = lintSource(source, 'case.ts');
  assert.deepEqual(lint.diagnostics.map(({ code }) => code), ['unused-param']);
  assert.match(lint.diagnostics[0].message, /unused/);
  const missing = lintSource(source.replace(", other: 'Bob', unused: 1", ''), 'case.ts');
  assert.deepEqual(missing.diagnostics.map(({ code }) => code), ['missing-param']);
  const invalid = lintSource(`import {t} from '@fluentic/i18n'; t.text(flag ? 'Hello' : '{broken');`, 'case.ts');
  assert.equal(invalid.diagnostics[0].code, 'invalid-icu');
});

test('nested explicit markers compile independently and repeated messages deduplicate', () => {
  assert.equal(evaluate(`const result = t.text(true ? t.msg('Hello') : 'Goodbye');`), 'Hello');
  const warnings = [];
  const source = `import {t} from '@fluentic/i18n'; t.text(flag ? 'Hello' : other ? 'Hello' : external);`;
  assert.equal(collectMessages(source, 'case.ts', undefined, (warning) => warnings.push(warning)).length, 1);
  assert.deepEqual(warnings.map(({ code }) => code), ['dynamic-message']);
});
