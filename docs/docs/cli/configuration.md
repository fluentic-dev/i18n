---
title: Configure the CLI
---

# CLI configuration

Define source-file patterns, languages, and output paths in `i18n.config.ts` or `i18n.config.js`. Optional translator and converter callbacks integrate external services and file formats.

## Create a configuration file

```ts title="i18n.config.ts"
import { defineConfig } from '@fluentic/i18n-cli';

export default defineConfig({
  languages: { source: 'en', targets: ['fr', 'de'] },
  files: {
    includes: ['src/**/*.{ts,tsx,js,jsx}'],
    excludes: ['**/*.test.*', '**/*.spec.*', '**/generated/**'],
  },
});
```

Use `defineConfig()`: the CLI checks for it when loading the file. By default it reads `i18n.config.ts`, then `i18n.config.js`, from the directory where you run the command.

To use another file:

```sh
pnpm exec fluentic-i18n --config config/i18n.config.ts update
```

Add a project script so the config path is written once:

```json
{ "scripts": { "i18n": "fluentic-i18n --config i18n.config.ts" } }
```

Then run any command through the script:

```sh
pnpm i18n update
pnpm i18n merge
```

The CLI loads `i18n.env` and `i18n.env.local` beside the selected config file by default. The local file overrides the shared file, and values already present in `process.env` always win. A relative `env` path is resolved from the directory containing `i18n.config.ts` or `i18n.config.js`, not from the current working directory:

```ts
export default defineConfig({
  env: './secrets/translation.env',
  languages: { source: 'en', targets: ['fr'] },
});
```

Use `env: 'secrets/translation.env'` to choose one file, or `env: false` to disable env-file loading. Keep local secret files out of version control.

## Configure input and output paths

```ts
export default defineConfig({
  root: '.',
  output: 'i18n/data',
  languages: { source: 'en', targets: ['fr'] },
  files: { includes: ['src/**/*.{ts,tsx}'] },
  dirs: {
    cache: 'cache.local',
    translations: 'translations',
    exports: 'exports',
  },
  hashes: true,
});
```

`root` is the base for source-file matching. `output` is the generated-data directory. Both are resolved from the command's working directory, **not** from the config file; `output` is also independent of `root`. The `dirs` entries are subdirectories of `output`.

For a monorepo, run from the repository root and include the packages you own:

```ts
files: {
  includes: ['apps/web/src/**/*.{ts,tsx}', 'packages/ui/src/**/*.{ts,tsx}'],
  excludes: ['**/*.test.*', '**/*.stories.*'],
},
```

## Configure lint rules

Defining `lint` in `defineConfig()`, even as `lint: {}`, enables source linting during `extract` and `update`. Errors stop the command before catalog writes or translation calls. Use `--no-lint` to skip configured checks for one run or `--strict` to enable source linting and fail on warnings too.

Add `lint` to `defineConfig()` to enforce project wording rules or adjust source parameter and translation-structure checks:

```ts title="i18n.config.ts"
import { defineConfig } from '@fluentic/i18n-cli';

export default defineConfig({
  languages: { source: 'en', targets: ['fr'] },
  lint: {
    forbiddenMessages: {
      match: 'contains',
      terms: 'OldBrand',
      severity: 'error',
      message: 'Use the current product name.',
    },
    parameterChecks: {
      jsx: { skip: { match: 'exact', terms: 'Legacy greeting: {name}' } },
      translation: true,
    },
  },
});
```

A string in `forbiddenMessages` matches the entire source exactly, with case sensitivity. Object rules default to `match: 'exact'`. Custom `forbiddenMessages` rules support `warning` or `error` severity. Built-in checks have fixed severities; `parameterChecks` can enable, disable, or skip checks for `msg`, `text`, `jsx`, and `translation`. Invalid ICU still errors when parameter checks are disabled. Use `lint --strict` to fail CI on warnings; strict mode is a CLI flag, not a config option.

