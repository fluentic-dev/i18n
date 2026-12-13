---
title: Lint checks
---

# Check messages and catalogs with lint

`lint` checks source messages and translation catalogs for ICU syntax errors, missing parameters, schema issues, and outdated catalog entries. It reports each issue with its location and diagnostic code, then summarizes errors, warnings, and translation coverage per language.

```sh
pnpm exec fluentic-i18n lint
pnpm exec fluentic-i18n lint --strict
pnpm exec fluentic-i18n lint --config i18n.config.ts
```

`hint` is an alias for `lint`; both run the same checks. Errors exit with status `1`. Warnings exit successfully unless you pass `--strict`, which makes them fail too. Missing translations are informational and do not fail either mode.

The command reads the configured sources, `meta.jsonl`, and each target language's `manual.jsonl` and `auto.jsonl`. It does not write catalogs, read or update extraction caches, or call translation providers. Loading your config still executes its module and configured rules.

## Source checks during extraction

Defining `lint` in `defineConfig()`, even as `lint: {}`, enables source linting during `extract` and `update`. Errors stop the command before catalog writes or translation calls. Use `--no-lint` to skip configured checks for one run or `--strict` to enable source linting and fail on warnings too.

```sh
pnpm exec fluentic-i18n extract --no-lint
pnpm exec fluentic-i18n update --strict
```

With `lint` omitted, ordinary extraction keeps its existing warnings. Extraction errors and basic extraction warnings still apply with `--no-lint`. The two flags are mutually exclusive.

Both commands check current source messages, including ICU syntax, parameters, matcher patterns, and forbidden wording. They reuse cached source diagnostics and evaluate forbidden-message rules on each run. A failed check can update the local cache. Run `lint` separately to check catalog drift, translation structure, and coverage.

Programmatic callers can pass `{ lint: false }` or `{ strict: true }` as the third argument to `extract(config, reporter, options)` or the fourth argument to `update(config, reporter, concurrency, options)`.

## Ignore comments

Use `//` or `/* ... */` in JavaScript and TypeScript. Inside JSX children, use `{/* ... */}`. Both `lint` and `hint` recognize these directives, including in strict mode.

| Directive               | Scope                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| `i18n-ignore-next-line` | The physical line immediately after the comment ends, including a blank line if one follows        |
| `i18n-ignore-line`      | The line where the comment starts                                                                  |
| `i18n-ignore-file`      | The entire source file. Place it before imports, statements, and directives such as `'use client'` |

Use the diagnostic code printed by `hint`. Separate multiple codes with commas. Add an optional explanation after `--`. Omitting the codes suppresses every eligible source diagnostic in scope.

```ts
/* i18n-ignore-file placeholder-only -- Generated labels */
import { t } from '@fluentic/i18n';

// i18n-ignore-next-line missing-schema -- The caller supplies the name
const greeting = t.msg('Hello {name}');

const label = t.msg('{title}'); // i18n-ignore-line missing-schema
```

For a multiline call, target the line in the diagnostic. For example, matcher capture diagnostics point at the descriptor.

```ts
const rules = Matcher.items([
  [
    /* i18n-ignore-next-line unused-capture -- Keep the request ID out of the displayed message */
    t.msg('Invalid credentials.'),
    'Invalid credentials. Request ID: {requestId}',
  ],
]);
```

```tsx
<div>
  {/* i18n-ignore-next-line placeholder-only, missing-schema */}
  {t.text(t.msg('{name}'), { name })}
</div>;
```

A code that suppresses nothing produces an `unused-ignore` warning. A malformed code list or a late file directive produces `invalid-ignore`. Both warnings fail `--strict`.

Comments filter source diagnostics only. They leave extraction, compilation, and catalog checks unchanged. They cannot silence parsing or extraction failures, failed parameter check callbacks, ignore directive warnings, project wording rules, or metadata conflicts. A warning suppressed in `hint` can still appear in `extract`.

## Configure lint in your project

Use the `lint` field in `defineConfig()` to enforce your team's wording rules and control parameter checks. No plugin is required.

