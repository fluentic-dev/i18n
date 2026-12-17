import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createHandoffConverter, createJsonConverter } from '../packages/cli/dist/converters.mjs';
import {
  defineConverter,
  defineTranslator,
  exportTranslations,
  extract,
  filterTranslator,
  importTranslations,
  translateAuto,
  validateConfig,
} from '../packages/cli/dist/index.mjs';
import { createDeepLTranslator } from '../packages/cli/dist/translators.mjs';
import { collectMessageUsages, transform } from '../packages/compiler/dist/index.mjs';

const header = "import {t} from '@fluentic/i18n';\n";
const form = header + `
const internal = 'never-send-this';
export function AccountForm() {
  function renderActions() {
    // i18n: Short action
    const saveLabel = t.note('Persist changes').text('Save');
    return <Form><Button title={t.note('Short').text('Save')}>{t.text('Cancel')}</Button></Form>;
  }
  return t.context('sports').text('Save');
}
`;
const profile = header + `export const ProfileSettings = () => <Button>{t.note('Short').text('Save')}</Button>;`;

async function setup(t, lint = false) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'fluentic-source-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const config = {
    root,
    output: root,
    languages: { source: 'en', targets: ['de'] },
    files: { includes: ['src/**/*.tsx'], excludes: ['**/ignored.tsx'] },
    ...(lint && { lint: {} }),
  };
  await mkdir(path.join(root, 'src'));
  const put = (file, code) => writeFile(path.join(root, 'src', file + '.tsx'), code);
  await put('account', form);
  await put('profile', profile);
  await put('ignored', profile.replace('ProfileSettings', 'Excluded'));
  await extract(config);
  async function run(sourceContext, extra = {}) {
    const batches = [];
    const translator = defineTranslator({
      sourceContext,
      ...extra,
      translate: (request) => {
        batches.push(request);
        return [];
      },
    });
    await translateAuto({ ...config, translator });
    return batches;
  }
  return { config, put, run, read: (file) => readFile(path.join(root, file), 'utf8') };
}

test('compiler keeps named closures, binding keys, conditional locations and safe comments', () => {
  const code = header + `class BillingPanel {
  render() {
    const display = () => {
      // unrelated
      const labels = { price: t.text(ok ? 'Total {amount}' : 'Due {amount}', {amount: secret}) };
      return <UI.Label aria-label={t.text('Pay')}/>;
    }
  }
 }`;
  const usages = collectMessageUsages(code, 'app.tsx');
  assert.equal(usages.length, 3);
  const [total, due, pay] = usages;
  assert.deepEqual(total.scopes, ['BillingPanel', 'render', 'display']);
  assert.deepEqual(total.variables, ['labels', 'price']);
  assert.deepEqual(total.arguments, ['amount']);
  assert.deepEqual(total.comments, []);
  assert.deepEqual(pay.elements, ['UI.Label']);
  assert.equal(pay.attribute, 'aria-label');
  for (const u of [total, due, pay]) {
    assert.equal(code.slice(u.location.start.offset, u.location.end.offset), "'" + u.source + "'");
    assert.ok(!JSON.stringify(u).includes('secret'));
  }
});

for (const lint of [true, false]) {
  test('one identity keeps per-use notes and deduplicated text, lint=' + lint, async (t) => {
    const { run, read } = await setup(t, lint);
    const [batch] = await run({ mode: 'detailed' });
    const save = batch.items.find((i) => i.source === 'Save' && !i.context);
    const other = batch.items.find((i) => i.context === 'sports');
    assert.deepEqual(save.notes, ['Persist changes', 'Short']);
    const { text, occurrences } = save.sourceContext;
    assert.equal(occurrences.length, 3);
    assert.deepEqual(occurrences.map((o) => o.file), ['src/account.tsx', 'src/account.tsx', 'src/profile.tsx']);
    const [a, b, c] = occurrences;
    assert.deepEqual(a.notes, ['Persist changes']);
    assert.deepEqual(b.notes, ['Short']);
    assert.deepEqual(a.scopes, ['AccountForm', 'renderActions']);
    assert.deepEqual(a.comments, ['Short action']);
    assert.deepEqual(a.variables, ['saveLabel']);
    assert.deepEqual(b.elements, ['Form', 'Button']);
    assert.equal(b.attribute, 'title');
    assert.deepEqual(b.siblings, ['Cancel']);
    assert.match(a.text, /Save Label/i);
    assert.doesNotMatch(a.text, /Profile/);
    assert.match(c.text, /Profile Settings/);
    assert.equal(text.match(/Cancel/g).length, 1);
    assert.equal(text.match(/Short(?=\n)/g).length, 1);
    assert.doesNotMatch(text, /Excluded|never-send|import|sports/);
    assert.equal(other.sourceContext.occurrences.length, 1);
    assert.deepEqual(other.sourceContext.occurrences[0].siblings, []);
    assert.equal('source' in a, false);
    assert.doesNotMatch(await read('translations/meta.jsonl'), /sourceContext|AccountForm|\.tsx/);
    assert.doesNotMatch(await read('cache.local/source-context-v2.json'), /never-send-this/);
    assert.deepEqual((await run({ mode: 'detailed' }))[0].items, batch.items);
  });
}

