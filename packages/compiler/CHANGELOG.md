# @fluentic/i18n-compiler

## 0.1.0-beta.18

### Patch Changes

- Add `collectMessageUsages` for source locations, scopes, UI labels and related messages. Keep chained notes, honor exclusive notes and combine notes for repeated messages.
- Update `@fluentic/i18n` to `0.1.0-beta.18`.

## 0.1.0-beta.17

No new compiler package. The published version remains `0.1.0-beta.14`.

## 0.1.0-beta.16

No new compiler package. The published version remains `0.1.0-beta.14`.

## 0.1.0-beta.15

No new compiler package. The published version remains `0.1.0-beta.14`.

## 0.1.0-beta.14

### Patch Changes

- Default term-based matching rules to `match: 'exact'`. The compiler continues to use `@fluentic/i18n@0.1.0-beta.12`.

## 0.1.0-beta.12

### Patch Changes

- Support `i18n-ignore-line`, `i18n-ignore-next-line`, and `i18n-ignore-file` comments in lint and hint. Report unused suppressions and malformed code lists without changing message extraction.
- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.12

## 0.1.0-beta.11

### Minor Changes

- Add the optional `@fluentic/i18n/matcher` entry point for matching external strings to bound message descriptors. Teach hint to check matcher captures and allow inferred string parameters.

### Patch Changes

- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.11

## 0.1.0-beta.10

### Patch Changes

- Warn on string-valued local object lookups in hint and extract while preserving descriptor maps. Avoid false dynamic-message warnings from global undefined fallbacks, inspect logical fallbacks, and invalidate cached extraction diagnostics.
  - @fluentic/i18n@0.1.0-beta.10

## 0.1.0-beta.9

### Patch Changes

- Compile and extract direct conditional message branches in t.msg, t.text, and t.jsx. Resolve same-file static strings only at call sites, preserve unresolved branches and descriptor references, and lint shared parameters across branches.
  - @fluentic/i18n@0.1.0-beta.9

## 0.1.0-beta.8

### Minor Changes

- Compile nested contexts written as `scope(child)` and resolve same-file string aliases, concatenations, and static template substitutions.

### Patch Changes

- Report single-placeholder messages and recognizable dynamic source strings during lint and extraction.
- Update the core dependency to `0.1.0-beta.8`.

## 0.1.0-beta.7

### Patch Changes

- @fluentic/i18n@0.1.0-beta.7

## 0.1.0-beta.6

### Patch Changes

- Accept JSX elements directly in `t.jsx()` parameters. ICU arguments insert elements as supplied, and ICU tags wrap their translated children in the element. Use `t.jsx` as a descriptor schema marker to accept elements, strings, or numbers in `t.jsx()` and strings or numbers in `t.text()` and descriptor bindings.
- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.6

## 0.1.0-beta.5

### Minor Changes

- Add `t.msg(descriptor, params)` to bind typed values without rendering. Bound descriptors preserve message identity, support deferred callbacks and nested messages, and render without repeating params. Recognize descriptor binding in compilation, extraction, and source linting.
- Add `t.msg` as an explicit schema marker requiring a message descriptor or a callback returning one. Keep `String` fields restricted to external strings and string callbacks, with matching runtime validation and source linting.

### Patch Changes

- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.5

## 0.1.0-beta.4

### Minor Changes

- Add read-only `fluentic-i18n lint` checks for source parameters, ICU translation contracts, authoring catalogs, extraction drift, and coverage, with optional strict warning failures and project-specific forbidden-message rules. Add `lint.parameterChecks` to toggle parameter and schema diagnostics globally or per method/translation layer, with per-message skip match rules and predicates, and `lint.forbiddenMessages` for exact, substring, or custom callback checks. Expose structured lint results for tooling and reuse source analysis and handoff validation.

### Patch Changes

- Emit explicit relative declaration imports so TypeScript NodeNext consumers can resolve public exports and infer lint callback arguments.

- @fluentic/i18n@0.1.0-beta.4

## 0.1.0-beta.3

### Minor Changes

- Add shared file and package filtering across compiler adapters, including include/exclude globs and regular expressions, includePackages/excludePackages with exact nested package ownership, and a native Vite transform hook prefilter. Preserve includeDependencies support and reload shared filters when watched config changes.

### Patch Changes

- @fluentic/i18n@0.1.0-beta.3

## 0.1.0-beta.2

### Patch Changes

- Preserve `t.jsx()` reactive element callbacks while extracting and compiling their nested message calls normally.
- Move all source transforms and Babel, Vite, Rollup, esbuild, webpack, and Next.js integrations into the standalone compiler package.
- Share compiled hash options consistently across CLI and bundler integrations.
- Generate package declarations directly with TypeScript 7.

## 0.1.0-beta.1

### Minor Changes

- Publish the build-time compiler and Babel, Vite, Rollup, esbuild, webpack, and Next.js integrations.