See [project lint configuration](./lint#configure-lint-in-your-project) for callback rules, per-message exceptions, defaults, and severity controls.

## Options and defaults

| Option                   | Default / behavior                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `compiled`               | `false`; use `true` or `{ hashLength: 8 }` for compact compilation                                    |
| `catalogFormat`          | `'jsonl'`; select `jsonl`, `json`, `cjs`, `mjs`, or an array of formats                               |
| `root`                   | `'.'`                                                                                                 |
| `output`                 | `'i18n/data'`                                                                                         |
| `languages`              | Required; source ID and target IDs                                                                    |
| `files.includes`         | `['**/*.{ts,tsx,js,jsx}']`                                                                            |
| `files.excludes`         | Additional ignores; `node_modules/**` is always ignored                                               |
| `dirs.cache`             | `'cache.local'`; disposable per-file extraction cache                                                 |
| `dirs.translations`      | `'translations'`                                                                                      |
| `dirs.exports`           | `'exports'`                                                                                           |
| `hashes`                 | Hash output is enabled unless set to `false`                                                          |
| `translator`             | Optional translator or ordered fallback array                                                         |
| `env`                    | `i18n.env` + `i18n.env.local` beside the config; set one path or `false`                              |
| `translation`            | Project defaults for batching, concurrency and plural adaptation                                      |
| `converter`              | One named converter or an array. Matching names override built-ins                                    |
| `meta`                   | Accepted by the config type; currently not applied to extracted records                               |
| `lint.parameterChecks`   | `true`; configure `msg`, `jsx`, `text`, and `translation` checks with booleans or `{ enabled, skip }` |
| `lint.forbiddenMessages` | Optional source-message rules; one rule or an array, with exact/contains matching or callbacks        |

Narrow your file globs so the CLI doesn't scan generated bundles or unrelated source. For per-message metadata, use `t.meta()` in a literal chain.

See [read-only lint checks](./overview#read-only-lint-checks) for matching rules, skip predicates, callback arguments, and strict exit behavior.

## Build-time configuration

Set `export.from` to `merged` (default), `manual` or `auto`. Set `export.include` to `all`, `missing` or `translated`. Handoff defaults to `missing` and other formats default to `all`. See [Select messages for export](./formats#select-messages-for-export) for converter overrides and examples.

Set `export.plural` to control plural templates independently of automatic translation. Export checks the CLI flags first, then the converter's `plural` option, then `export.plural`, then `translation.plural`. The default is `true`.

Set `import.to` to `'auto'` (the default) or `'manual'` for all converters. For example, this project imports into the manual file unless the command includes `--to auto`.

```ts
export default defineConfig({
  languages: { source: 'en', targets: ['fr'] },
  export: { plural: true },
  import: { to: 'manual' },
});
```

Omit `translator` for a manual-only workflow. `update` still extracts and merges; it makes no provider requests. Export/import commands include `json`, `csv`, `xliff`, `po`, and `handoff`; no `converter` entry is required for these. Register a matching name in `converter` to override a built-in, or a new name to add another format. See [converters](./formats). Enable [source context](./source-context) separately for translators and exports.

Import the CLI only in tooling, configuration, or build scripts. Load the resulting merged catalogs with the runtime package. Provider credentials belong in the environment of the CLI process.

Continue with [translator callbacks](./translators), [converters](./formats), or [loading catalogs in your app](../runtime/manager).

See [compiler and bundler integration](../runtime/compilation) for `compiled: true` and configurable hash length.

## Catalog output formats

`catalogFormat` selects the generated runtime files. It accepts one format or an array:

```ts
catalogFormat: ['jsonl', 'json'],
```

The default is `'jsonl'`. JSON is directly importable by Metro; CJS and MJS export the same rows as JavaScript modules. JSONL has one compact row per line. JSON and module outputs use one indented row per line, and JSON ends in `null` so each preceding row keeps its trailing comma. The manager ignores this final sentinel. Entries are ordered by message identity to reduce unrelated changes. Git can still report conflicts when branches change or insert at the same position.

On `merge`, `update`, or `conflict`, generated `merged.jsonl`, `merged.json`, `merged.cjs`, and `merged.mjs` files not listed in `catalogFormat` are removed for configured target languages. Authoring files are not removed.

After resolving conflicts in `meta.jsonl`, `manual.jsonl`, and `auto.jsonl`, run `fluentic-i18n conflict` to regenerate the configured catalog formats. The command refuses conflicted or invalid authoring files.
