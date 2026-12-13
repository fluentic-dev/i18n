import { defaultRuntime } from '@fluentic/i18n/adapter';
import { t } from '@fluentic/i18n/compiled';
import { Matcher } from '@fluentic/i18n/matcher';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lintSource, transform } from '../dist/index.mjs';

const imports = "import {t} from '@fluentic/i18n'; import {Matcher as M} from '@fluentic/i18n/matcher';";
const source = imports +
  "const rules = M.items([[t.msg('Hello {name}')], [t.msg('Greetings {name}'), 'Hi {name}', 'Hey {name}']]); const match = M.create([...rules, [t.msg('OK')]]);";

test('matcher inputs retain compiled fallback literals and parameters', () => {
  const { code } = transform(source, { filename: 'match.ts' });
  const match = new Function('_tc', 't', 'M', code.replace(/^import .*;$/gm, '') + '\nreturn match;')(t, t, Matcher);
  defaultRuntime.ready = true;
  assert.equal(t.text(match('Hello Mary')), 'Hello Mary');
  assert.equal(t.text(match('Hi Mary')), 'Greetings Mary');
  assert.equal(t.text(match('Hey Mary')), 'Greetings Mary');
  assert.equal(t.text(match('OK')), 'OK');
  assert.equal(match('Hello'), null);
});

test('hint recognizes imported Matcher only and checks all source alternatives', () => {
  assert.deepEqual(lintSource(source, 'match.ts').diagnostics, []);
  const check = (code) => lintSource(imports + code, 'match.ts').diagnostics.map((d) => d.code);
  assert.deepEqual(check("M.create([t.msg('Hi {x}')]);"), []);
  assert.deepEqual(check("M.create([[t.msg('Hi {x}'), '{x}', '{y}']]);"), ['missing-capture', 'unused-capture']);
  assert.deepEqual(check("M.items([[t.msg('Hi {x}'), '(?=){x}']]);"), ['missing-capture']);
  assert.deepEqual(check("function f(M) { M.create([t.msg('Hi {x}')]); }"), ['missing-schema']);
  assert.deepEqual(check("M.items([[t.msg('OK')], [t.msg('Yes'), 'OK']]);"), ['duplicate-pattern']);
  assert.deepEqual(check("M.items([t.msg('Hi {x}', {x: 42})]);"), ['invalid-schema']);
});

test('compiled fallback and hint keep ICU-quoted braces literal', () => {
  const input = imports +
    'const match = M.create([[t.msg("Field \'{name}\' is {value}")], [t.msg("Hello \'{name}\'")], [t.msg("A {id}"), "Key \'{name}\' {id}"]]);';
  assert.deepEqual(lintSource(input, 'match.ts').diagnostics, []);
  const { code } = transform(input, { filename: 'match.ts' });
  const match = new Function('_tc', 't', 'M', code.replace(/^import .*;$/gm, '') + '\nreturn match;')(t, t, Matcher);
  defaultRuntime.ready = true;
  assert.equal(t.text(match('Field {name} is Ada')), 'Field {name} is Ada');
  assert.equal(match('Field John is Ada'), null);
  assert.equal(t.text(match('Hello {name}')), 'Hello {name}');
  assert.equal(match('Hello John'), null);
  assert.equal(t.text(match('Key {name} 7')), 'A 7');
});