test('context is optional, scoped to a translator and recomputed after edits and removals', async (t) => {
  const { run, config, put, read } = await setup(t);
  assert.ok((await run(false))[0].items.every((item) => !('sourceContext' in item)));
  await assert.rejects(read('cache.local/source-context-v2.json'), { code: 'ENOENT' });
  const pick = async (options) =>
    (await run(options))[0].items.find((i) => i.source === 'Save' && !i.context).sourceContext;
  const initial = await pick(true);
  assert.match(initial.text, /Cancel/);
  assert.doesNotMatch(initial.text, /Short action/);
  await put('account', form.replace('Cancel', 'Return'));
  await rm(path.join(config.root, 'src/profile.tsx'));
  const edited = await pick({ file: false, notes: false, scope: false, variables: false, elements: false });
  assert.equal(edited.text, 'Related messages: Return');
  assert.equal(edited.occurrences.length, 2);
  assert.equal(edited.occurrences[0].file, undefined);
  const simple = await pick({ mode: 'minimal' });
  assert.doesNotMatch(simple.text, /Return|Button/);
  const bounded = await pick({ maxLength: 12 });
  assert.equal(Array.from(bounded.text).length, 12);
  assert.ok(bounded.occurrences.every((o) => Array.from(o.text).length <= 12));
});

test('source views are explicit, lazy and excluded from generated text and serialization', async (t) => {
  const { run } = await setup(t);
  for (const source of ['outline', 'snippet', 'file']) {
    const [batch] = await run({ source });
    const site = batch.items.find((i) => i.source === 'Save' && !i.context).sourceContext.occurrences[0];
    assert.ok(Object.getOwnPropertyDescriptor(site, 'source').get);
    assert.doesNotMatch(JSON.stringify(batch), /never-send-this/);
    if (source === 'file') assert.equal(site.source, form);
    if (source === 'snippet') assert.match(site.source, /const saveLabel/);
    if (source === 'outline') assert.match(site.source, /renderActions.*saveLabel.*Save/s);
  }
});

test('DeepL composes configured and generated hints without sending raw code', async (t) => {
  const { config, read } = await setup(t);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_, req) => {
    const body = JSON.parse(req.body);
    requests.push(body);
    return Response.json({ translations: body.text.map((text) => ({ text })) });
  });
  const provider = createDeepLTranslator(() => ({
    apiKey: 'test',
    sourceContext: { mode: 'detailed', source: 'file' },
  }));
  const translator = filterTranslator(
    defineTranslator({
      ...provider,
      context: (item) => {
        assert.ok(item.sourceContext);
        return 'Use informal language.';
      },
    }),
    { allow: ['de'] },
  );
  await translateAuto({ ...config, translator });
  const save = requests.find((r) => r.context.includes('Persist changes'));
  assert.match(save.context, /^Use informal language\.\nNotes:/);
  assert.match(save.context, /Profile Settings/);
  assert.deepEqual(save.text, ['<m>Save</m>']);
  assert.doesNotMatch(JSON.stringify(requests), /never-send-this|\.tsx|import \{/);
  assert.doesNotMatch(await read('translations/de/auto.jsonl'), /Profile|sourceContext/);
  const count = requests.length;
  await translateAuto({ ...config, translator });
  assert.equal(requests.length, count);
});

test('invalid context options fail before translation', () => {
  for (
    const sourceContext of [null, [], 1, 'file', { mode: 'raw' }, { maxLength: 0 }, { file: 1 }, { source: true }, {
      unexpected: true,
    }]
  ) {
    assert.throws(() => defineTranslator({ sourceContext, translate: () => [] }), /sourceContext/);
    assert.throws(() => createDeepLTranslator({ sourceContext }), /sourceContext/);
  }
});

test('providers see independent settings and all literal chunks share the original occurrence', async (t) => {
  const { config, put } = await setup(t);
  await put('about', header + "export const About = () => t.text('Hello {name} today', {name: user})");
  const multi = { ...config, languages: { source: 'en', targets: ['de', 'fr', 'it'] } };
  await extract(multi);
  const seen = [];
  const translate = ({ items, targetLanguageId }) => {
    const chunks = items.filter((i) => i.originalSource === 'Hello {name} today');
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0].sourceContext, chunks[1].sourceContext);
    seen.push([targetLanguageId, chunks[0].sourceContext]);
    return [];
  };
  const providers = [true, { mode: 'detailed', source: 'file' }, false].map((sourceContext, i) =>
    filterTranslator(
      defineTranslator({ sourceContext, translate }),
      { allow: [multi.languages.targets[i]] },
    )
  );
  await translateAuto({ ...multi, translator: providers });
  assert.deepEqual(seen.map(([id]) => id), ['de', 'fr', 'it']);
  assert.equal(seen[0][1].occurrences[0].source, undefined);
  assert.match(seen[1][1].occurrences[0].source, /name: user/);
  assert.deepEqual(seen[1][1].occurrences[0].arguments, ['name']);
  assert.equal(seen[2][1], undefined);
});

