# Fluentic i18n 0.1.0-beta.8

Prepared December 5, 2026 for the npm `beta` channel. The release includes core, CLI, compiler, Next.js, React Native, and web at `0.1.0-beta.8`.

## Check messages before release

Run `fluentic-i18n hint --strict` in CI to check source messages and catalogs. `hint` is an alias for `lint`. Both lint and extraction now warn on a message containing a single bare placeholder and on recognizable dynamic strings that extraction must skip. Diagnostics include the file, line, and column. Cached extraction runs replay the warnings. Run `pnpm --filter @example/hint test` in the repository for examples of clean messages, source errors, and catalog drift.

## Reuse a context within a file

A scoped translator accepts a child context directly. In the following example, extraction records `Save` under `settings.profile` with its translator note. The runtime, compiler, and hint command follow the same chain.

```ts
const section = 'settings';
const child = 'profile';
const settings = t.context(section);
const save = settings(child).note('Button label').msg('Save');
```

Same-file string aliases, concatenations, and template substitutions can supply static values.

## Choose translation providers explicitly

DeepL and Google Cloud Translation Basic use language lists bundled with the CLI, including Croatian and Irish. Add known source or target codes per instance with `extraSupportedLanguages`. DeepL also accepts `enableBetaLanguages` for beta entries in the bundled snapshot. The current snapshot contains zero beta-only entries.

Use `filterTranslator(provider, { allow: ['hr'], force: true })` to bypass that provider’s support check for matching targets. Deny rules take precedence.

## Upgrading from npm beta.6

This release also includes the CLI changes prepared in Git beta.7. `translate` and `update` report translated and saved message counts, checkpoint completed translations, and accept `--concurrency`. Rerun an interrupted translation to resume from the last checkpoint.

The [publication plan](plan.json) lists all six packages. [SHA256SUMS](SHA256SUMS) records the exact archives prepared for publication.