```ts title="i18n.config.ts"
import { defineConfig } from '@fluentic/i18n-cli';

export default defineConfig({
  languages: { source: 'en', targets: ['fr', 'de'] },
  files: { includes: ['src/**/*.{ts,tsx}'] },
  lint: {
    forbiddenMessages: [
      {
        id: 'old-brand',
        match: 'contains',
        terms: ['OldBrand', 'Old Product'],
        caseSensitive: false,
        severity: 'error',
        message: 'Use the current product name.',
      },
      {
        id: 'internal-wording',
        severity: 'warning',
        check: (message) =>
          message.includes('internal-only')
            ? 'Remove internal wording from user-facing messages.'
            : undefined,
      },
    ],
    parameterChecks: {
      msg: true,
      text: true,
      jsx: {
        skip: { terms: 'Legacy greeting: {name}' },
      },
      translation: true,
    },
  },
});
```

For example, `t.text('Welcome to OldBrand')` reports an `old-brand` error. `t.text('An internal-only label')` reports an `internal-wording` warning. The JSX skip applies only to parameter checks on the exact source message `Legacy greeting: {name}`; its ICU syntax is still checked.

### Custom wording rules: `forbiddenMessages`

Pass a string, a rule object, a callback, or an array mixing these forms. A string is shorthand for an exact, case-sensitive match. For example, `forbiddenMessages: 'Acme'` flags `Acme` and allows both `Use Acme` and `acme`.

```ts title="Inside defineConfig"
lint: {
  forbiddenMessages: [
    'Acme',
    { terms: ['Old name', 'Old title'], severity: 'error' },
    { terms: 'internal-only', match: 'contains', caseSensitive: false },
  ],
}
```

Object rules accept one term or an array of terms. The defaults are `match: 'exact'` and `caseSensitive: true`. Use `match: 'contains'` for substrings. Matching examines the full source ICU string, including argument names and branch text.

Set `severity: 'warning' | 'error'` on each rule; the default is `warning`. `id` names the diagnostic, and term-based objects can supply a custom `message`. A callback receives the source message and returns diagnostic text, an array of diagnostic strings, or `undefined` to accept it. Callbacks may be async. A callback rule uses its return value for the diagnostic text rather than a `message` property.

### Selective checks: `parameterChecks`

The default is `true`. A map controls `msg`, `text`, `jsx`, and `translation` separately; omitted entries remain enabled.

| Setting                                     | Effect                                                                |
| ------------------------------------------- | --------------------------------------------------------------------- |
| `parameterChecks: false`                    | Disable all source parameter/schema and translation-structure checks. |
| `parameterChecks: { msg: false }`           | Disable descriptor schema checks; keep the other checks enabled.      |
| `parameterChecks: { translation: false }`   | Skip translation-structure comparison; still validate ICU syntax.     |
| `{ enabled: false }` on an individual entry | Disable that entry without evaluating its skip predicates.            |
| `{ skip: rule }` on an individual entry     | Skip that check only for matching messages.                           |

Use a matching object, a synchronous predicate, or an array of either for `skip`. Matching objects default to `exact` when you omit `match`. The first match skips the check. Source predicates receive `{ message }`; translation predicates receive `{ message, translation }`:

```ts title="Inside defineConfig"
lint: {
  parameterChecks: {
    jsx: {
      skip: [
        { terms: 'Legacy greeting: {name}' },
        ({ message }) => message.startsWith('Debug:'),
      ],
    },
    translation: {
      skip: ({ message, translation }) =>
        message === 'Legacy greeting: {name}' && translation === 'Ancien accueil',
    },
  },
},
```

Keep exceptions narrow: the translation example deliberately permits one translation to omit the source parameter. String-based skip rules match the source, not the translation. Unlike forbidden-message callbacks, skip predicates must return a synchronous boolean: `true` skips and `false` checks. Keep all rule callbacks read-only.

### Severity and CI behavior

