# Fluentic i18n 0.1.0-beta.14

## Source checks during extraction

If your project defines `lint`, even as `lint: {}`, `extract` and `update` now check source messages automatically. Errors stop the command before it changes catalogs or calls translation providers. Warnings let the command continue.

- Use `--strict` to enable source checks and fail on warnings.
- Use `--no-lint` to skip configured checks for one run. Basic extraction warnings and errors still apply.
- Run `lint` separately for catalog drift, translation structure, and coverage.

Projects that omit `lint` keep their existing extraction behavior by default. See [source checks during extraction](../../docs/docs/cli/lint.md#source-checks-during-extraction).

## Simpler matching rules

Use a string in `lint.forbiddenMessages` for a case-sensitive match on the entire source message. You can mix strings and objects in the same list.

```ts
lint: {
  forbiddenMessages: [
    'Sign in now',
    { terms: 'OldBrand', match: 'contains' },
  ],
}
```

Term-based rules in `forbiddenMessages` and parameter-check `skip` objects now default to `match: 'exact'`. Use `match: 'contains'` for substrings.

## Release contents

The [publication plan](./plan.json) selects `@fluentic/i18n-cli` and `@fluentic/i18n-compiler` at beta.14. Core stays at beta.12. The Web, React Native, and Next.js adapters stay at beta.8.

Verify both archives from this directory with `shasum -a 256 -c SHA256SUMS`.
