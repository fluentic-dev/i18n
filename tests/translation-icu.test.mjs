import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { defineTranslator, filterTranslator, translateAuto, validateConfig } from '../packages/cli/dist/index.mjs';
import { createDeepLTranslator, createGoogleTranslator } from '../packages/cli/dist/translators.mjs';
import {
  createContextualIcuToXmlConverter,
  createIcuToXmlConverter,
  createRawIcuConverter,
  createXmlToXmlConverter,
  escapeIcu,
  escapeXml,
  IcuType,
  mapIcu,
  mapXml,
  parseIcu,
  parseXml,
  prepareXmlDocument,
  prepareXmlMessage,
  stringifyIcu,
  stringifyXml,
} from '../packages/cli/dist/utils.mjs';

async function fixture(t, messages, target = 'de') {
  const root = await mkdtemp(path.join(tmpdir(), 'fluentic-icu-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'translations');
  await mkdir(dir);
  await writeFile(path.join(dir, 'meta.jsonl'), messages.map((s) => JSON.stringify([s, { notes: [] }])).join('\n'));
  return {
    run: (translator, config = {}, concurrency) =>
      translateAuto(
        { root, output: root, languages: { source: 'en', targets: [target] }, translator, ...config },
        undefined,
        concurrency,
      ),
    async rows() {
      const data = await readFile(path.join(dir, target, 'auto.jsonl'), 'utf8').catch((e) => {
        if (e.code !== 'ENOENT') throw e;
        return '';
      });
      return data.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
    },
  };
}

const nights = '{booked} of {available} available nights';
const lists = '{count, plural, one {# attention list} other {# attention lists}}';
const selected = '{count, plural, =4 {# of 4 selected. Remove one to add another.} other {# of 4 selected.}}';

test('DeepL only sees XML and text for arguments, plural categories, exact selectors and pounds', async (t) => {
  const f = await fixture(t, [nights, lists, selected]);
  t.mock.method(globalThis, 'fetch', async (_, request) => {
    const { text, tag_handling, tag_handling_version, non_splitting_tags, splitting_tags } = JSON.parse(request.body);
    assert.equal(tag_handling, 'xml');
    assert.equal(tag_handling_version, 'v2');
    assert.deepEqual(non_splitting_tags, ['icu', 'tag']);
    assert.deepEqual(splitting_tags, ['option']);
    assert.match(text[1], /<icu id="0"><option id="1"><icu id="2">1<\/icu> attention list<\/option>/);
    assert.doesNotMatch(text.join(''), /#|booked|count|plural|=4|other \{/);
    assert.equal(text[0], '<m><icu id="0">{arg0}</icu> of <icu id="1">{1}</icu> available nights</m>');
    return Response.json({
      translations: text.map((value) => ({
        text: value.replaceAll(' of ', ' von ').replace('available nights', 'verfügbaren Übernachtungen')
          .replace('attention lists', 'Aufmerksamkeitslisten').replace('attention list', 'Aufmerksamkeitsliste')
          .replaceAll('selected.', 'ausgewählt.').replace(
            'Remove one to add another.',
            'Entfernen Sie eines, um ein weiteres hinzuzufügen.',
          ),
      })),
    });
  });
  await f.run(createDeepLTranslator({ apiKey: 'test' }));
  assert.deepEqual(await f.rows(), [
    [nights, '{booked} von {available} verfügbaren Übernachtungen'],
    [
      selected,
      '{count, plural, =4 {# von 4 ausgewählt. Entfernen Sie eines, um ein weiteres hinzuzufügen.} one {# von 4 ausgewählt.} other {# von 4 ausgewählt.}}',
    ],
    [lists, '{count, plural, one {# Aufmerksamkeitsliste} other {# Aufmerksamkeitslisten}}'],
  ]);
});

test('XML providers can move arguments without confusing user tags and ICU slots', async (t) => {
  const source =
    '<icu>{a} & {b}</icu> <opt>{x, select, 1 {Hi} 0 {Bye} other {{n, selectordinal, offset:1 =4 {#} other {<rich># times</rich>}}}}</opt> {d, date, short} {cost, number, ::currency/USD}';
  const f = await fixture(t, [source]);
  await f.run(defineTranslator({
    xml: true,
    translate: ({ items }) =>
      items.map(({ id, source }) => {
        assert.doesNotMatch(source, /[{}#]|ordinal|currency|offset|date/);
        assert.match(source, /<tag id="0"><icu id="1"\/> &amp; <icu id="2"\/>/);
        return {
          id,
          translation: source.replace('<icu id="1"/> &amp; <icu id="2"/>', '<icu id="2"/> und <icu id="1"/>').replace(
            'times',
            'Mal',
          ),
        };
      }),
  }));
  assert.deepEqual(await f.rows(), [[source, source.replace('{a} & {b}', '{b} und {a}').replace('times', 'Mal')]]);
});

test('Google receives only literal chunks with unsupported plural categories omitted', async (t) => {
  const source = '<b>Hello {name}</b> {n, plural, =0 {None} one {# night} other {# nights}}';
  const f = await fixture(t, [source], 'id');
  t.mock.method(globalThis, 'fetch', async (_, request) => {
    const { q, format } = JSON.parse(request.body);
    assert.equal(format, 'text');
    assert.deepEqual(q, ['Hello', 'None', 'nights']);
    return Response.json({
      data: { translations: ['Halo', 'Tidak ada', 'malam'].map((translatedText) => ({ translatedText })) },
    });
  });
  await f.run(createGoogleTranslator({ apiKey: 'test' }));
  assert.deepEqual(await f.rows(), [[source, '<b>Halo {name}</b> {n, plural, =0 {Tidak ada} other {# malam}}']]);
});

test('plain chunks across batches keep whitespace, skip empty responses and preserve syntax-only messages', async (t) => {
  const f = await fixture(t, [nights, lists, '{price, number, percent}']);
  await f.run(defineTranslator({
    batch: false,
    concurrency: 3,
    translate: ({ items: [{ id, source, originalSource }] }) => {
      assert.ok([nights, lists].includes(originalSource));
      return [{ id, translation: source === 'attention lists' ? '' : source.toUpperCase() }];
    },
  }));
  assert.deepEqual(await f.rows(), [[nights, '{booked} OF {available} AVAILABLE NIGHTS'], [
    '{price, number, percent}',
    '{price, number, percent}',
  ]]);
});

test('damaged XML never reaches auto.jsonl, even if only one branch loses its pound', async (t) => {
  for (
    const corrupt of [
      (s) => s.replace('<icu id="2"/>', ''),
      (s) => s.replace('<icu id="2"/>', '<icu id="2"/><icu id="2"/>'),
      (s) => s.replace('id="2"', 'id="4"'),
      (s) => s.replace('<icu', '<rich'),
      (s) => s.replace('</m>', ''),
      () => '{Anzahl, Plural, eine {# Aufmerksamkeitsliste} weitere {# Aufmerksamkeitslisten}}',
    ]
  ) {
    const f = await fixture(t, ['Good', lists]);
    await assert.rejects(
      f.run(defineTranslator({
        xml: true,
        translate: ({ items }) =>
          items.map(({ id, source }) => ({
            id,
            translation: source.includes('Good') ? source.replace('Good', 'Gut') : corrupt(source),
          })),
      })),
      /Invalid automatic translation/,
    );
    assert.deepEqual(await f.rows(), [['Good', 'Gut']]);
  }
});

test('quoted ICU literals and compact selectors round-trip through both paths', async (t) => {
  const source = "{n,plural,offset:1 =0{Empty}one{# '#' item}other{<b>#</b> items & '{'x'}'}}";
  for (const xml of [false, true]) {
    const f = await fixture(t, [source]);
    await f.run(defineTranslator({
      xml,
      translate: ({ items }) => items.map(({ id, source }) => ({ id, translation: source.replace('items', 'Dinge') })),
    }));
    assert.deepEqual(await f.rows(), [[source, source.replace('items', 'Dinge')]]);
  }
});

test('a locale-specific omission that breaks the lint contract fails before checkpointing', async (t) => {
  const f = await fixture(t, ['{n, plural, one {{name} has one} other {# items}}'], 'id');
  await assert.rejects(
    f.run(({ items }) => items.map(({ id, source }) => ({ id, translation: source }))),
    /ICU structure differs/,
  );
  assert.deepEqual(await f.rows(), []);
});

test('XML templates and converter factories retain all nested content in one item', async (t) => {
  const source = 'Hello <tag>{n, plural, one {# night} other {# nights}}</tag>';
  for (
    const icu of [
      createIcuToXmlConverter({ tag: 'x-<id>', attr: 'ref=<id>' }),
      createIcuToXmlConverter({ tag: 'x-<id>', attr: 'ref="<id>"' }),
    ]
  ) {
    const f = await fixture(t, [source]);
    await f.run(filterTranslator(
      defineTranslator({
        xml: { tag: createXmlToXmlConverter({ tag: 't-<id>' }), icu },
        translate: ({ items }) => {
          assert.equal(items.length, 1);
          assert.equal(
            items[0].source,
            '<m>Hello <t-0><x-1 ref="1"><x-2 ref="2"><x-3 ref="3"/> night</x-2><x-4 ref="4"><x-5 ref="5"/> nights</x-4></x-1></t-0></m>',
          );
          return [{ id: items[0].id, translation: items[0].source.replace('Hello', 'Hallo') }];
        },
      }),
      { allow: ['de'] },
    ));
    assert.deepEqual(await f.rows(), [[source, source.replace('Hello', 'Hallo')]]);
  }
});

test('custom ICU converters receive typed nested data and escaping utilities', async (t) => {
  const source = '{n, selectordinal, offset:1 =2 {#} other {{price, number, ::currency/USD}}}';
  const f = await fixture(t, [source]);
  const seen = [];
  await f.run(defineTranslator({
    xml: {
      icu: ({ node: data, children, render }) => {
        seen.push(data.type);
        if (data.type === 'number') assert.equal(data.style, '::currency/USD');
        if (data.type === 'selectordinal') {
          assert.equal(data.offset, 1);
          assert.equal(data.name, 'n');
          return `<ordinal key="${escapeXml('a&b')}">${children}</ordinal>`;
        }
        return render();
      },
    },
    translate: ({ items }) => items.map(({ id, source }) => ({ id, translation: source })),
  }));
  assert.deepEqual(seen, ['pound', 'option', 'number', 'option', 'selectordinal']);
  assert.deepEqual(await f.rows(), [[source, source]]);
});

test('raw ICU can retain the original tags or protect just the tags', async (t) => {
  const source = '{count, plural, one {# <b>night</b>} other {# nights}}';
  for (const enabled of [true, false]) {
    const f = await fixture(t, [source]);
    await f.run(defineTranslator({
      xml: { enabled, icu: createRawIcuConverter() },
      translate: ({ items: [{ id, source: value }] }) => {
        assert.equal(
          value,
          enabled ? '<m>{count, plural, one {# <tag id="3">night</tag>} other {# nights}}</m>' : source,
        );
        return [{ id, translation: value.replace('nights', 'Nächte') }];
      },
    }));
    assert.deepEqual(await f.rows(), [[source, source.replace('nights', 'Nächte')]]);
  }
});

test('raw translation validation catches a missing pound in just one branch', async (t) => {
  for (const enabled of [true, false]) {
    const f = await fixture(t, [lists]);
    await assert.rejects(
      f.run(defineTranslator({
        xml: { enabled, icu: createRawIcuConverter() },
        translate: ({ items }) => items.map(({ id, source }) => ({ id, translation: source.replace('#', '4') })),
      })),
      /ICU structure differs/,
    );
    assert.deepEqual(await f.rows(), []);
  }
});

test('invalid converter settings, ambiguous identities and lost children fail before provider calls', async (t) => {
  const translate = () => assert.fail('provider called');
  assert.throws(() => defineTranslator({ tag: true, translate }), /tag was removed/);
  for (
    const xml of [
      null,
      { enabled: 'yes' },
      { icu: 'raw' },
      { enabled: false, icu: true },
      { tag: { tag: 'bad name' } },
      { icu: { attr: 'id=1' } },
    ]
  ) {
    assert.throws(() => defineTranslator({ xml, translate }), /xml/i);
  }
  for (
    const [source, icu, pattern] of [
      [nights, () => '<x/>', /unique placeholder/],
      [lists, ({ node: data }) => `<x id="${data.id}"/>`, /preserve children/],
      [nights, () => '<x><y/>', /XML|mismatch/i],
    ]
  ) {
    const f = await fixture(t, [source]);
    await assert.rejects(f.run(defineTranslator({ xml: { icu }, translate })), pattern);
    assert.deepEqual(await f.rows(), []);
  }
});

test('DeepL keeps articles, rich tags and punctuation around examples, with full plural predicates', async (t) => {
  const expense = '{count, plural, one {# expense was} other {# expenses were}} not changed: {message}';
  const date = 'Created {date} by <author>{name}</author>';
  const offset = '{n, plural, offset:1 =4 {# people} other {# others}}';
  const f = await fixture(t, [expense, date, offset]);
  t.mock.method(globalThis, 'fetch', async (_, request) => {
    const { text } = JSON.parse(request.body);
    assert.equal(
      text[0],
      '<m><icu id="0"><option id="1"><icu id="2">1</icu> expense was not changed</option><option id="3"><icu id="4">2</icu> expenses were not changed</option></icu>: <icu id="5">{5}</icu></m>',
    );
    assert.equal(text[1], '<m>Created <icu id="0">{date0}</icu> by <tag id="1"><icu id="2">{name2}</icu></tag></m>');
    assert.match(text[2], />3<\/icu> people/);
    return Response.json({
      translations: text.map((value) => ({
        text: value.replace('Created ', 'Erstellt ').replace('{date0}', 'am {date0}').replace(' by ', ' von ').replace(
          '>1</icu>',
          '>Eine</icu>',
        ),
      })),
    });
  });
  await f.run(createDeepLTranslator({ apiKey: 'test' }));
  assert.deepEqual(await f.rows(), [
    [expense, '{count, plural, one {# expense was not changed} other {# expenses were not changed}}: {message}'],
    [offset, '{n, plural, offset:1 =4 {# people} one {# others} other {# others}}'],
    [date, 'Erstellt am {date} von <author>{name}</author>'],
  ]);
});

test('DeepL batches original messages by opt-in context and keeps names out of XML', async (t) => {
  const f = await fixture(t, ['{reason} A', 'B', '{reason} C', 'D', '{reason} E'], 'hr');
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_, request) => {
    const body = JSON.parse(request.body);
    calls.push(body);
    return Response.json({ translations: body.text.map((text) => ({ text })) });
  });
  await f.run(defineTranslator({
    ...createDeepLTranslator({ apiKey: 'test' }),
    batch: 2,
    context: ({ source }) => source.startsWith('{reason}') ? 'A chart warning.' : undefined,
  }));
  assert.deepEqual(calls.map(({ context, text }) => [context, text.length]), [
    ['A chart warning.', 2],
    ['A chart warning.', 1],
    [undefined, 2],
  ]);
  for (const call of calls) {
    for (const text of call.text) {
      assert.equal(text.includes('{arg0}'), Boolean(call.context));
      assert.doesNotMatch(text, /reason/);
    }
  }
  assert.equal((await f.rows()).length, 5);
});

test('translator context is shared by literal chunks and rejects invalid options', async (t) => {
  const f = await fixture(t, [nights]);
  const translate = ({ context, items }) => {
    assert.equal(context, 'Night counts.');
    return items.map(({ id, source }) => ({ id, translation: source }));
  };
  assert.throws(() => defineTranslator({ translate, context: true }), /context must/);
  await assert.rejects(f.run(defineTranslator({ translate, context: () => 1 })), /context must return/);
  await f.run(defineTranslator({ translate, context: 'Night counts.', batch: false }));
  assert.deepEqual(await f.rows(), [[nights, nights]]);
});

test('DeepL preserves the leading argument in a Croatian sentence', async (t) => {
  const source = '{reason} A table can show all the selected metrics.';
  const f = await fixture(t, [source], 'hr');
  t.mock.method(globalThis, 'fetch', async (_, request) => {
    const { text } = JSON.parse(request.body);
    assert.deepEqual(text, ['<m><icu id="0">{arg0}</icu> A table can show all the selected metrics.</m>']);
    return Response.json({
      translations: [{ text: '<m><icu id="0">{arg0}</icu> Tablica može prikazati sve odabrane metrike.</m>' }],
    });
  });
  await f.run(createDeepLTranslator({ apiKey: 'test' }));
  assert.deepEqual(await f.rows(), [[source, '{reason} Tablica može prikazati sve odabrane metrike.']]);
});

test('DeepL can move the opening brace of an Indonesian example outside its tag', async (t) => {
  const source = 'All of {period}: {amount}';
  const f = await fixture(t, [source], 'id');
  let text = '<m>Seluruh {<icu id="0">arg9}</icu>: <icu id="1">{1}</icu></m>';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ translations: [{ text }] }));
  await assert.rejects(f.run(createDeepLTranslator({ apiKey: 'test' })), /protected placeholder/);
  text = '<m>Seluruh {<icu id="0">arg0}</icu>: <icu id="1">{1}</icu></m>';
  const disabled = { apiKey: 'test', fixPlaceholders: false };
  for (const options of [disabled, () => disabled]) {
    await assert.rejects(f.run(createDeepLTranslator(options)), /protected placeholder/);
  }
  await f.run(createDeepLTranslator({ apiKey: 'test' }));
  assert.deepEqual(await f.rows(), [[source, 'Seluruh {period}: {amount}']]);
});

