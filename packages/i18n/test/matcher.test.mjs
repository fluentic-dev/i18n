import { t } from '@fluentic/i18n';
import { defaultRuntime } from '@fluentic/i18n/adapter';
import { Matcher } from '@fluentic/i18n/matcher';
import assert from 'node:assert/strict';
import { test } from 'node:test';

defaultRuntime.ready = true;

test('inline modifiers, alternatives and literal punctuation', () => {
  assert.deepEqual(Matcher.extract(['Hi {name}', '(?i)hello\\s+{name}[.!?]*'], 'HELLO \t John Doe!!!'), {
    name: 'John Doe',
  });
  assert.deepEqual(Matcher.extract('(?=)Hello {name}', 'Hello {name}'), {});
  assert.equal(Matcher.extract('(?=)Hello {name}', 'Hello John'), null);
  assert.deepEqual(Matcher.extract('(?i=)Hello {name}', 'HELLO {NAME}'), {});
  assert.deepEqual(Matcher.extract('(?=)(?i)\\s+[.!?]*', '(?i)\\s+[.!?]*'), {});
  assert.deepEqual(Matcher.extract('Price: $100 (USD) [403]?', 'Price: $100 (USD) [403]?'), {});
  assert.equal(Matcher.extract('Hello.', 'Hello!'), null);
  assert.equal(Matcher.extract('{x}/{x}', 'a/b'), null);
  assert.deepEqual(Matcher.extract('{x}/{x}', 'a/a'), { x: 'a' });
  assert.equal(Matcher.extract('{x}', null), null);
});

test('reusable rules bind values and defer translation', () => {
  const rules = Matcher.items([
    [t.msg('Hello {name}')],
    [t.msg('Hello {name}'), 'Hi {name}', '(?i)welcome\\s+{name}[.!?]*'],
  ]);
  const match = Matcher.create([...rules, [t.msg('Exact'), 'Hello world']]);
  assert.equal(match(undefined), null);
  assert.equal(match('unknown'), null);
  assert.equal(t.text(match('Hello world')), 'Exact');
  assert.equal(t.text(match('Hello Ada')), 'Hello Ada');
  const descriptor = match('WELCOME  Ada!');
  assert.equal(t.text(descriptor), 'Hello Ada');
  defaultRuntime.translationGetter = ({ message }) => message === 'Hello {name}' ? 'Bonjour {name}' : null;
  try {
    assert.equal(t.text(descriptor), 'Bonjour Ada');
  } finally {
    defaultRuntime.translationGetter = null;
  }
});

test('native patterns isolate lastIndex, partial schema converts captured values', () => {
  const regex = /^ID:(?<id>\d+)$/g;
  regex.lastIndex = 3;
  const match = Matcher.create([
    [t.msg('ID {id}', { id: Number }), regex],
    [t.msg('{name}: {count, plural, one {one} other {#}}', { count: Number }), '{name}: {count}'],
  ]);
  assert.equal(t.text(match('ID:01')), 'ID 1');
  assert.equal(t.text(match('ID:02')), 'ID 2');
  assert.equal(regex.lastIndex, 3);
  assert.equal(t.text(match('Ada: 1')), 'Ada: one');
  assert.equal(match('Ada: none'), null);
});

test('explicit rules require a leading descriptor and flat alternatives', () => {
  const message = t.msg('Welcome');
  assert.equal(t.text(Matcher.create([[message]])('Welcome')), 'Welcome');
  assert.equal(t.text(Matcher.create([message])('Welcome')), 'Welcome');
  const match = Matcher.create([[message, 'Hi', /^Hey$/]]);
  assert.equal(match('Welcome'), null);
  assert.equal(t.text(match('Hi')), 'Welcome');
  assert.equal(t.text(match('Hey')), 'Welcome');
  assert.throws(() => Matcher.create([['Hi', message]]), /Expected/);
  assert.throws(() => Matcher.create([[message, ['Hi', 'Hey']]]), /individually/);
});

test('ICU apostrophes distinguish literal braces from matcher captures', () => {
  assert.deepEqual(Matcher.extract("Hello '{name}'", 'Hello {name}'), {});
  assert.equal(Matcher.extract("Hello '{name}'", 'Hello John'), null);
  assert.deepEqual(Matcher.extract("Field '{name}' is {value}", 'Field {name} is Ada'), { value: 'Ada' });
  assert.deepEqual(Matcher.extract("'{'{name}'}'", '{Ada}'), { name: 'Ada' });
  assert.deepEqual(Matcher.extract("'}'", '}'), {});
  assert.deepEqual(Matcher.extract("It''s {name}", "It's Ada"), { name: 'Ada' });
  assert.deepEqual(Matcher.extract("It's {name}", "It's Ada"), { name: 'Ada' });
  assert.deepEqual(Matcher.extract("It''s fine", "It's fine"), {});
  assert.deepEqual(Matcher.extract("(?=)'{name}'", "'{name}'"), {});
  assert.deepEqual(Matcher.extract("(?i)field\\s+'{x}' is {x}", 'FIELD   {x} is John'), { x: 'John' });
  const match = Matcher.create([[t.msg("Field '{name}' is {value}")]]);
  assert.equal(t.text(match('Field {name} is Ada')), 'Field {name} is Ada');
  assert.equal(match('Field John is Ada'), null);
});