| Check                                   | Can `defineConfig` change its severity?                                                |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| Custom `forbiddenMessages` rule         | Yes: `warning` or `error` per rule.                                                    |
| Built-in source parameter/schema checks | No. Enable, disable, or skip them; their severities are fixed.                         |
| Translation-structure mismatch          | No. It is an error; `parameterChecks.translation` can disable or skip this comparison. |
| Invalid ICU syntax                      | No. It remains an error even when parameter checks are disabled.                       |

Disabling parameter checks also leaves source extraction, catalog validity, forbidden-message rules, and coverage reporting enabled. Missing translations are informational, not errors.

To make warnings fail CI, use the command-line flag:

```sh
pnpm exec fluentic-i18n lint --strict
```

`--strict` changes the exit status when warnings are present; it does not relabel them as errors. There is no `strict` option in `defineConfig`.

## Supported diagnostics

### Source messages and schemas

| Code                   | Severity | What it catches                                                                                                                           |
| ---------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `missing-message`      | Error    | A message call without its first argument.                                                                                                |
| `placeholder-only`     | Warning  | A message containing only a bare ICU placeholder, such as `'{name}'`. Consider rendering the value directly.                              |
| `dynamic-message`      | Warning  | A recognizable string expression that cannot be extracted, such as a template containing runtime values. Use static ICU text with params. |
| `invalid-icu`          | Error    | Malformed ICU syntax in source text or a catalog's source or translation.                                                                 |
| `missing-param`        | Error    | A required rendering param or rich-text handler is missing, or a required value is explicitly `undefined`.                                |
| `param-type`           | Error    | An obviously incompatible literal for a number/date argument, or JSX passed to `t.text()`.                                                |
| `unused-ignore`        | Warning  | An ignore directive or a listed code matched no diagnostics.                                                                              |
| `invalid-ignore`       | Warning  | An ignore code list is malformed or a file directive follows code.                                                                        |
| `missing-capture`      | Error    | A static matcher pattern omits a required target placeholder.                                                                             |
| `unused-capture`       | Warning  | A matcher capture is absent from the target message.                                                                                      |
| `duplicate-pattern`    | Warning  | A matcher repeats a static pattern in the same group.                                                                                     |
| `missing-schema`       | Warning  | A descriptor omits a schema entry. Inline matcher captures and tag-only handlers are exempt.                                              |
| `schema-type`          | Warning  | A schema marker does not match the ICU argument type, such as `String` for a plural count.                                                |
| `invalid-schema`       | Error    | A literal value or JSX element is used where a schema marker is required.                                                                 |
| `schema-as-value`      | Error    | A constructor or `t.msg`/`t.jsx` marker is passed as a rendering value.                                                                   |
| `unused-param`         | Warning  | An inline params or schema object includes a key the message does not use.                                                                |
| `extraction`           | Error    | A source cannot be read or parsed, or its translator/context chain cannot be statically resolved.                                         |
| `conflicting-metadata` | Error    | The same context/source identity has conflicting metadata across source occurrences.                                                      |

