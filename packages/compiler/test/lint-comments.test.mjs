import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectMessages, lintSource } from '../dist/index.mjs';

const imports = "import {t} from '@fluentic/i18n';\n";
const codes = (source) => lintSource(source, 'app.tsx').diagnostics.map((item) => item.code);

test('source ignores preserve messages and filter only targeted lines and codes', () => {
  const source = imports + [
    '// i18n-ignore-next-line missing-schema -- populated externally',
    "t.msg('Hello {name}');",
    "t.msg('Hi {name}'); /* i18n-ignore-line missing-schema */",
    '/* i18n-ignore-next-line missing-schema, placeholder-only */',
    "t.msg('{name}');",
    "t.msg('{id}'); // i18n-ignore-line missing-schema",
  ].join('\n');
  assert.deepEqual(codes(source), ['placeholder-only']);
  assert.deepEqual(lintSource(source, 'app.tsx').messages, collectMessages(source, 'app.tsx'));
});

test('block and JSX comments target the physical line after the comment', () => {
  assert.deepEqual(
    codes(
      imports + [
        'const view = <div>',
        '{/* i18n-ignore-next-line missing-param */}',
        "{t.jsx('Hello {name}')}",
        '</div>;',
        '/* i18n-ignore-next-line',
        ' * missing-schema -- generated */',
        "t.msg('Hello {name}');",
      ].join('\n'),
    ),
    [],
  );
  assert.deepEqual(codes(imports + "// i18n-ignore-next-line\n\nt.msg('Hi {name}');"), [
    'missing-schema',
    'unused-ignore',
  ]);
});

test('file scope requires a header and can target selected codes or all source checks', () => {
  const body = imports + "t.msg('Hi {name}'); t.text('Hello {name}');";
  assert.deepEqual(codes('// i18n-ignore-file missing-schema\n' + body), ['missing-param']);
  assert.deepEqual(codes('/* license */\n/* i18n-ignore-file -- generated */\n' + body), []);
  assert.deepEqual(codes(imports + '// i18n-ignore-file\n' + body.slice(imports.length)), [
    'missing-schema',
    'missing-param',
    'invalid-ignore',
  ]);
  assert.deepEqual(codes("'use client';\n// i18n-ignore-file\n" + imports), ['invalid-ignore']);
});

test('real comments only, with warnings for unused or malformed codes', () => {
  assert.deepEqual(codes(imports + "const text = '// i18n-ignore-next-line';\nt.msg('Hi {name}');"), [
    'missing-schema',
  ]);
  assert.deepEqual(codes(imports + "// i18n-ignore-next-line missing-schema, missing-param\nt.msg('Hi {name}');"), [
    'unused-ignore',
  ]);
  assert.deepEqual(codes(imports + "t.msg('Hi {name}'); // i18n-ignore-line missing-schema,"), [
    'missing-schema',
    'invalid-ignore',
  ]);
  assert.deepEqual(codes(imports + "t.msg('Hi {name}'); // i18n-ignore-line"), []);
});
