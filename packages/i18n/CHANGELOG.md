# @fluentic/i18n

## 0.1.0-beta.18

### Patch Changes

- Accept `.note(text, { exclusive: true })` to keep all chained notes while suppressing inferred translation context for that occurrence. The message identity and rendered text stay the same.

## 0.1.0-beta.17

No new core package. The published version remains `0.1.0-beta.12`.

## 0.1.0-beta.16

No new core package. The published version remains `0.1.0-beta.12`.

## 0.1.0-beta.15

No new core package. The published version remains `0.1.0-beta.12`.

## 0.1.0-beta.14

No new core package. The published version remains `0.1.0-beta.12`.

## 0.1.0-beta.12

### Patch Changes

- Support ICU apostrophe quoting for literal braces and apostrophes in matcher patterns, including compiled descriptors and source hints.

## 0.1.0-beta.11

### Minor Changes

- Add the optional `@fluentic/i18n/matcher` entry point for matching external strings to bound message descriptors. Teach hint to check matcher captures and allow inferred string parameters.

## 0.1.0-beta.10

## 0.1.0-beta.9

## 0.1.0-beta.8

### Minor Changes

- Call a scoped translator with a child name to append a context segment. For example, `t.context('settings')('profile').msg('Save')` creates a message in `settings.profile`.

## 0.1.0-beta.7

## 0.1.0-beta.6

### Patch Changes

- Accept JSX elements directly in `t.jsx()` parameters. ICU arguments insert elements as supplied, and ICU tags wrap their translated children in the element. Use `t.jsx` as a descriptor schema marker to accept elements, strings, or numbers in `t.jsx()` and strings or numbers in `t.text()` and descriptor bindings.

## 0.1.0-beta.5

### Minor Changes

- Add `t.msg(descriptor, params)` to bind typed values without rendering. Bound descriptors preserve message identity, support deferred callbacks and nested messages, and render without repeating params. Recognize descriptor binding in compilation, extraction, and source linting.
- Make message descriptors opaque using unique-symbol type markers and internal symbol-keyed runtime data. Preserve schema inference, deferred bindings, cloning, and descriptor guards without exposing runtime fields or factory markers.
- Add `t.msg` as an explicit schema marker requiring a message descriptor or a callback returning one. Keep `String` fields restricted to external strings and string callbacks, with matching runtime validation and source linting.

### Patch Changes

- Restore editor suggestions for message descriptor parameters in `t.jsx` and `t.text`, including compiled renderers, while preserving required parameter validation.
- Place descriptor JSX overloads before callback overloads in both runtimes. Preserve empty-result types for nullish `t.params` inputs, require nested descriptor schema values to have their required params bound, and snapshot schemas so caller mutations cannot change descriptor validation.

## 0.1.0-beta.4

## 0.1.0-beta.3

## 0.1.0-beta.2

### Additional beta.2 changes

- Notify loader lifecycle hooks after successful language selections so persistent caches can track selected languages.

### Patch Changes

- Add `t.jsx(() => element)` as a fine-grained React boundary that refreshes one element's translated string props without rerendering its parent component.
- Move server snapshot transfer out of the SPA manager and into the explicit `@fluentic/i18n/hydration` entry point.
- Harden lazy catalog loading, compiled catalog validation, locale fallback, and concurrent language switching.
- Generate and publish declaration files from TypeScript 7 instead of exposing package source files as types.

## 0.1.0-beta.1

### Minor Changes

- Publish the first public beta of the typed Fluentic i18n runtime and React bindings.
- Add optional build-time ICU compilation for Babel, Vite, Rollup, esbuild, and webpack.
- Load JSONL or array catalogs in compiled and uncompiled formats, with locale fallback and deterministic message hashing.
- Add isolated managers, reactive language state, rich-message rendering, and configurable JSX line breaks.