Schemas support `String`, `Number`, `Boolean`, `Date`, `t.msg`, and `t.jsx`. See the [schema field reference](../intro#supported-schema-fields) for the values each accepts.

Each example below is independent. Source snippets assume `import { t } from '@fluentic/i18n'`. “Before” examples intentionally contain errors; “After” examples show the correction.

#### `missing-message`: provide the source text

```tsx title="Before"
t.text();
```

```tsx title="After"
t.text('Save changes');
```

#### `placeholder-only`: include wording worth translating

A bare value has no surrounding text to translate. Render the value directly, or give it a meaningful message:

```tsx title="Before"
t.msg('{name}', { name: String });
```

```tsx title="After"
t.msg('Welcome, {name}!', { name: String });
```

#### `dynamic-message`: keep runtime values in params

```tsx title="Before"
function greeting(name: string) {
  return t.text(`Hello ${name}`);
}
```

```tsx title="After"
function greeting(name: string) {
  return t.text('Hello {name}', { name });
}
```

The corrected source has one stable translation identity for every user name. Immutable local strings and templates whose substitutions are static strings are supported.

#### `invalid-icu`: close arguments and provide required branches

```tsx title="Before"
t.text('Hello {name', { name: 'Ada' });
```

```tsx title="After"
t.text('Hello {name}', { name: 'Ada' });
```

The same check parses translated ICU. For example, a plural missing its required `other` branch is invalid even when the source message is valid.

#### `missing-param`: supply values and rich-text handlers

Checks include arguments inside plural/select branches and tags, not just top-level placeholders.

```tsx title="Before"
t.jsx('Hello {name}');
t.jsx('Read <link>the guide</link>.');
t.text('{count, plural, one {One item for {name}} other {# items for {name}}}', {
  count: 2,
});
```

```tsx title="After"
t.jsx('Hello {name}', { name: 'Ada' });
t.jsx('Read <link>the guide</link>.', { link: <a href='/guide' /> });
t.text('{count, plural, one {One item for {name}} other {# items for {name}}}', {
  count: 2,
  name: 'Ada',
});
```

`{break}` is built in and needs no param. Tag-only handlers may be omitted when defining a descriptor and supplied when rendering it.

#### `param-type`: match the ICU value type and renderer

```tsx title="Before"
t.text('Total: {total, number}', { total: 'two' });
t.text('Ships {day, date}', { day: 'tomorrow' });
t.text('Open {link}', { link: <a href='/guide' /> });
```

```tsx title="After"
t.text('Total: {total, number}', { total: 2 });
t.text('Ships {day, date}', { day: new Date('2026-12-05') });
t.jsx('Open {link}', { link: <a href='/guide'>the guide</a> });
```

This catches visibly incompatible literals. It does not infer every variable's runtime type.

#### `missing-schema`: declare a descriptor's required params

[Matcher rules](../learn/matcher#check-matcher-rules) supply string captures automatically. Use `Matcher.items([[t.msg('Hello {name}')]])` for a reusable group. The following examples apply to descriptors declared outside a matcher.

```tsx title="Before"
t.msg('Hello {name}');
```

```tsx title="After"
t.msg('Hello {name}', { name: String });
```

Use `t.msg` for a nested translated descriptor and `t.jsx` for a field that accepts JSX at a JSX render site:

```tsx title="Nested descriptor and JSX schemas"
const plan = t.msg('Pro plan');
const summary = t.msg('Current plan: <link>{plan}</link>', {
  plan: t.msg,
  link: t.jsx,
});
t.jsx(summary, { plan, link: <a href='/plans' /> });
t.text(summary, { plan, link: '' });
```

#### `schema-type`: match the schema to ICU formatting

```tsx title="Before"
t.msg('{count, plural, one {One item} other {# items}}', { count: String });
t.msg('Ships {day, date}', { day: Boolean });
```

```tsx title="After"
t.msg('{count, plural, one {One item} other {# items}}', { count: Number });
t.msg('Ships {day, date}', { day: Date });
```

Numeric arguments and plurals require `Number`. Date/time arguments accept `Date` or `Number` for timestamps.

#### `invalid-schema`: use markers when defining a message

```tsx title="Before"
t.msg('Hello {name}', { name: 'Ada' });
t.msg('Read <link>the guide</link>.', { link: <a href='/guide' /> });
```

```tsx title="After"
t.msg('Hello {name}', { name: String });
t.msg('Read <link>the guide</link>.', { link: t.jsx });
```

#### `schema-as-value`: use real values when rendering

```tsx title="Before"
t.text('Hello {name}', { name: String });
t.jsx('Current plan: {plan}', { plan: t.msg });
t.jsx('Read <link>the guide</link>.', { link: t.jsx });
```

```tsx title="After"
t.text('Hello {name}', { name: 'Ada' });
t.jsx('Current plan: {plan}', { plan: t.msg('Pro plan') });
t.jsx('Read <link>the guide</link>.', { link: <a href='/guide' /> });
```

#### `unused-param`: remove keys the message no longer uses

```tsx title="Before"
t.text('Save changes', { count: 2 });
```

```tsx title="After"
t.text('Save changes');
```

This also checks extra keys in inline descriptor schemas.

#### `extraction`: keep context names statically resolvable

```tsx title="Before"
import { section } from './settings';
t.context(section).text('Save');
```

```tsx title="After"
const section = 'settings';
t.context(section).text('Save');
```

The analyzer follows immutable same-file aliases, including callable child contexts. It cannot resolve imported context strings or runtime context names. Source parse/read failures and reassigned translator aliases also use this diagnostic.

#### `conflicting-metadata`: keep one identity's metadata consistent

```tsx title="Before"
t.meta({ screen: 'profile' }).msg('Save');
t.meta({ screen: 'billing' }).msg('Save');
```

```tsx title="After"
t.context('profile').meta({ screen: 'profile' }).msg('Save');
t.context('billing').meta({ screen: 'billing' }).msg('Save');
```

Use distinct contexts when these are distinct messages. If they are the same message, keep their metadata consistent instead. Changing context creates a new translation identity.

`extract` also reports `placeholder-only` and `dynamic-message`, including on cache hits. A placeholder-only message stays in the catalog; an unresolved dynamic source is skipped. Static local aliases, concatenations, and template substitutions are supported. Descriptor references and JSX renderer callbacks are valid inputs, not dynamic source warnings.

### Catalogs and discovery

| Code                    | Severity | What it catches                                                                                                                               |
| ----------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-files`              | Warning  | No source files match the configured include/exclude patterns.                                                                                |
| `no-messages`           | Warning  | Matched sources contain no recognized messages.                                                                                               |
| `missing-metadata`      | Warning  | `meta.jsonl` is missing. Run `extract`.                                                                                                       |
| `invalid-metadata`      | Error    | The metadata catalog cannot be read or parsed.                                                                                                |
| `extraction-drift`      | Warning  | Sources have new or removed identities, or changed notes/metadata since extraction. Run `extract`.                                            |
| `catalog-read`          | Error    | An authoring catalog cannot be read for a reason other than a missing file.                                                                   |
| `invalid-row`           | Error    | Invalid JSON, unresolved merge conflicts, or a row that is not a string tuple of `[source, translation]` or `[context, source, translation]`. |
| `duplicate-message`     | Error    | A duplicate context/source identity within metadata or one authoring file.                                                                    |
| `unknown-source`        | Error    | An authoring row has no matching metadata identity.                                                                                           |
| `translation-structure` | Error    | The translation changes the source's ICU arguments, tags, formatting styles, select keys, plural type/offset, or exact-number cases.          |

Translation structure checks allow language-specific plural categories. An empty translation counts as missing rather than invalid. Missing authoring files are allowed; coverage still shows the untranslated messages.

#### `no-files`: point the scanner at your source files

For a project whose code is under `src/`, a stale include pattern finds nothing:

```ts title="Before: inside defineConfig"
files: { includes: ['old-app/**/*.{ts,tsx}'] },
```

```ts title="After: inside defineConfig"
files: { includes: ['src/**/*.{ts,tsx}'] },
```

Patterns are relative to the configured source root. Also check `files.excludes` if files are unexpectedly missing.

#### `no-messages`: mark text for translation

When this is the only matched source, it contains no Fluentic message calls:

```tsx title="Before"
export const label = 'Save changes';
```

```tsx title="After"
export const label = t.msg('Save changes');
```

If your code already has markers, check its translator imports and the configured source patterns.

#### `missing-metadata`: extract the source catalog first

For example, a fresh project has source files but no `translations/meta.jsonl` under its configured output directory:

```sh
pnpm exec fluentic-i18n lint
# warning [missing-metadata]

pnpm exec fluentic-i18n extract
pnpm exec fluentic-i18n lint
```

`extract` creates metadata and synchronizes authoring catalogs. `lint` only reports the missing file.

#### `invalid-metadata`: use the metadata tuple format

Metadata rows require a `notes` array, even when it is empty:

```json title="Before: translations/meta.jsonl"
["Save", { "notes": "Button label" }]
```

```json title="After: translations/meta.jsonl"
["Save", { "notes": ["Button label"] }]
```

Fix invalid JSON or unresolved conflicts before rerunning extraction to synchronize metadata with source notes. File-read failures can also produce this diagnostic.

#### `extraction-drift`: synchronize changed source messages

Suppose the last extraction recorded `Save`, and the source now says `Save changes`:

```tsx title="Source after a wording change"
t.msg('Save changes');
```

```json title="Metadata from the previous extraction"
["Save", { "notes": [] }]
```

```sh
pnpm exec fluentic-i18n lint
# warning [extraction-drift]: 1 new, 1 removed

pnpm exec fluentic-i18n extract
pnpm exec fluentic-i18n lint
```

Changes to notes or metadata also trigger drift. Extraction synchronizes catalogs; new identities still need translations.

#### `catalog-read`: make the authoring file readable

A file-access failure is different from a missing file. For example, a catalog owned by the current user but lacking read permission can produce this error:

```text
translations/fr/manual.jsonl [catalog-read] EACCES: permission denied
```

```sh
# For a file you own that should be readable:
chmod u+r translations/fr/manual.jsonl
pnpm exec fluentic-i18n lint
```

Use the actual catalog path under your configured output directory. Check ownership, permissions, and whether the path is a regular file. Missing authoring files are allowed and do not produce `catalog-read`.

#### `invalid-row`: keep authoring rows as string tuples

```json title="Before: translations/fr/manual.jsonl"
{ "source": "Save", "translation": "Enregistrer" }
```

```json title="After: translations/fr/manual.jsonl"
["Save", "Enregistrer"]
```

For contextual messages, use `["context", "source", "translation"]`. Each tuple occupies one line. Invalid JSON, non-string tuple values, and unresolved merge conflicts also fail this check.

#### `duplicate-message`: keep one row per identity in each file

```jsonl title="Before: translations/fr/manual.jsonl"
["Save", "Enregistrer"]
["Save", "Sauvegarder"]
```

```jsonl title="After: translations/fr/manual.jsonl"
["Save", "Enregistrer"]
```

Choose the intended translation. The same identity may exist once in `manual.jsonl` and once in `auto.jsonl`; those separate layers are valid. Duplicate metadata rows are also errors.

#### `unknown-source`: align authoring rows with metadata

With only `Save` in metadata, this authoring row has no known source identity:

```json title="Metadata: translations/meta.jsonl"
["Save", { "notes": [] }]
```

```json title="Before: translations/fr/manual.jsonl"
["Save changes", "Enregistrer les modifications"]
```

If `Save changes` is now in your source code, run `extract` to synchronize metadata and authoring files. If the authoring row was edited accidentally, restore the exact source text:

```json title="After: translations/fr/manual.jsonl"
["Save", "Enregistrer"]
```

Context is part of the identity too. Do not rename source text or context only in a translation file.

#### `translation-structure`: preserve the ICU contract

A translation must retain the values and controls that the application supplies. These rows show different ways a translation can break that contract:

```jsonl title="Before: translations/fr/manual.jsonl"
["Hello {name}", "Bonjour"]
["Read <link>the guide</link>", "Lire le guide"]
["Total: {n, number}", "Total : {n}"]
["Ships {day, date, short}", "Livraison {day, date, long}"]
["{role, select, admin {Admin} other {Member}}", "{role, select, owner {Admin} other {Membre}}"]
["{n, plural, offset:1 =0 {Nobody} one {You and one guest} other {You and # guests}}", "{n, plural, one {Un invité} other {# invités}}"]
["{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}", "{n, plural, one {#er} other {#e}}"]
```

Keep the argument names, tags, formatting styles, select keys, plural offset, exact-number cases, and cardinal/ordinal type:

```jsonl title="After: translations/fr/manual.jsonl"
["Hello {name}", "Bonjour {name}"]
["Read <link>the guide</link>", "Lire <link>le guide</link>"]
["Total: {n, number}", "Total : {n, number}"]
["Ships {day, date, short}", "Livraison {day, date, short}"]
["{role, select, admin {Admin} other {Member}}", "{role, select, admin {Admin} other {Membre}}"]
["{n, plural, offset:1 =0 {Nobody} one {You and one guest} other {You and # guests}}", "{n, plural, offset:1 =0 {Personne} one {Vous et un invité} other {Vous et # invités}}"]
["{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}", "{n, selectordinal, one {#er} other {#e}}"]
```

The last corrected row uses different plural categories for French, which is allowed. Word order can change too: `Hello {name}` → `{name}, bonjour` preserves the contract. Adding an argument that the source does not have also fails this check.

### Project rules

| Code                                    | Severity                                  | What it catches                                                                          |
| --------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| `forbidden-message` or your rule's `id` | Warning by default; configurable as error | A source matches a configured forbidden-message rule. No terms are forbidden by default. |
| `forbidden-rule-error`                  | Error                                     | A forbidden-message callback throws or returns an invalid result.                        |
| `parameter-check-error`                 | Error                                     | A parameter-check skip callback throws or does not return a synchronous boolean.         |

Configure `lint.forbiddenMessages` for project wording rules and `lint.parameterChecks` to enable or skip checks for `msg`, `jsx`, `text`, and `translation`. See [lint configuration and custom rules](./overview#read-only-lint-checks) for complete examples. Disabling parameter checks leaves extraction, ICU syntax, catalog validity, forbidden-message rules, and coverage checks enabled.

#### `forbidden-message`: enforce project wording rules

Add your own terms or predicates; Fluentic does not ship a forbidden-word list.

```ts title="Inside defineConfig"
lint: {
  forbiddenMessages: {
    id: 'old-brand',
    match: 'contains',
    terms: 'OldBrand',
    severity: 'error',
    message: 'Use the current product name.',
  },
},
```

```tsx title="Before: reports old-brand"
t.text('Welcome to OldBrand');
```

```tsx title="After"
t.text('Welcome to Fluentic');
```

Without `id`, the code is `forbidden-message`. Without `severity`, a match is a warning.

#### `forbidden-rule-error`: return diagnostic text from wording rules

A forbidden-message callback returns a diagnostic string, an array of diagnostic strings, or `undefined`. A boolean is invalid:

```ts title="Before: inside defineConfig"
lint: {
  forbiddenMessages: (message) => message.includes('internal-only'),
},
```

```ts title="After: inside defineConfig"
lint: {
  forbiddenMessages: (message) =>
    message.includes('internal-only') ? 'Remove internal wording.' : undefined,
},
```

Thrown exceptions also produce `forbidden-rule-error`. Async forbidden-message callbacks are supported.

#### `parameter-check-error`: return a synchronous boolean from skip rules

Unlike forbidden-message callbacks, a parameter-check skip predicate must return `true` to skip or `false` to check. An async function returns a promise, which is invalid here:

```ts title="Before: inside defineConfig"
lint: {
  parameterChecks: {
    jsx: { skip: async ({ message }) => message.startsWith('Legacy:') },
  },
},
```

```ts title="After: inside defineConfig"
lint: {
  parameterChecks: {
    jsx: { skip: ({ message }) => message.startsWith('Legacy:') },
  },
},
```

Thrown exceptions and other non-boolean results produce the same diagnostic. Other checks continue running.

## Try the examples

From a checkout of the repository, install dependencies and run `pnpm build:packages`, then:

```sh
pnpm --filter @example/hint hint --strict
pnpm --filter @example/hint hint:warnings
pnpm --filter @example/hint hint:errors
pnpm --filter @example/hint hint:catalogs
pnpm --filter @example/hint test
```

These repository scripts use the `hint` alias for `lint`. The clean example passes with eight translated French messages. The other fixtures demonstrate source warnings, source errors, and catalog errors. Add `--strict` to the warnings command to see a failing CI exit status.

## Limits

Lint checks statically resolvable messages and inline params/schema objects. Dynamic objects, spreads, computed keys, descriptor rendering, and callbacks are not fully validated. Keep TypeScript and runtime tests in your workflow. ICU structure comparison uses sets; it does not check every repeated-placeholder count or change in nesting. Lint does not assess translation quality or validate generated merged catalogs.

Programmatic callers use `await lint(config, reporter?)` to get diagnostics, counts, and coverage. Findings are returned without throwing, but configuration, source-root, and file-discovery failures can still throw.
