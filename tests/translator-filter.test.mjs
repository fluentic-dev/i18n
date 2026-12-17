import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import {
  applyTranslator,
  defineTranslator,
  extract,
  filterTranslator,
  registerConfigEnv,
  translateAuto,
} from '../packages/cli/dist/index.mjs';

import { createDeepLTranslator, createGoogleTranslator } from '../packages/cli/dist/translators.mjs';

const request = (targetLanguageId, sourceLanguageId = 'en') => ({
  sourceLanguageId,
  targetLanguageId,
  items: [],
  env: () => '',
});

test('package exports providers only through the translators subpath', async () => {
  const require = createRequire(new URL('../packages/cli/package.json', import.meta.url));
  const main = await import(pathToFileURL(require.resolve('@fluentic/i18n-cli')).href);
  const providers = await import(pathToFileURL(require.resolve('@fluentic/i18n-cli/translators')).href);
  assert.deepEqual(Object.keys(providers).sort(), [
    'createDeepLTranslator',
    'createGoogleTranslator',
  ]);
  for (const name of Object.keys(providers)) assert.equal(name in main, false);
  for (const name of ['deeplTranslate', 'googleTranslate']) {
    assert.equal(name in main, false);
    assert.equal(name in providers, false);
  }
  assert.equal(typeof main.defineTranslator, 'function');
  assert.equal(typeof main.filterTranslator, 'function');
  const utils = await import(pathToFileURL(require.resolve('@fluentic/i18n-cli/utils')).href);
  for (const name of ['prepareXmlMessage', 'createContextualIcuToXmlConverter', 'parseIcu', 'parseXml']) {
    assert.equal(typeof utils[name], 'function');
  }
  for (const name of Object.keys(utils)) assert.equal(name in main, false);
  const converters = await import(pathToFileURL(require.resolve('@fluentic/i18n-cli/converters')).href);
  assert.deepEqual(Object.keys(converters).sort(), [
    'createCsvConverter',
    'createHandoffConverter',
    'createJsonConverter',
    'createPoConverter',
    'createXliffConverter',
  ]);
  for (const name of Object.keys(converters)) assert.equal(name in main, false);
  for (const create of Object.values(converters)) {
    const converter = create();
    if (converter.name === 'handoff') continue;
    const input = { sourceLanguageId: 'en', languageId: 'fr', items: [] };
    const { files } = await converter.export(input);
    assert.deepEqual(await converter.import({ ...input, files }), []);
  }
});

test('filterTranslator matches exact target IDs ignoring case, with deny taking precedence', async () => {
  const google = createGoogleTranslator();
  const filtered = filterTranslator(google, { allow: ['FR', 'de', 'pt-BR'], deny: ['DE'] });
  for (const [target, expected] of [['fr', true], ['FR', true], ['de', false], ['pt-br', true], ['pt', false]]) {
    assert.equal(await filtered.support(request(target)), expected);
  }
  assert.equal(await filterTranslator(google, {}).support(request('ja')), true);
  assert.equal(await filterTranslator(google, { allow: [] }).support(request('fr')), false);
  assert.equal(await filterTranslator(google, { deny: ['FR'] }).support(request('fr')), false);
  assert.equal(await filterTranslator(google, { deny: ['FR'] }).support(request('ja')), true);
  assert.equal(await google.support(request('de')), true);
});

test('filterTranslator preserves DeepL source and target support restrictions', async () => {
  const filtered = filterTranslator(createDeepLTranslator(), { allow: ['fr', 'haw'] });
  assert.equal(await filtered.support(request('fr')), true);
  assert.equal(await filtered.support(request('haw')), false);
  assert.equal(await filtered.support(request('fr', 'haw')), false);
});