test('XML placeholder fixes require opt-in and preserve translated spacing', () => {
  const icu = createContextualIcuToXmlConverter();
  const strict = prepareXmlMessage('Hi {name}!', { icu });
  const fixed = prepareXmlMessage('Hi {name}!', { icu, fixPlaceholders: true });
  for (
    const fragment of [
      '{<icu id="0">name0}</icu>',
      '<icu id="0">{name0</icu>}',
      '{<icu id="0">name0</icu>}',
      '{ <icu id="0"> name0 </icu> }',
      '<icu id="0">{ name0 }</icu>',
      '<icu id="0">{name0 }</icu>',
      '<icu id="0">{ name0}</icu>',
    ]
  ) {
    const xml = '<m>Hallo  ' + fragment + ' !</m>';
    assert.throws(() => strict.restore(xml), /protected placeholder/);
    assert.equal(fixed.restore(xml), 'Hallo  {name} !');
  }
  assert.equal(fixed.restore('<m>Hallo<icu id="0"> an { name0 } </icu>!</m>'), 'Hallo an {name} !');
  for (
    const fragment of [
      '<icu id="0">name0</icu>',
      '{<icu id="0">name 0</icu>}',
      '{<icu id="0">name1</icu>}',
      '<icu id="0">{ name0 }{ name0 }</icu>',
      '{<icu id="1">name0</icu>}',
      '{<icu id="0"/>}',
      '{<icu id="0">name0</icu>',
    ]
  ) assert.throws(() => fixed.restore('<m>Hallo ' + fragment + '!</m>'), /protected placeholder/);
});

