---
title: Import and export translations
sidebar_label: Import & export
---

# Import and export translations

Exchange formats move readable translations between Fluentic and external tools. Built-in `json`, `csv`, `xliff`, `po`, and `handoff` formats work without `config.converter`. Runtime catalog generation (`catalogFormat`) and automatic translation providers (`translator`) remain separate application configuration.

## Quick export and import

```sh
pnpm exec fluentic-i18n extract
pnpm exec fluentic-i18n export json --output ./translations-review
# Edit translations-review/fr/messages.json (and the other target locales).
pnpm exec fluentic-i18n import json --input ./translations-review
pnpm exec fluentic-i18n merge
```

Replace `json` with `csv` or `xliff` for the other formats. The folder options work with built-ins and configured converters. The CLI prints the absolute exchange folder on every export/import, annotating it with `(default)` when no option was supplied. The default is `<output>/<dirs.exports>/<converter>`, normally `i18n/data/exports/<converter>`. Relative folder options resolve from the working directory.

| Name      | File inside each locale folder     | Exchange structure                                                                            |
| --------- | ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `json`    | `fr/messages.json`                 | Array of readable records with source, context, translation, ID, notes, and optional metadata |
| `csv`     | `fr/messages.csv`                  | `context,source,translation` columns; empty context means no context                          |
| `xliff`   | `fr/messages.xlf`                  | XLIFF 1.2 with source/target text, notes, and a Fluentic context group                        |
| `po`      | `fr/messages.po`                   | UTF-8 gettext entries with ICU syntax inside each message                                     |
| `handoff` | `input/fr.json` → `output/fr.json` | Missing by default, short keys, shared manifest and optional context                          |

Add `--source-context` to an export for optional translation hints. Imports ignore them. See [Source context](./source-context) for sharing structured usage details with an agent or excluding individual calls.

The PO converter supports UTF-8 `msgctxt`, `msgid` and `msgstr` with JSON-compatible quoted strings and continuations. It emits extracted comments for notes, templates and optional source context. Keep ICU plurals in the message. Resolve fuzzy entries before importing. Native gettext plural entries require a custom converter.

Imports write to `auto.jsonl` by default. Set `import: { to: 'manual' }` in `defineConfig` to use `manual.jsonl` for all formats, including handoff and custom converters. Pass `--to auto` or `--to manual` to override that choice for one import. The other file stays unchanged. When both files have a translation, `merge` uses the manual text.

```sh
fluentic-i18n import json --to manual
fluentic-i18n import handoff --to auto
```

By default, JSON, CSV, PO and XLIFF export all current source messages with their effective manual/automatic translations, including empty values for missing translations. Import expects exactly the corresponding file in each configured locale folder. Edit only translation values, the CSV translation column, or XLIFF targets. Source and context identify a message; changing them can make the import invalid. Rows may be omitted for a partial import. An empty translation explicitly clears that entry in the selected file. Source notes and metadata remain owned by the app's source catalog.

