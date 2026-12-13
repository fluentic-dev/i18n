import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cases = fileURLToPath(new URL('../cases/', import.meta.url));
const config = fileURLToPath(new URL('../i18n.config.ts', import.meta.url));
const cli = fileURLToPath(new URL('bin.mjs', import.meta.resolve('@fluentic/i18n-cli')));

function run(cwd, args, configPath = config) {
  const result = spawnSync(process.execPath, [cli, '--no-color', '--config', configPath, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 15000,
  });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  const codes = [...output.matchAll(/\[([a-z]+(?:-[a-z]+)+|extraction)\]/g)].map((match) => match[1]);
  return { status: result.status, codes: codes.sort(), output };
}

function check(result, status, expected) {
  assert.equal(result.status, status, result.output);
  assert.deepEqual(result.codes, [...expected].sort(), result.output);
}

async function temporaryCase(t, name) {
  const dir = await mkdtemp(path.join(tmpdir(), 'fluentic-hint-example-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  if (name) {
    await cp(path.join(cases, name), dir, {
      recursive: true,
      filter: (file) => path.basename(file) !== 'cache.local',
    });
  }
  return dir;
}

const warnings = [
  'placeholder-only',
  'missing-schema',
  'schema-type',
  'unused-param',
  'forbidden-message',
  'dynamic-message',
  'dynamic-message',
  'dynamic-message',
];

test('clean source, contexts, descriptors, ICU and complete French catalog pass strict hint', () => {
  const result = run(path.join(cases, 'clean'), ['hint', '--strict']);
  check(result, 0, []);
  assert.match(result.output, /8\/8 translated · 0 missing/);
  assert.match(result.output, /0 errors · 0 warnings/);
});

test('warnings succeed normally and fail strict mode with the same diagnostics', () => {
  const dir = path.join(cases, 'warnings');
  check(run(dir, ['hint']), 0, warnings);
  check(run(dir, ['hint', '--strict']), 1, warnings);
});

test('source errors fail without strict mode', () => {
  check(run(path.join(cases, 'errors'), ['hint']), 1, [
    'missing-message',
    'missing-param',
    'invalid-schema',
    'schema-as-value',
    'param-type',
    'param-type',
    'invalid-icu',
    'extraction',
    'extraction',
    'conflicting-metadata',
  ]);
});

test('reports extraction drift, invalid rows and translation contracts across both layers', () => {
  const result = run(path.join(cases, 'catalogs'), ['hint']);
  check(result, 1, [
    'extraction-drift',
    'translation-structure',
    'duplicate-message',
    'unknown-source',
    'invalid-icu',
    'invalid-row',
  ]);
  assert.match(result.output, /1 new, 1 removed, 1 metadata changes/);
  assert.match(result.output, /fr\/auto.jsonl:1:1 \[invalid-row\]/);
});

test('cold and cached extraction run configured source checks unless disabled', async (t) => {
  const dir = await temporaryCase(t, 'warnings');
  for (const expectedStats of ['1 parsed', '1 cached']) {
    const result = run(dir, ['extract']);
    check(result, 0, warnings);
    assert.ok(result.output.includes(expectedStats), result.output);
  }
  check(run(dir, ['extract', '--no-lint']), 0, [
    'placeholder-only',
    'dynamic-message',
    'dynamic-message',
    'dynamic-message',
  ]);
  const metadata = await readFile(path.join(dir, 'translations/meta.jsonl'), 'utf8');
  assert.equal(metadata, await readFile(path.join(cases, 'warnings/translations/meta.jsonl'), 'utf8'));
  check(run(dir, ['hint']), 0, warnings);
});

test('an empty project distinguishes missing files, missing messages, and missing metadata', async (t) => {
  const dir = await temporaryCase(t);
  check(run(dir, ['hint']), 0, ['no-files', 'missing-metadata']);
  assert.deepEqual(await readdir(dir), []);
  await mkdir(path.join(dir, 'src'));
  await writeFile(path.join(dir, 'src/plain.ts'), 'export const title = "Profile";');
  check(run(dir, ['hint', '--strict']), 1, ['no-messages', 'missing-metadata']);
});

test('invalid metadata, unreadable catalog, and a broken source file are reported together', async (t) => {
  const dir = await temporaryCase(t, 'clean');
  await writeFile(path.join(dir, 'translations/meta.jsonl'), 'invalid metadata\n');
  await writeFile(path.join(dir, 'src/broken.ts'), 'const = ;');
  const auto = path.join(dir, 'translations/fr/auto.jsonl');
  await rm(auto);
  await mkdir(auto);
  check(run(dir, ['hint']), 1, ['invalid-metadata', 'extraction', 'catalog-read']);
});

test('errors in user-defined lint rules identify the failing rule', async (t) => {
  const dir = await temporaryCase(t);
  await mkdir(path.join(dir, 'src'));
  await mkdir(path.join(dir, 'translations'));
  await writeFile(path.join(dir, 'src/app.ts'), "import {t} from '@fluentic/i18n'; t.text('Hello');");
  await writeFile(path.join(dir, 'translations/meta.jsonl'), '["Hello",{"notes":[]}]\n');
  const custom = path.join(dir, 'i18n.config.mjs');
  await writeFile(
    custom,
    `import {defineConfig} from ${JSON.stringify(import.meta.resolve('@fluentic/i18n-cli'))};
    export default defineConfig({output:'.',files:{includes:['src/*.ts']},languages:{source:'en',targets:[]},
      lint:{forbiddenMessages:()=>{throw new Error('Rule failed')},
        parameterChecks:{text:{skip:()=>{throw new Error('Skip failed')}}}}});`,
  );
  check(run(dir, ['hint'], custom), 1, ['forbidden-rule-error', 'parameter-check-error']);
});