test('XML fixes leave literal braces and custom decoders alone', () => {
  const icu = createContextualIcuToXmlConverter();
  const xml = '<m>Hallo {<icu id="0">name0}</icu></m>';
  const literal = prepareXmlMessage("Hi '{'{name}", { icu, fixPlaceholders: true });
  assert.throws(() => literal.restore(xml), /protected placeholder/);
  const custom = prepareXmlMessage('Hi {name}', {
    icu: { ...icu, decode: ({ text }) => text },
    fixPlaceholders: true,
  });
  assert.throws(() => custom.restore(xml), /protected placeholder/);
  assert.throws(() => defineTranslator({ xml: { fixPlaceholders: 1 }, translate: () => [] }), /fixPlaceholders/);
  assert.throws(() => createDeepLTranslator({ fixPlaceholders: 'false' }), /fixPlaceholders/);
});

test('custom translators opt into fixes through xml', async (t) => {
  const f = await fixture(t, ['Hi {name}']);
  const icu = createContextualIcuToXmlConverter();
  const translate = ({ items }) =>
    items.map(({ id }) => ({ id, translation: '<m>Hallo <icu id="0">{ name0 }</icu></m>' }));
  await assert.rejects(f.run(defineTranslator({ xml: { icu }, translate })), /protected placeholder/);
  await f.run(defineTranslator({ xml: { icu, fixPlaceholders: true }, translate }));
  assert.deepEqual(await f.rows(), [['Hi {name}', 'Hallo {name}']]);
});