CSV follows [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180), including quoted commas, quotes, and multiline text; import also accepts a UTF-8 BOM, LF newlines, and reordered columns. XLIFF uses the [1.2 namespace and structure](https://docs.oasis-open.org/xliff/v1.2/os/xliff-core.html). This built-in supports the exported single-file, flat `trans-unit` layout with plain text or CDATA in source/target. Rich-text message tags are XML-escaped text. XLIFF 2.x, grouped units, inline XML codes, DTDs, and entity declarations require a custom converter; unsupported structures produce errors rather than flattening message content.

Imports validate every locale before writing to the selected layer. Malformed files, duplicate messages, unknown source/context pairs, and unsafe paths fail without changing translation layers. These general exchange formats do not perform the handoff's snapshot and ICU contract checks. Export overwrites its own files; keep reviewed edits elsewhere before re-exporting. Import does not extract or merge automatically.

## Select messages for export

`--from` chooses the translation layer. The default `merged` uses the manual translation when present and falls back to the automatic translation. Use `manual` or `auto` to read just that layer.

`--include` filters each locale after choosing the layer. Use `all` for every source message, `missing` for messages without a translation in that layer, or `translated` for messages with one. The default is `all` except for handoff, which defaults to `missing`.

```sh
# Review automatic translations even where a manual override exists.
fluentic-i18n export csv --from auto --include translated

# Fill manual gaps, including messages that already have an automatic translation.
fluentic-i18n export handoff --from manual --include missing
# After the agent finishes, save the results as manual translations.
fluentic-i18n import handoff --to manual
```

Import chooses its destination independently. It defaults to `auto`. Omitted messages keep their existing translations.

Each option resolves independently. Command flags or programmatic export options take precedence over converter settings, then project defaults, then format defaults. Custom converters receive the resolved `from` and `include` alongside the filtered `items`.

```ts
import { defineConfig } from '@fluentic/i18n-cli';
import { createCsvConverter } from '@fluentic/i18n-cli/converters';

export default defineConfig({
  // ...project settings
  export: { from: 'merged', include: 'missing' },
  converter: createCsvConverter({ from: 'auto', include: 'translated' }),
});
```

## Translate with a coding agent

Use the built-in `handoff` workflow without configuring a translator or converter:

```sh
pnpm exec fluentic-i18n extract
pnpm exec fluentic-i18n export handoff --output ./translation-handoff
# Paste the printed prompt into a coding agent; wait for it to write all output files.
pnpm exec fluentic-i18n import handoff --input ./translation-handoff
pnpm exec fluentic-i18n merge
```

By default, export writes missing messages as minimal `input/<locale>.json` dictionaries. For example, `{"m0":"Pay {amount}"}` becomes `{"m0":"Payer {amount}"}` in `output/fr.json`. The agent preserves every key and writes all matching locale files. A shared optional `context.json` contains message context, notes, metadata and locale-specific plural templates. When reviewing existing translations, `input/` still contains the source text. Each selected translation appears in `context.json` under `[key].translations[languageId]`. Import checks the selection recorded in the manifest and accepts earlier missing-only manifests. `manifest.json` records source identities and snapshots for the importer; the agent leaves it untouched.

The CLI prints a ready-to-copy guide with absolute folder paths and JSON/ICU rules. Import validates the complete batch before writing any translations, including duplicate keys, missing/extra files and keys, nonempty string values, ICU syntax, placeholders, tags, and formatting contracts. Locale-specific plural categories are allowed. Identical source and translated text produces a warning, since names may legitimately stay unchanged. Structural validation cannot judge translation quality.

On output errors, import prints a correction prompt with file/key diagnostics. Paste it back into the agent and rerun import after correction. If source messages or translation layers changed, run `extract` and export a fresh handoff instead. Every export replaces `input/` with the selected entries and refreshes the manifest and optional context. Existing `output/` files are preserved for the agent to reuse and update. Matching source identities retain their short keys; retired keys are never reused for different messages. The agent must reconcile output with the current input, removing obsolete keys/files before import. When no messages match, export leaves `input/` empty, preserves output, and reports no work. Reuse the same handoff folder for later exports. Without folder options, both commands use `<output>/<dirs.exports>/handoff`, normally `i18n/data/exports/handoff`. Imports stage all writes and use per-file atomic replacement with rollback on write failure; avoid concurrent catalog writers during import. Run `merge` separately after a successful import.

## Plural templates

Set `export.plural` in `defineConfig` to control plural templates across all formats. It accepts a boolean or a plural options object. When omitted, exports use `translation.plural`. Set `plural` on a converter to override the project default for that format. A command-line `--plural` or `--no-plural` flag takes precedence for one export. The programmatic equivalent is `exportTranslations(config, 'csv', undefined, { plural: false })`. Each override replaces the whole plural setting. With no setting, adaptation is enabled.

When a target needs different plural branches, the CLI adds a translation template alongside the unchanged source and translation. JSON and custom converters receive `item.template`, CSV gets a `template` column, XLIFF gets a note marked `from="fluentic-template"`, and handoff adds `templates[languageId]` to the message in `context.json`. These are suggestions in the source language. Edit the translation field or handoff output. Built-in importers ignore template text.

For example, exporting `{n, plural, one {# item} other {# items}}` from English to Croatian produces the template `{n, plural, one {# item} few {# items} other {# items}}`. The shared `adaptIcuPlurals(source, { sourceLanguageId: 'en', targetLanguageId: 'hr' })` helper is available from `@fluentic/i18n-cli/utils`.

## Override a built-in or add a converter

When upgrading from beta.9, rename `convert` to `converter` and replace imports such as `jsonConverter` with calls such as `createJsonConverter()`.

The CLI registers all four formats automatically. To change their settings, pass one converter or an array to `defineConfig`.

```ts
import { defineConfig } from '@fluentic/i18n-cli';
import {
  createCsvConverter,
  createHandoffConverter,
  createJsonConverter,
  createXliffConverter,
} from '@fluentic/i18n-cli/converters';

export default defineConfig({
  languages: { source: 'en', targets: ['hr', 'fr'] },
  export: { plural: true },
  import: { to: 'auto' },
  converter: [
    createCsvConverter({ plural: false }),
    createXliffConverter({ plural: { expand: false } }),
    createJsonConverter(),
    createHandoffConverter(),
  ],
});
```

A configured name replaces the entire built-in. Duplicate configured names are rejected. Missing callbacks cause that operation to fail. The handoff factory configures the built-in folder workflow. A custom record converter named `handoff` replaces the workflow.

This example explicitly overrides `json`. It is optional: remove `converter: json` to use the built-in again.

```ts title="i18n.config.ts"
import { defineConfig, defineConverter, type TranslationRecord } from '@fluentic/i18n-cli';

const json = defineConverter({
  plural: false,
  name: 'json',
  export: ({ items }) => ({
    files: [{ path: 'messages.json', content: JSON.stringify(items, null, 2) }],
  }),
  import: ({ files }) => {
    const file = files.find((item) => item.path === 'messages.json');
    if (!file) return [];
    const text = typeof file.content === 'string'
      ? file.content
      : new TextDecoder().decode(file.content);
    const records: unknown = JSON.parse(text);
    if (!Array.isArray(records)) throw new Error('Expected a record array');
    for (const record of records) {
      if (
        typeof record?.id !== 'string' || typeof record?.source !== 'string' ||
        typeof record?.translation !== 'string' ||
        !(record?.context === null || typeof record?.context === 'string') ||
        !Array.isArray(record?.notes) ||
        !record.notes.every((note: unknown) => typeof note === 'string')
      ) {
        throw new Error('Invalid translation record');
      }
    }
    return records as TranslationRecord[];
  },
});

export default defineConfig({
  languages: { source: 'en', targets: ['fr'] },
  files: { includes: ['src/**/*.{ts,tsx}'] },
  converter: json,
});
```

Run this workflow without an automatic provider:

```sh
pnpm exec fluentic-i18n extract
pnpm exec fluentic-i18n merge
pnpm exec fluentic-i18n export json
# Edit the translation fields in the exported messages.json.
pnpm exec fluentic-i18n import json
pnpm exec fluentic-i18n merge
```

The French exchange file is `i18n/data/exports/json/fr/messages.json`. Import reads files recursively from each language's converter folder and replaces records with matching IDs in the selected layer, including empty translations. Review imported files before merging. Import does not merge or extract automatically. Export reconstructs readable records directly from the automatic and manual translation layers. Run `extract` first when source files changed.

## Support additional formats

For a vendor format, or a different JSON/CSV/XLIFF layout, implement or override a named converter. Keep a stable mapping to the generated record IDs, including context; source text alone may be ambiguous.

An export callback receives `{ sourceLanguageId, languageId, items }` and returns `{ files: [{ path, content }] }`. Paths must stay inside the converter's language directory. Export overwrites files it returns and leaves other files in that directory in place. Since import reads the directory recursively, remove obsolete exchange files before importing if your converter would otherwise read them. An import callback receives `{ sourceLanguageId, languageId, files }`, where contents may be strings or bytes.

Return valid translation records for known source/context pairs on import. The importer retains current source notes and metadata. Don't regenerate IDs from translated text, and don't edit `merged.jsonl` directly. Re-export after merging if you need a fresh exchange file.

See [CLI commands](./overview#other-commands) for extraction and merging, and [runtime loaders](../runtime/loading) for publishing the generated JSONL.

Programmatic callers can pass a fourth argument: `exportTranslations(config, 'csv', reporter, { directory: './review' })` or `importTranslations(config, 'csv', reporter, { directory: './review' })`. They use the same override resolution and path diagnostics as the CLI.
