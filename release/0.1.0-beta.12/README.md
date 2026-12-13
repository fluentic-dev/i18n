# Fluentic i18n 0.1.0-beta.12

## Matcher and lint

- [Match backend messages](../../docs/docs/learn/matcher.md) with the optional `@fluentic/i18n/matcher` entry point. Use `[t.msg('Hello {name}')]` to match the source itself. For alternatives, put the descriptor first and list each pattern in the same array.
- [Quote literal braces](../../docs/docs/learn/matcher.md#match-literal-braces) with ICU apostrophes. In `"Field '{name}' is {value}"`, only `value` is captured. This works in dynamic and compiled runtimes. Use `(?=)` when the whole backend pattern is literal.
- [Suppress specific lint findings](../../docs/docs/cli/lint.md#ignore-comments) with `i18n-ignore-line`, `i18n-ignore-next-line`, or `i18n-ignore-file`. Both line and block comments work. Unused suppressions and malformed lists warn in `hint` and fail strict mode. Extraction stays unchanged.

## Upgrading from earlier betas

Projects using the old translator `tag` option should review the [CLI changelog](../../packages/cli/CHANGELOG.md) and migrate to `xml`. Existing translation providers should also review the [translator configuration](../../docs/docs/cli/translators.md) for ICU handling.

## Release contents

The [publication plan](./plan.json) selects core, compiler, and CLI at beta.12. The unchanged Web, React Native, and Next.js adapters stay at beta.8.

Verify the three prepared archives from this directory with `shasum -a 256 -c SHA256SUMS`.