test('DeepL rejects replaced, duplicated or missing examples', async (t) => {
  const f = await fixture(t, [nights]);
  let replacement;
  t.mock.method(globalThis, 'fetch', async (_, request) =>
    Response.json({
      translations: JSON.parse(request.body).text.map((value) => ({ text: value.replace('{1}', replacement) })),
    }));
  for (replacement of ['{8}', '{1}{1}', '']) {
    await assert.rejects(f.run(createDeepLTranslator({ apiKey: 'test' })), /protected placeholder/);
    assert.deepEqual(await f.rows(), []);
  }
});

test('DeepL keeps translated prepositions outside tags that only format an argument', async (t) => {
  const source = 'Best month: {month}, <strong>{amount}</strong> net income';
  const f = await fixture(t, [source], 'es');
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      translations: [{
        text: '<m>Mejor mes: <icu id="0">{arg0}</icu>, <tag id="1"><icu id="2">{2} de</icu></tag> ingresos netos</m>',
      }],
    }));
  await f.run(createDeepLTranslator({ apiKey: 'test' }));
  assert.deepEqual(await f.rows(), [[source, 'Mejor mes: {month}, <strong>{amount}</strong> de ingresos netos']]);
});

test('standalone XML conversion hides attributes and restores the original element hierarchy', () => {
  const source = '<note lang="en"><b>Hi &amp; {friends}</b> <b>there</b></note>';
  const prepared = prepareXmlDocument(source, {
    tag: createXmlToXmlConverter({ map: ({ node }) => node.name === 'b' ? { tag: 'bold-<id>' } : undefined }),
  });
  assert.equal(prepared.text, '<m><tag id="0"><bold-1>Hi &amp; {friends}</bold-1> <bold-2>there</bold-2></tag></m>');
  assert.equal(prepared.restore(prepared.text.replace('Hi', 'Hello')), source.replace('Hi', 'Hello'));
  assert.throws(() => prepared.restore(prepared.text.replaceAll('bold-1', 'bold-2')), /placeholder/);
});