test('force bypasses provider support only for targets that pass the filter', async () => {
  const provider = defineTranslator({ translate: () => [], support: () => false });
  assert.equal(await filterTranslator(provider, { force: false }).support(request('hr')), false);
  assert.equal(await filterTranslator(provider, { force: true, deny: ['DE'] }).support(request('hr')), true);
  assert.equal(await filterTranslator(provider, { force: true, deny: ['DE'] }).support(request('de')), false);
  assert.equal(await filterTranslator(provider, { force: true, allow: [] }).support(request('hr')), false);
});

test('built-in language snapshots distinguish supported pairs, aliases, and target-only variants', async () => {
  const deepl = createDeepLTranslator();
  const google = createGoogleTranslator();
  for (const provider of [deepl, google]) {
    assert.equal(await provider.support(request('HR')), true);
    assert.equal(await provider.support(request('en', 'hr')), true);
    assert.equal(await provider.support(request('xx')), false);
    assert.equal(await provider.support(request('fr', 'xx')), false);
  }
  assert.equal(await deepl.support(request('fr-CA', 'ga')), true);
  assert.equal(await deepl.support(request('ga', 'fr-CA')), false);
  for (const code of ['haw', 'zh-TW', 'fil', 'tl', 'he', 'iw']) {
    assert.equal(await google.support(request(code)), true);
  }
});

test('provider options extend both language directions per instance and preserve the bundled lists', async () => {
  for (const create of [createGoogleTranslator, createDeepLTranslator]) {
    const extra = ['x-new'];
    for (
      const options of [{ extraSupportedLanguages: extra }, ({ env }) => ({ extraSupportedLanguages: [env('EXTRA')] })]
    ) {
      const translator = create(options);
      for (const [target, source] of [['X-NEW', 'en'], ['hr', 'X-NEW']]) {
        assert.equal(await translator.support({ ...request(target, source), env: () => 'x-new' }), true);
      }
      assert.equal(await translator.support({ ...request('x-other'), env: () => 'x-new' }), false);
      assert.equal(await translator.support(request('hr')), true);
    }
    assert.equal(await create().support(request('x-new')), false);
    assert.throws(() => create({ extraSupportedLanguages: 'hr' }).support(request('x-new')), /extraSupportedLanguages/);
  }
  assert.equal(await createDeepLTranslator({ enableBetaLanguages: true }).support(request('x-unknown')), false);
  assert.throws(
    () => createDeepLTranslator({ enableBetaLanguages: 1 }).support(request('x-new')),
    /enableBetaLanguages/,
  );
});

test('filterTranslator preserves async support, request data, batching, tags, and translation', async () => {
  const seen = [];
  const translate = () => [];
  const provider = defineTranslator({
    batch: false,
    xml: true,
    translate,
    support: async (input) => {
      seen.push(input);
      return input.sourceLanguageId === 'en';
    },
  });
  const filtered = filterTranslator(provider, { deny: ['de'] });
  const input = request('fr');
  assert.equal(await filtered.support(input), true);
  assert.equal(seen[0], input);
  assert.equal(await filtered.support(request('fr', 'ja')), false);
  assert.equal(await filtered.support(request('de')), false);
  assert.equal(seen.length, 2);
  assert.equal(filtered.batch, false);
  assert.equal(filtered.xml, true);
  assert.equal(filtered.translate, translate);
  assert.equal(Object.isFrozen(filtered), true);
  const callback = filterTranslator(translate, { allow: ['fr'] });
  assert.equal(await callback.support(input), true);
  assert.equal(callback.translate, translate);
  assert.equal(callback.batch, 50);
  assert.equal(callback.xml, false);
});

