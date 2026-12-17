# @fluentic/i18n-web

## 0.1.0-beta.18

No new adapter package. The published version remains `0.1.0-beta.8`.

## 0.1.0-beta.17

No new adapter package. The published version remains `0.1.0-beta.8`.

## 0.1.0-beta.16

No new adapter package. The published version remains `0.1.0-beta.8`.

## 0.1.0-beta.15

No new adapter package. The published version remains `0.1.0-beta.8`.

## 0.1.0-beta.14

No new adapter package. The published version remains `0.1.0-beta.8`.

## 0.1.0-beta.12

### Patch Changes

- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.12

## 0.1.0-beta.11

### Patch Changes

- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.11

## 0.1.0-beta.10

### Patch Changes

- @fluentic/i18n@0.1.0-beta.10

## 0.1.0-beta.9

### Patch Changes

- @fluentic/i18n@0.1.0-beta.9

## 0.1.0-beta.8

Released alongside the core runtime at `0.1.0-beta.8`.

## 0.1.0-beta.7

### Patch Changes

- @fluentic/i18n@0.1.0-beta.7

## 0.1.0-beta.6

### Patch Changes

- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.6

## 0.1.0-beta.5

### Patch Changes

- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.5

## 0.1.0-beta.4

### Patch Changes

- @fluentic/i18n@0.1.0-beta.4

## 0.1.0-beta.3

### Patch Changes

- @fluentic/i18n@0.1.0-beta.3

## 0.1.0-beta.2

### Additional beta.2 changes

- Add `storageMode: 'last' | 'all'` to `createTranslationCacheLoader`, defaulting to `all`. Last mode retains the selected language without letting fallback or superseded requests replace it.

### Patch Changes

- Add `createTranslationCacheLoader`, which persists loader results per language, invalidates them with the CLI-generated hash manifest, and exposes `remove(languageId)` and `clear()` controls.
- Keep corrupt, unavailable, or quota-limited local storage from breaking translation loading.
- Publish built TypeScript declarations and require the beta.2 core runtime.

## 0.1.0-beta.1

### Minor Changes

- Publish the first public beta of the React web bindings with language persistence and React integration.

### Patch Changes

- Updated dependencies
  - @fluentic/i18n@0.1.0-beta.1