test('bidirectional callbacks normalize translated XML before core restores identities', () => {
  const seen = [];
  const prepared = prepareXmlMessage('Hello <user>{name}</user>', {
    tag: ({ text, render }) => {
      assert.equal(text, '<user>{name}</user>');
      return render({ tag: 'b' });
    },
    icu: {
      encode({ text, render }) {
        seen.push(text);
        return render({ tag: 'mark', example: 'REF' });
      },
      decode({ text, node }) {
        seen.push(node.id);
        return text.replace('RÉF', 'REF');
      },
    },
  });
  assert.equal(prepared.text, '<m>Hello <b id="0"><mark id="1">REF</mark></b></m>');
  assert.equal(
    prepared.restore(prepared.text.replace('Hello', 'Bonjour').replace('REF', 'RÉF')),
    'Bonjour <user>{name}</user>',
  );
  assert.deepEqual(seen, ['{name}', '1']);
  assert.throws(() => prepared.restore(prepared.text.replace('REF', 'bad')), /placeholder/);
});

test('contextual conversion is reusable across providers and isolated across messages', async (t) => {
  const icu = createContextualIcuToXmlConverter({
    mappings: { option: { tag: 'branch' }, pound: { tag: 'count' } },
    example: ({ node, defaultValue }) => node.type === 'argument' ? 'A&B' : defaultValue,
  });
  const source = '{n, plural, one {# cat} other {# cats}}';
  const prepared = prepareXmlMessage(source, { icu });
  assert.match(prepared.text, /<branch id="1"><count id="2">1<\/count> cat/);
  assert.equal(prepared.restore(prepared.text.replaceAll('cat', 'chat')), source.replaceAll('cat', 'chat'));
  const f = await fixture(t, ['One {name}', 'Two {city}']);
  await f.run(
    defineTranslator({
      batch: false,
      concurrency: 2,
      xml: { icu },
      translate: async ({ items: [{ id, source }] }) => {
        assert.match(source, /<icu id="0">A&amp;B<\/icu>/);
        if (source.includes('One')) await new Promise((resolve) => setTimeout(resolve, 20));
        return [{ id, translation: source.replace('One', 'Eins').replace('Two', 'Zwei') }];
      },
    }),
  );
  assert.deepEqual(await f.rows(), [['One {name}', 'Eins {name}'], ['Two {city}', 'Zwei {city}']]);
});

