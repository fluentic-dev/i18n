import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { collectMessages, collectMessageUsages, compileCatalog, transform } from '../packages/compiler/dist/index.mjs';

const require = createRequire(new URL('../examples/compiled-esbuild/package.json', import.meta.url));
const { build, version } = require('esbuild');
const entry = fileURLToPath(new URL('../packages/compiler/dist/index.mjs', import.meta.url));
console.log(process.version, process.platform, process.arch, cpus()[0].model, 'esbuild', version);
for (const packages of ['external', 'bundle']) {
  const result = await build({
    entryPoints: [entry],
    packages,
    platform: 'node',
    format: 'esm',
    bundle: true,
    minify: true,
    write: false,
  });
  const code = result.outputFiles[0].contents;
  console.log(
    'Compiler root, packages=' + packages,
    code.length,
    'minified bytes,',
    gzipSync(code).length,
    'gzip bytes',
  );
}

const files = Array.from({ length: 50 }, (_, file) => {
  const labels = Array.from({ length: 20 }, (_, index) => {
    const id = file * 20 + index;
    const source = [
      `Save item ${id}`,
      `Welcome {name} to page ${id}`,
      `Page ${id}: {count, plural, one {# item} other {# items}}`,
      `Edit <b>item ${id}</b>`,
    ][index % 4];
    return `<span>{t.note('Label').jsx('${source}')}</span>`;
  });
  return {
    filename: `View${file}.tsx`,
    code: `import {t} from '@fluentic/i18n'; export function View${file}(){return <div>${labels.join('\n')}</div>}`,
  };
});
const records = files.flatMap(({ code, filename }) => collectMessages(code, filename)).map(({ source, context }) => ({
  source,
  context,
  translation: source,
}));
assert.equal(records.length, 1000);
const cases = {
  extract: () => files.reduce((n, { code, filename }) => n + collectMessages(code, filename).length, 0),
  usages: () => files.reduce((n, { code, filename }) => n + collectMessageUsages(code, filename).length, 0),
  transform: () => files.reduce((n, { code, filename }) => n + transform(code, { filename }).messages.length, 0),
  catalog: () => compileCatalog(records).length,
};
console.log('50 TSX files, 1,000 messages per pass, 5 warmups, 25 timed passes per operation');
for (const [name, run] of Object.entries(cases)) {
  const samples = [];
  for (let i = -5; i < 25; i++) {
    const start = performance.now();
    const count = run();
    const elapsed = performance.now() - start;
    assert.equal(count, records.length);
    if (i >= 0) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  console.log(name, 'median', samples[12].toFixed(2), 'ms, p95', samples[23].toFixed(2), 'ms');
}
