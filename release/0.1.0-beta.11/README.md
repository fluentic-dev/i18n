# 0.1.0-beta.11

The new [matcher guide](../../docs/docs/learn/matcher.md) shows how to translate backend messages with the optional `@fluentic/i18n/matcher` entry point.

- Declare reusable rules with `Matcher.items`, bind external messages with `Matcher.create`, or extract named values directly with `Matcher.extract`.
- Use `[t.msg("Hello {name}")]` to match the message itself. Write explicit rules as `[t.msg("Welcome {name}"), "Hello {name}", "Hi {name}"]`. Each backend pattern follows the descriptor in the same array.
- Use `(?i)` for case-insensitive matches, `(?=)` for literal comparisons, and `(?i=)` to combine both.
- Run `hint` to catch missing or unused captures and duplicate patterns in static rules. Captured strings need no schema.

The [release plan](./plan.json) selects core, compiler, and CLI. Web, React Native, and Next.js stay at beta.8. Verify the prepared archives with `shasum -a 256 -c SHA256SUMS` in this directory.