test('XML and ICU utilities traverse nested content and escape syntax safely', () => {
  const xml = '<x><b>A &amp; B</b></x>';
  assert.equal(stringifyXml(parseXml(xml)), xml);
  assert.equal(
    mapXml(xml, ({ node }) => {
      if (node.tagName === 'b') node.textContent = 'C & D';
    }),
    '<x><b>C &amp; D</b></x>',
  );
  assert.throws(() => parseXml('<!DOCTYPE foo><foo/>'), /Invalid XML/);
  const source = "{n, plural, offset:1 one {<b># '#' {user}</b>} other {{amount, number, ::currency/USD}}}";
  assert.equal(stringifyIcu(parseIcu(source)), source);
  assert.equal(
    mapIcu(source, ({ node }) => {
      if (node.type === IcuType.argument) node.value = 'renamed';
    }),
    source.replace('{user}', '{renamed}'),
  );
  assert.equal(parseIcu(escapeIcu("don't <b> {name}")).map((n) => n.value).join(''), "don't <b> {name}");
});

test('standalone conversion validates raw ICU, target categories and contextual options', () => {
  const raw = prepareXmlMessage(lists, { icu: createRawIcuConverter() });
  assert.equal(raw.text, '<m>' + lists + '</m>');
  assert.throws(() => raw.restore(raw.text.replace('#', '')), /ICU structure/);
  assert.equal(
    prepareXmlMessage(lists, { targetLanguageId: 'id' }).text,
    '<m><icu id="0"><icu id="1"><icu id="2"/> attention lists</icu></icu></m>',
  );
  const icu = createContextualIcuToXmlConverter({ expandPluralPhrases: false });
  const text = '{n, plural, one {# cat} other {# cats}} went out.';
  const message = prepareXmlMessage(text, { icu });
  assert.equal(message.restore(message.text), text);
});

