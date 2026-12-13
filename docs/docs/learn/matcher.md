---
title: Match backend messages
---

# Match backend messages

A login API can return an English error even when the app is running in French. Match the server's text to a local message and render it in the current language. The same rules work for status codes, activity logs, and other external strings.

```ts
import { t } from '@fluentic/i18n';
import { Matcher } from '@fluentic/i18n/matcher';

const matchLogin = Matcher.create([
  [t.msg('The email or the password is not correct.')],
]);

function loginError(response: { error: { message: string; }; }) {
  const input = response.error.message;
  return t.try(t.text, matchLogin(input) ?? input);
}
```

This example preserves unrecognized server messages. To display a generic message instead, use `t.text(matchLogin(input) ?? t.msg('Unable to sign in.'))`. Keep codes and request IDs separate from the displayed message.

## Declare and combine rules

The matcher is an optional entry point. The same import works in dynamic and [compiled mode](../runtime/compilation). Compiled descriptors keep literal text separate from captured arguments, so matching requires no runtime ICU parser. Create the matcher once at module scope. Its patterns stay valid when the language changes.

Import `Matcher` from `@fluentic/i18n/matcher`. Declare reusable groups with `Matcher.items` or pass rules directly to `Matcher.create`. A match returns a bound descriptor, so the language is chosen at render time. An unknown string, `null`, or `undefined` returns `null`.

```ts
import { t } from '@fluentic/i18n';
import { Matcher } from '@fluentic/i18n/matcher';

const auth = Matcher.items([
  [t.msg('Account locked.')],
  [t.msg('Hello {name}')],
  [t.msg('Your session has expired.'), 'INVALID_TOKEN'],
]);

const matchBackend = Matcher.create([
  ...auth,
  [t.msg('Welcome, {name}!'), 'Hi {name}', '(?i)welcome\\s+{name}[.!?]*'],
  [t.msg('Unknown error.'), '(?=)Error {code}'],
  [t.msg('{n, plural, one {One attempt} other {# attempts}}', { n: Number }), 'Attempts: {n}'],
]);

const input = 'WELCOME   Ada!';
const label = t.try(t.text, matchBackend(input) ?? input); // English fallback is "Welcome, Ada!"
```

`Matcher.create` tries exact, case-sensitive literals first, then other patterns in declaration order. Use `[t.msg('Hello {name}')]` to match the descriptor’s own text. A bare descriptor works as shorthand. For explicit mappings, put the descriptor first and list each backend pattern directly after it in the same array. Only the listed patterns match. Use explicit mappings for complex ICU targets such as plurals, tags, or formatted numbers. Only the target message enters the translation catalog.

## Extract values without rendering

`Matcher.extract(pattern, input)` returns the first successful capture object in declaration order, `{}` for a match without captures, or `null`. Pass a single string or native `RegExp` to `extract`, or pass an array to try several. In a `create` rule, list those alternatives directly after the descriptor. Native regexes keep their own flags and anchoring. Name each group you want to capture.

```ts
Matcher.extract(['Hello {name}', 'Hi {name}'], 'Hi Ada'); // { name: 'Ada' }
Matcher.extract('(?=)Hello {name}', 'Hello {name}'); // {}
Matcher.extract('(?i=)Hello {name}', 'HELLO {NAME}'); // {}
Matcher.extract(/^ID:(?<id>\d+)$/, 'ID:42'); // { id: '42' }
```

## String patterns

String patterns match the entire input. The following prefixes belong to Fluentic string patterns only.

| Prefix  | Meaning                                                                                |
| ------- | -------------------------------------------------------------------------------------- |
| `(?i)`  | Ignore case and preserve the original captured text                                    |
| `(?=)`  | Treat everything after the prefix literally, including placeholders and other prefixes |
| `(?i=)` | Compare literal text without regard to case                                            |

Use `{name}` to capture nonempty text. Start the name with an ASCII letter or underscore and use letters, digits, or underscores after that. Repeating the same placeholder requires the same value. Use `\s`, `\t`, or `\n` for whitespace, tabs, or newlines, with an optional `+`, `*`, or `?` quantifier. A bracketed set of periods, exclamation marks, question marks or spaces followed by a quantifier also works, as in `[.!?]*`. Double backslashes in JavaScript strings. Other punctuation such as `[403]` stays literal.

### Match literal braces

Use ICU apostrophes around a literal placeholder. In this example, only `value` is captured.

```ts
Matcher.extract("Field '{name}' is {value}", 'Field {name} is Ada');
// { value: 'Ada' }

const match = Matcher.create([[t.msg("Field '{name}' is {value}")]]);
```

Use `'{'` and `'}'` for individual braces. Two apostrophes (`''`) match one apostrophe. A natural apostrophe in `It's {name}` stays literal. The `(?=)` and `(?i=)` prefixes bypass quote processing in string patterns.

For a backend string that contains both the apostrophe and the brace, choose the syntax based on whether you need other captures.

| String pattern       | Backend text | Result            |
| -------------------- | ------------ | ----------------- |
| `"(?=)'{name}'"`     | `'{name}'`   | `{}`              |
| `"'{name}'"`         | `{name}`     | `{}`              |
| `"''{name}"`         | `'Ada`       | `{ name: 'Ada' }` |
| `"'{'{name}'}'"`     | `{Ada}`      | `{ name: 'Ada' }` |
| `"'''{' is {value}"` | `'{ is 5`    | `{ value: '5' }`  |

Use `(?=)` on the **backend pattern** when the entire input is literal. The translation target still follows ICU syntax.

```ts
const match = Matcher.create([
  [t.msg("Attempts remaining: '{remaining}'."), '(?=)Attempts remaining: {remaining}.'],
]);
```

### Convert captured values

Captures default to strings. A partial schema can convert individual fields with `Number` (finite numbers), `Boolean` (lowercase `true` or `false`), or `Date` (JavaScript date parsing). Invalid conversions skip the rule. For a numeric plural, supply `Number` for the count and an explicit backend pattern, as in the attempts example above.

## Check matcher rules

Run `pnpm exec fluentic-i18n hint --strict`. The checker recognizes inline `t.msg()` declarations in `Matcher.items` and `Matcher.create`. It checks each statically resolved string alternative. It cannot verify captures in native regexes or dynamic strings. A descriptor declared outside these calls keeps the usual schema checks.

| Diagnostic          | How to resolve it                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `missing-capture`   | Include every target placeholder in each backend pattern.                                                                      |
| `unused-capture`    | Remove an unused capture or [document why it is ignored](../cli/lint#ignore-comments).                                         |
| `duplicate-pattern` | Keep one copy of a pattern in the same rule group. A bare descriptor and its single-item array form register the same pattern. |

Separate matcher declarations can reuse a pattern. Duplicate detection applies within an inline group and does not follow imported collections or spreads.