test('DeepL groups equal hints and supports metadata-only catalogs', async (t) => {
  const { config } = await setup(t);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_, req) => {
    const body = JSON.parse(req.body);
    requests.push(body);
    return Response.json({ translations: body.text.map((text) => ({ text: '' })) });
  });
  await translateAuto({
    ...config,
    translator: createDeepLTranslator({
      apiKey: 'test',
      sourceContext: { mode: 'minimal', notes: false, file: false, scope: false },
    }),
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].context, undefined);
  await rm(path.join(config.root, 'src'), { recursive: true });
  await translateAuto({ ...config, translator: createDeepLTranslator({ apiKey: 'test', sourceContext: true }) });
  assert.equal(requests.length, 3);
  assert.ok(requests.some((body) => body.context === 'Notes: Persist changes · Short'));
});

test('default DeepL configuration sends no source hints', async (t) => {
  const { config } = await setup(t);
  t.mock.method(globalThis, 'fetch', async (_, req) => {
    const body = JSON.parse(req.body);
    assert.equal(body.context, undefined);
    return Response.json({ translations: body.text.map((text) => ({ text })) });
  });
  await translateAuto({ ...config, translator: createDeepLTranslator({ apiKey: 'test' }) });
});

const exclusive = header + `
const action = t.note('First').note('Second',{exclusive:true}).note('Third');
function PrivateAction(){
  action.text('Submit');
  action.text('Save');
  t.text('Next');
}
`;

for (const lint of [false, true]) {
  test('exclusive keeps all three notes and only excludes its own occurrence, lint=' + lint, async (t) => {
    const { config, put, run } = await setup(t, lint);
    await put('account', exclusive);
    await extract(config);
    const [batch] = await run({ mode: 'detailed', source: 'file' });
    const item = (source) => batch.items.find((row) => row.source === source);
    const notes = ['First', 'Second', 'Third'];
    assert.deepEqual(item('Submit').notes, notes);
    assert.deepEqual(item('Submit').sourceContext, { text: 'Notes: First · Second · Third', occurrences: [] });
    assert.deepEqual(item('Save').notes, [...notes, 'Short']);
    assert.equal(item('Save').sourceContext.occurrences.length, 1);
    assert.deepEqual(item('Save').sourceContext.occurrences[0].notes, ['Short']);
    assert.match(item('Save').sourceContext.text, /Profile Settings/);
    assert.doesNotMatch(item('Save').sourceContext.text, /Private Action/);
    const next = item('Next').sourceContext.occurrences[0];
    assert.deepEqual(next.siblings, []);
    assert.equal(next.source, undefined);
    assert.doesNotMatch(transform(exclusive, { filename: 'account.tsx' }).code, /exclusive|First|Second|Third/);
  });
}

test('note options require exactly the literal exclusive true', () => {
  for (
    const arg of [
      '{}',
      'false',
      '{exclusive:false}',
      '{exclusive:true,other:1}',
      '{exclusive:flag}',
      'options',
      '{...options}',
      'undefined',
    ]
  ) {
    assert.throws(
      () => collectMessageUsages(header + "t.note('Hint'," + arg + ").text('Hello')", 'sample.ts'),
      /exclusive: true/,
    );
  }
});

for (const [format, ext] of Object.entries({ json: 'json', csv: 'csv', xliff: 'xlf', po: 'po' })) {
  test(format + ' supports text and structured exports, imports ignore changed hints', async (t) => {
    const { config, read } = await setup(t);
    const file = 'exports/' + format + '/de/messages.' + ext;
    const meta = await read('translations/meta.jsonl');
    const options = { ...config, export: { sourceContext: true } };
    await exportTranslations(options, format);
    const simple = await read(file);
    assert.match(simple, /Profile Settings/);
    assert.doesNotMatch(simple, /occurrences|never-send-this/);
    await exportTranslations(options, format, undefined, {
      sourceContext: { format: 'structured', source: 'outline' },
    });
    const data = await read(file);
    assert.match(data, /occurrences/);
    assert.match(data, /ProfileSettings/);
    assert.doesNotMatch(data, /never-send-this/);
    const edited = data.replaceAll('ProfileSettings', 'UntrustedHint');
    await writeFile(path.join(config.root, file), edited);
    await importTranslations(config, format);
    assert.equal(await read('translations/meta.jsonl'), meta);
    assert.doesNotMatch(await read('translations/de/auto.jsonl'), /UntrustedHint|occurrences/);
    await exportTranslations(options, format, undefined, { sourceContext: false });
    assert.doesNotMatch(await read(file), /Profile Settings|sourceContext|fluentic-source-context/);
    await importTranslations(options, format);
  });
}