test('example receives one argument and can keep, replace or omit temporary text', () => {
  const seen = [];
  const icu = createContextualIcuToXmlConverter({
    example({ node, defaultValue }) {
      assert.equal(arguments.length, 1);
      seen.push([node.type, defaultValue]);
      if (node.type === 'argument') return node.name === 'customer' ? 'Alex' : '';
      return undefined;
    },
  });
  const source = '{customer} {id} {n, plural, one {# night} other {# nights}}';
  const prepared = prepareXmlMessage(source, { icu });
  assert.deepEqual(seen, [['argument', '{0}'], ['argument', '{1}'], ['pound', '1'], ['pound', '2']]);
  assert.match(prepared.text, /<icu id="0">Alex<\/icu> <icu id="1"\/>/);
  assert.equal(prepared.restore(prepared.text), source);
});

test('contextual examples match target plural categories, including fractions and millions', () => {
  for (const targetLanguageId of ['hr', 'lt', 'es', 'ar', 'ru', 'fr']) {
    const rules = new Intl.PluralRules(targetLanguageId);
    const seen = [];
    const icu = createContextualIcuToXmlConverter({
      example({ node, defaultValue }) {
        if (node.type === 'pound') {
          assert.equal(rules.select(Number(defaultValue)), node.key);
          seen.push(node.key);
        }
        return defaultValue;
      },
    });
    const message = prepareXmlMessage(lists, { targetLanguageId, icu });
    assert.deepEqual(seen.sort(), rules.resolvedOptions().pluralCategories.sort());
    assert.equal(message.restore(message.text).split('#').length, seen.length + 1);
  }
});

test('target ordinal expansion preserves exact keys, offsets and nested placeholders', () => {
  const source = '{n,selectordinal,offset:1 =2{#}other{<b># {label}</b>}}';
  const prepared = prepareXmlMessage(source, { targetLanguageId: 'en', icu: createContextualIcuToXmlConverter() });
  assert.match(prepared.text, />21<\/icu>/);
  assert.equal(
    prepared.restore(prepared.text),
    '{n,selectordinal,offset:1 =2{#} one {<b># {label}</b>} two {<b># {label}</b>} few {<b># {label}</b>} other{<b># {label}</b>}}',
  );
  const raw = prepareXmlMessage(source, { targetLanguageId: 'en', icu: createRawIcuConverter() });
  assert.equal(raw.restore(raw.text), source);
});

test('literal and basic XML modes give new Croatian branches independent content', async (t) => {
  for (const xml of [false, true]) {
    const f = await fixture(t, [lists], 'hr');
    let i = 0;
    await f.run(defineTranslator({
      xml,
      translate: ({ items }) =>
        items.map(({ id, source }) => ({
          id,
          translation: source.replace(/attention lists?/g, () => ['one form', 'few form', 'other form'][i++]),
        })),
    }));
    assert.deepEqual(await f.rows(), [[
      lists,
      '{count, plural, one {# one form} few {# few form} other {# other form}}',
    ]]);
  }
});

