# @fluentic/i18n-cli

## 0.1.0-beta.18

### Patch Changes

- Add opt-in `sourceContext` for DeepL and custom translators. Collect each static message occurrence with its own location, notes and UI context. Compose deduplicated hints locally and expose optional source views to custom translators. Preserve notes from repeated calls in a single file.

  Use `.note(text, { exclusive: true })` to retain all chained notes and suppress inferred hints for that occurrence. Export text or structured hints in JSON, CSV, XLIFF, PO and handoff, or read them from a custom converter. Imports ignore generated hints.

- Select the export layer with `--from merged|manual|auto` and filter each locale with `--include all|missing|translated`. Handoff defaults to missing messages and includes existing translations in `context.json` for review when selected.

- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.18

## 0.1.0-beta.17

### Patch Changes

- Add `fixPlaceholders` to rejoin displaced braces and trim whitespace inside verified XML placeholder examples. DeepL enables it by default. Set `fixPlaceholders: false` on DeepL to disable it, or enable `xml.fixPlaceholders` on a custom translator.

The CLI continues to use `@fluentic/i18n-compiler@0.1.0-beta.14`.

## 0.1.0-beta.16

### Patch Changes

- Use `{arg0}` in place of the temporary `{0}` example that DeepL can omit when translating into Croatian. Original ICU argument names and validation are unchanged.

  Set `context` on `defineTranslator` to provide a shared hint or derive one per source message. The CLI batches matching hints together and DeepL receives the hint separately from the translated text.

The CLI continues to use `@fluentic/i18n-compiler@0.1.0-beta.14`.

## 0.1.0-beta.15

### Patch Changes

- Imports now write to `auto.jsonl` by default for all converters, including handoff. Use `--to manual` or set `import: { to: 'manual' }` in `defineConfig` to preserve the previous behavior. An explicit `--to auto` or `--to manual` overrides the project setting.

  Set `export.plural` to configure plural templates across formats. CLI flags and converter settings override this default. Projects that omit it continue to use `translation.plural`.

  Use `move --to auto` or `move --to manual` to consolidate translations across all target languages. When both files contain different text, the manual text is kept. Both files retain their keys and the source values are cleared.

  Sort catalog entries consistently by context and source during extraction, translation checkpoints, imports, moves, and merges.

The CLI continues to use `@fluentic/i18n-compiler@0.1.0-beta.14`.

## 0.1.0-beta.14

### Patch Changes

- Accept plain strings in `lint.forbiddenMessages` as case-sensitive exact matches. Term-based rules in `forbiddenMessages` and `parameterChecks.skip` now default to `match: 'exact'`.
- Run source checks during `extract` and `update` when `lint` is configured. Errors stop catalog synchronization and translation. Use `--no-lint` to skip these checks or `--strict` to fail on warnings too.
- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.14

## 0.1.0-beta.12

### Patch Changes

- Support `i18n-ignore-line`, `i18n-ignore-next-line`, and `i18n-ignore-file` comments in lint and hint. Report unused suppressions and malformed code lists without changing message extraction.
- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.12

## 0.1.0-beta.11

### Patch Changes

- Add the optional `@fluentic/i18n/matcher` entry point for matching external strings to bound message descriptors. Teach hint to check matcher captures and allow inferred string parameters.
- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.11

## 0.1.0-beta.10

### Patch Changes

- Protect nested ICU messages during automatic translation and validate results before saving. Replace the translator's top-level `tag` flag with `xml`. Use `xml: true` for numbered placeholders, `xml: false` for literal text chunks, or `xml: { enabled: false, icu: createRawIcuConverter() }` for raw messages. Configure `xml.tag` and `xml.icu` with shared XML converters from `@fluentic/i18n-cli/utils`. DeepL uses the contextual converter. Expand cardinal and ordinal branches for the target language and give contextual translators locale-specific sample counts. Preview and restore messages with `prepareXmlMessage` and `prepareXmlDocument`.
- Warn on string-valued local object lookups in hint and extract while preserving descriptor maps. Avoid false dynamic-message warnings from global undefined fallbacks, inspect logical fallbacks, and invalidate cached extraction diagnostics.
- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.10

## 0.1.0-beta.9

### Patch Changes

- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.9

## 0.1.0-beta.8

### Minor Changes

- Add `force: true` to `filterTranslator` to bypass a provider’s support check after the target passes its allow and deny rules.

### Patch Changes

- Add `hint` as an alias for `lint`. Both lint and extraction report single-placeholder messages and recognizable dynamic strings that cannot be extracted. Cached extraction runs replay those warnings.
- Follow same-file static strings and callable child contexts when extracting or checking messages.
- Refresh DeepL and Google Cloud Translation Basic language support. Both providers accept `extraSupportedLanguages`. DeepL also accepts `enableBetaLanguages` for beta entries in the bundled snapshot.
- Update the compiler dependency to `0.1.0-beta.8`.

## 0.1.0-beta.7

### Patch Changes

- Show translated and saved message counts, elapsed time, and active requests during translation. Add opt-in request concurrency with a `--concurrency` override for `translate` and `update` and checkpoint complete messages so interrupted runs can resume.

## 0.1.0-beta.6

### Minor Changes

- Choose providers once per automatic translation run with `getTranslator({ env })`. Export `applyTranslator(translator, request)` to invoke a callback or a provider object.

### Patch Changes

- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.6

## 0.1.0-beta.5

### Patch Changes

- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.5

## 0.1.0-beta.4

### Minor Changes

- Add read-only `fluentic-i18n lint` checks for source parameters, ICU translation contracts, authoring catalogs, extraction drift, and coverage, with optional strict warning failures and project-specific forbidden-message rules. Add `lint.parameterChecks` to toggle parameter and schema diagnostics globally or per method/translation layer, with per-message skip match rules and predicates, and `lint.forbiddenMessages` for exact, substring, or custom callback checks. Expose structured lint results for tooling and reuse source analysis and handoff validation.

### Patch Changes

- Emit explicit relative declaration imports so TypeScript NodeNext consumers can resolve public exports and infer lint callback arguments.

- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.4

## 0.1.0-beta.3

### Patch Changes

- Updated dependencies
  - @fluentic/i18n-compiler@0.1.0-beta.3

## 0.1.0-beta.2

### Additional beta.2 changes

- Polish all command and converter logs with colored status tags, aligned summaries, elapsed times, relative paths, nested stages, and opt-in `--verbose` file/message details. Support `--no-color`, `NO_COLOR`, and `FORCE_COLOR`. Keep config flush left and separate completion lines with a blank line.
- End each CLI invocation with exactly one blank line on success, help, or failure. Align INFO and diagnostic text with detail values, and show provider errors as structured step/language/provider/status/reason/action rows.
- Keep next steps inside command summaries, omit unnecessary merge hints, report translation progress before provider requests, and group identical-source warnings with verbose key details. Format usage errors consistently and shorten diagnostic paths.
- Show handoff locale counts and clean copyable guide/repair blocks. Describe skipped extraction files as files with no translatable messages.

- Name the coding-agent exchange format `handoff`, including converter registration, CLI commands, default directory, and manifest format.

- Add built-in JSON, CSV, XLIFF, and LLM handoff exchange workflows, custom exchange folders, and validated imports. Refresh handoff inputs without discarding agent output.
- Add `filterTranslator` language allow/deny rules. Export provider factories from `/translators` and built-in converter objects from `/converters`; keep shared types and helpers at the root. Remove the `googleTranslate` and `deeplTranslate` aliases.
- Report readable errors and useful outcomes across all CLI commands, including extraction cache statistics, translation and catalog counts, config validation, provider troubleshooting, and opt-in `--debug` details.

### Patch Changes

- Add disposable per-file extraction caching and deterministic per-language manifests hashed from final runtime catalog rows, including compiler-option changes.
- Generate JSONL, JSON, CJS, and MJS catalogs from the same reviewed translation layers.
- Use the standalone compiler package for compact catalogs and emit built TypeScript declarations.

## 0.1.0-beta.1

### Minor Changes

- Publish the first public beta of the Fluentic extraction, translation, merge, export, and conflict-recovery CLI.
- Generate JSONL, JSON, CJS, or MJS runtime catalogs, including compiled catalogs.
- Add ordered translator fallbacks with per-language-pair support checks.

### Patch Changes

- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.1