test('handoff shares context across targets and ignores it on import', async (t) => {
  const { config, put, read } = await setup(t);
  await put('account', exclusive);
  const multi = {
    ...config,
    languages: { source: 'en', targets: ['de', 'fr'] },
    converter: createHandoffConverter({ sourceContext: { format: 'structured', source: 'file' } }),
  };
  await extract(multi);
  await exportTranslations(multi, 'handoff');
  const base = 'exports/handoff/';
  const context = JSON.parse(await read(base + 'context.json'));
  for (const locale of multi.languages.targets) {
    const input = JSON.parse(await read(base + 'input/' + locale + '.json'));
    const key = Object.keys(input).find((k) => input[k] === 'Submit');
    assert.deepEqual(context[key].sourceContext, { text: 'Notes: First · Second · Third', occurrences: [] });
    const save = Object.keys(input).find((k) => input[k] === 'Save');
    assert.equal(context[save].sourceContext.occurrences[0].source, profile);
    assert.doesNotMatch(JSON.stringify(context), /action\.text/);
    await writeFile(path.join(config.root, base, 'output', locale + '.json'), JSON.stringify(input));
  }
  await writeFile(path.join(config.root, base, 'context.json'), '{}');
  await importTranslations(multi, 'handoff');
  assert.match(await read('translations/fr/auto.jsonl'), /Submit/);
});

test('exports are independent of translation settings and custom converters receive structured occurrences', async (t) => {
  const { config, read } = await setup(t);
  const settings = { ...config, translator: createDeepLTranslator({ sourceContext: true }) };
  const file = 'exports/json/de/messages.json';
  await exportTranslations(settings, 'json');
  assert.doesNotMatch(await read(file), /sourceContext/);
  const custom = defineConverter({
    name: 'custom',
    sourceContext: { source: 'snippet' },
    export({ items, sourceContextFormat }) {
      assert.equal(sourceContextFormat, 'text');
      const save = items.find((item) => item.source === 'Save' && !item.context);
      assert.equal(save.sourceContext.occurrences.length, 3);
      assert.match(save.sourceContext.occurrences[0].source, /const saveLabel/);
      return { files: [] };
    },
  });
  const override = {
    ...config,
    export: { sourceContext: { format: 'structured' } },
    converter: [createJsonConverter({ sourceContext: false }), custom],
  };
  await exportTranslations(override, 'custom');
  await exportTranslations(override, 'json');
  assert.doesNotMatch(await read(file), /sourceContext/);
  await exportTranslations(override, 'json', undefined, { sourceContext: true });
  assert.equal(typeof JSON.parse(await read(file))[0].sourceContext, 'string');
  assert.throws(() => validateConfig({ ...config, export: { sourceContext: { format: 'invalid' } } }), /format/);
  assert.throws(() => createJsonConverter({ sourceContext: { mode: 'wrong' } }), /mode/);
});

test('PO retains ICU, quotes and explicit contexts and rejects unsupported or unsafe input', async (t) => {
  const { config, put, read } = await setup(t);
  await put('price', header + `t.context('cart').text('{n, plural, one {# item} other {# items}}');`);
  await extract(config);
  const file = 'exports/po/de/messages.po';
  await exportTranslations(config, 'po', undefined, { sourceContext: true });
  const po = await read(file);
  assert.match(po, /msgctxt "cart"\nmsgid "{n, plural/);
  const edited = po.replace(
    'msgctxt "sports"\nmsgid "Save"\nmsgstr ""',
    'msgctxt "sports"\nmsgid "Save"\nmsgstr ""\n"Spei"\n"chern"',
  );
  await writeFile(path.join(config.root, file), edited);
  await importTranslations(config, 'po');
  const before = await read('translations/de/auto.jsonl');
  assert.match(before, /\["sports","Save","Speichern"\]/);
  for (
    const invalid of [
      po.replace('Language: de', 'Language: es'),
      po + '\nmsgid "Save"\nmsgstr "Dup"',
      po + '\nmsgid "Open"\nmsgid_plural "Opens"',
      '#, fuzzy\n' + po,
    ]
  ) {
    await writeFile(path.join(config.root, file), invalid);
    await assert.rejects(importTranslations(config, 'po'), /PO|duplicate/);
    assert.equal(await read('translations/de/auto.jsonl'), before);
  }
});