test('localized samples preserve surrounding words and reject altered values', () => {
  for (
    const [locale, sample, localized, changed] of [
      ['lt', '1.5', '1,5', '1,6'],
      ['fr', '1000000', '1 000 000', '1 001 000'],
      ['it', '1000000', '1.000.000', '1.000.001'],
    ]
  ) {
    const message = prepareXmlMessage(lists, { targetLanguageId: locale, icu: createContextualIcuToXmlConverter() });
    assert.match(
      message.restore(message.text.replace('>' + sample + '<', '>' + localized + ' de<')),
      /many \{# de attention lists\}/,
    );
    assert.throws(() => message.restore(message.text.replace('>' + sample + '<', '>' + changed + '<')), /Invalid XML/);
  }
});

test('project settings override provider batch and concurrency, CLI limit wins', async (t) => {
  for (const limit of [undefined, 1]) {
    const f = await fixture(t, ['first', 'second', 'third']);
    let active = 0, peak = 0;
    const provider = defineTranslator({
      batch: 3,
      concurrency: 1,
      async translate({ items }) {
        assert.equal(items.length, 1);
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setImmediate(resolve));
        active--;
        return items.map(({ id, source }) => ({ id, translation: source }));
      },
    });
    await f.run(undefined, { getTranslator: () => provider, translation: { batch: false, concurrency: 2 } }, limit);
    assert.equal(peak, limit ?? 2);
  }
});

test('project plural replaces the entire provider setting and keeps false', async (t) => {
  for (const [plural, count] of [[undefined, 2], [false, 2], [true, 3], [{}, 3], [{ expand: false }, 2]]) {
    const f = await fixture(t, [lists], 'hr');
    const provider = filterTranslator(
      defineTranslator({
        plural: { expand: false },
        xml: { icu: createContextualIcuToXmlConverter() },
        translate: ({ items }) => items.map(({ id, source }) => ({ id, translation: source })),
      }),
      { allow: ['hr'] },
    );
    await f.run(provider, { translation: { plural } });
    assert.equal((await f.rows())[0][1].split('#').length - 1, count);
  }
});

test('only the contextual converter customizes automatic plural samples', () => {
  const icu = createContextualIcuToXmlConverter({
    example: ({ node, defaultValue }) => {
      if (node.type === 'pound' && node.key === 'few') {
        assert.equal(defaultValue, '3');
        return '4';
      }
      return defaultValue;
    },
  });
  const message = prepareXmlMessage(lists, { targetLanguageId: 'hr', icu });
  assert.match(message.text, />4<\/icu>/);
  assert.match(message.restore(message.text), /few \{# attention lists\}/);
  const plural = { example: () => 4 };
  assert.throws(() => prepareXmlMessage(lists, { plural }), /plural.example is not supported/);
  assert.throws(() => defineTranslator({ plural, translate: () => [] }), /plural.example is not supported/);
});

test('plural adaptation can be disabled independently of expansion', () => {
  for (const plural of [false, { enabled: false }, { expand: false }]) {
    const original = prepareXmlMessage(lists, { targetLanguageId: 'id', plural });
    assert.equal(original.restore(original.text).includes('one {'), plural.expand !== false);
  }
});

test('raw providers adapt only on explicit opt-in', async (t) => {
  for (const enabled of [false, true]) {
    const f = await fixture(t, [lists], 'hr');
    await f.run(
      defineTranslator({
        xml: { enabled, icu: createRawIcuConverter() },
        translate: ({ items }) => items.map(({ id, source }) => ({ id, translation: source })),
      }),
      { translation: { plural: true } },
    );
    assert.match((await f.rows())[0][1], /few \{# attention lists\}/);
  }
});

test('translation settings reject misplaced fields and invalid overrides', () => {
  const languages = { source: 'en', targets: ['de'] };
  for (
    const translation of [null, [], { translator: () => [] }, { xml: true }, { batch: 0 }, { concurrency: false }, {
      plural: { expand: 1 },
    }, { plural: { example: () => 4 } }]
  ) {
    assert.throws(() => validateConfig({ languages, translation }), /translation/);
  }
  assert.throws(() => validateConfig({ languages, translate: () => [] }), /use translator/);
  assert.throws(() => defineTranslator({ translator: () => [] }), /translate must be a function/);
});
