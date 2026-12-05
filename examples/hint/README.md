# CLI hint examples

Run these commands from the repository root. After a fresh checkout, run `pnpm install --frozen-lockfile` and `pnpm build:packages` to build the local CLI.

| Command                                              | Expected result                                                                        |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm --filter @example/hint hint --strict`          | Passes with 8 translated French messages and zero findings                             |
| `pnpm --filter @example/hint hint:warnings`          | Reports 8 warnings and exits successfully                                              |
| `pnpm --filter @example/hint hint:warnings --strict` | Reports the same warnings and exits with status 1                                      |
| `pnpm --filter @example/hint hint:errors`            | Reports 10 source errors and exits with status 1                                       |
| `pnpm --filter @example/hint hint:catalogs`          | Reports 5 catalog errors and 1 drift warning and exits with status 1                   |
| `pnpm --filter @example/hint test`                   | Runs the CLI regression suite and checks each expected diagnostic code and exit status |

## Cases to explore

- [Clean source](cases/clean/src/messages.tsx) follows static aliases into nested callable contexts and checks scoped notes and metadata. It also covers imported and bound descriptors, JSX callbacks and tags, plurals, numbers, dates, and a shadowed translator name. The [French catalog](cases/clean/translations/fr/manual.jsonl) contains a translation for every source identity.
- [Warnings](cases/warnings/src/messages.ts) contrasts a bare ICU placeholder with dynamic source text from a typed parameter, concatenation, and an interpolated template. It also exercises missing and mismatched schemas, unused parameters, and a configured forbidden term.
- [Source errors](cases/errors/src/messages.tsx) covers missing messages and parameters, invalid schema values, runtime parameter types, malformed ICU, imported or reassigned context names, and conflicting metadata. Trailing comments identify the expected diagnostic at each call.
- [Catalog errors](cases/catalogs/translations) includes stale metadata, invalid and duplicate rows, an unknown source, invalid translated ICU, and changed translation parameters.

Each command runs against a checked-in source tree and catalog using the [shared config](i18n.config.ts). Edit a fixture and rerun its command to see how the findings change. The [automated tests](test/hint.test.mjs) also exercise missing files, metadata and messages, broken source and catalog files, failing custom rules, and cold and cached extraction. Tests that write files use temporary copies.