test('filtered translators fall through in CLI order and report targets accepted by none', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'fluentic-translator-filter-'));
  try {
    await mkdir(path.join(directory, 'src'));
    await writeFile(path.join(directory, 'src/messages.ts'), "import { t } from '@fluentic/i18n'; t.text('Hello');");
    const selected = [];
    const provider = (name) => ({ items, targetLanguageId }) => {
      selected.push(`${name}:${targetLanguageId}`);
      return items.map((item) => ({ id: item.id, translation: `${name}:${targetLanguageId}` }));
    };
    const config = {
      root: directory,
      output: path.join(directory, 'data'),
      languages: { source: 'en', targets: ['fr', 'de', 'ja', 'vi'] },
      files: { includes: ['src/*.ts'] },
      translator: [
        filterTranslator(
          defineTranslator({ translate: provider('first'), support: () => assert.fail('forced support was called') }),
          { allow: ['fr', 'de', 'ja'], deny: ['ja'], force: true },
        ),
        filterTranslator(provider('fallback'), { deny: ['vi'] }),
      ],
    };
    await extract(config);
    const events = [];
    await translateAuto(config, (event) => events.push(event));
    assert.deepEqual(selected, ['first:fr', 'first:de', 'fallback:ja']);
    assert.ok(events.some((event) => event.type === 'warning' && event.message.includes('en -> vi')));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('applyTranslator forwards the request to callbacks and defined translators', async () => {
  const input = request('vi');
  const result = [{ id: 'welcome', translation: 'Xin chào' }];
  const callback = (args) => {
    assert.equal(args, input);
    return result;
  };
  assert.equal(applyTranslator(callback, input), result);
  assert.equal(await applyTranslator(defineTranslator({ translate: async (args) => callback(args) }), input), result);
});

test('getTranslator resolves once with config env and uses the normal provider pipeline', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'fluentic-translator-factory-'));
  try {
    await mkdir(path.join(directory, 'src'));
    await writeFile(path.join(directory, 'src/messages.ts'), "import { t } from '@fluentic/i18n'; t.text('Hello');");
    let runs = 0;
    const seen = [];
    const config = {
      root: directory,
      output: path.join(directory, 'data'),
      languages: { source: 'en', targets: ['fr', 'vi'] },
      files: { includes: ['src/*.ts'] },
      translator: () => assert.fail('direct provider should be ignored'),
      getTranslator({ env }) {
        runs++;
        assert.equal(env('TEST_PROVIDER'), 'custom');
        const translate = ({ targetLanguageId, items }) => {
          seen.push(targetLanguageId);
          return items.map(({ id }) => ({ id, translation: targetLanguageId }));
        };
        return [filterTranslator(translate, { allow: ['fr'] }), translate];
      },
    };
    registerConfigEnv(config, (key) => key === 'TEST_PROVIDER' ? 'custom' : '');
    await extract(config);
    assert.equal(runs, 0);
    await translateAuto(config);
    assert.equal(runs, 1);
    assert.deepEqual(seen, ['fr', 'vi']);
    for (const value of [undefined, []]) {
      const events = [];
      await translateAuto({ ...config, getTranslator: () => value }, (event) => events.push(event));
      assert.match(events.at(-1).summary, /no translator configured/);
    }
    await assert.rejects(translateAuto({ ...config, getTranslator: () => [{}] }), /getTranslator\(\)\[0\]/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('single-item requests respect concurrency, drain after failure, and report completions', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'fluentic-parallel-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'src'));
  await writeFile(
    path.join(directory, 'src/messages.ts'),
    "import { t } from '@fluentic/i18n'; t.text('One'); t.text('Two'); t.text('Three'); t.text('Four');",
  );

  let calls = 0;
  let active = 0;
  let peak = 0;
  let shouldFail = true;
  const config = {
    root: directory,
    output: path.join(directory, 'data'),
    languages: { source: 'en', targets: ['de'] },
    files: { includes: ['src/*.ts'] },
    translator: filterTranslator(
      defineTranslator({
        batch: false,
        concurrency: 2,
        async translate({ items }) {
          assert.equal(items.length, 1);
          const call = ++calls;
          peak = Math.max(peak, ++active);
          await new Promise((resolve) => setTimeout(resolve, call === 1 ? 20 : 1));
          active--;
          if (shouldFail && call === 2) throw new Error('provider failed');
          return items.map(({ id, source }) => ({ id, translation: source }));
        },
      }),
      {},
    ),
  };
  await extract(config);
  await assert.rejects(translateAuto(config), /provider failed/);
  assert.equal(calls, 2);
  assert.equal(active, 0);
  calls = 0;
  shouldFail = false;
  const events = [];
  await translateAuto(config, (event) => events.push(event));
  assert.equal(calls, 3);
  assert.equal(peak, 2);
  assert.deepEqual(events.filter((event) => event.type === 'translation:progress').at(-1), {
    type: 'translation:progress',
    languageId: 'de',
    completed: 3,
    saved: 3,
    active: 0,
    total: 3,
  });
  assert.equal(events.at(-1).details.Translated, '3');
  for (const concurrency of [0, -1, 1.5, Infinity]) {
    assert.throws(() => defineTranslator({ translate: () => [], concurrency }), /concurrency/);
  }
});

test('checkpoints whole messages while a request is pending and retries unfinished tagged messages', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'fluentic-checkpoint-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const catalogs = path.join(directory, 'translations');
  await mkdir(catalogs);
  // At 101 missing messages the count threshold is two. One complete message exercises the timer.
  const messages = ['One', 'Hello <b>world</b>', ...Array.from({ length: 99 }, (_, i) => String(i))];
  await writeFile(
    path.join(catalogs, 'meta.jsonl'),
    messages.map((text) => JSON.stringify([text, { notes: [] }])).join('\n'),
  );
  const config = {
    root: directory,
    output: directory,
    languages: { source: 'en', targets: ['de'] },
    translator: defineTranslator({
      batch: false,
      async translate({ items: [item] }) {
        if (item.chunkIndex === 1) {
          await new Promise((resolve) => setTimeout(resolve, 5500));
          throw new Error('interrupted');
        }
        return [{ id: item.id, translation: item.source.toUpperCase() }];
      },
    }),
  };
  const events = [];
  await assert.rejects(translateAuto(config, (event) => events.push(event)), /interrupted/);
  assert.ok(
    events.some((e) => e.type === 'translation:progress' && e.total === 101 && e.saved === 1 && e.active === 1),
  );
  const file = path.join(catalogs, 'de', 'auto.jsonl');
  assert.deepEqual(JSON.parse((await readFile(file, 'utf8')).trim()), ['One', 'ONE']);
  const requests = [];
  await translateAuto({
    ...config,
    translator: ({ items }) => {
      requests.push(...items);
      return items.map((item) => ({ id: item.id, translation: item.source.toUpperCase() }));
    },
  });
  assert.equal(requests.some((item) => item.source === 'One'), false);
  const rows = (await readFile(file, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(rows.length, 101);
  assert.deepEqual(rows.find(([source]) => source === 'Hello <b>world</b>'), [
    'Hello <b>world</b>',
    'HELLO <b>WORLD</b>',
  ]);
});

test('fast single-item requests share catalog writes and persist the final remainder', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'fluentic-fast-checkpoint-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const catalogs = path.join(directory, 'translations');
  await mkdir(catalogs);
  const messages = Array.from({ length: 24 }, (_, i) => [String(i), { notes: [] }]);
  await writeFile(path.join(catalogs, 'meta.jsonl'), messages.map((row) => JSON.stringify(row)).join('\n'));
  const saves = new Set();
  await translateAuto({
    root: directory,
    output: directory,
    languages: { source: 'en', targets: ['de'] },
    translator: defineTranslator({
      batch: false,
      translate: ({ items }) => items.map(({ id, source }) => ({ id, translation: source })),
    }),
  }, (event) => {
    if (event.type === 'translation:progress' && event.saved) saves.add(event.saved);
  });
  assert.deepEqual([...saves], [10, 20, 24]);
  assert.equal((await readFile(path.join(catalogs, 'de', 'auto.jsonl'), 'utf8')).trim().split('\n').length, 24);
});
