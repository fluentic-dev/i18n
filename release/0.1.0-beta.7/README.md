# Fluentic i18n 0.1.0-beta.7

Prepared December 2, 2026 for the npm `beta` channel. This release updates `@fluentic/i18n-cli`.

## Translation progress and resume

`translate` and `update` now show how many source messages have been translated and saved, how many requests are in flight, and how long translation has been running. Tagged messages count once all their parts arrive. Interactive terminals show a spinner, and redirected output emits a status line every ten seconds during translation.

The CLI checkpoints each language’s automatic catalog at roughly 1% of its missing messages, capped at ten messages. It groups fast responses within 250 ms and saves smaller pending groups after five seconds. If a provider fails, the CLI stops scheduling requests, lets in-flight requests finish, saves complete translations, and exits. Rerun the command to translate the remaining messages.

## Parallel requests

Use `fluentic-i18n update --concurrency 5` or `fluentic-i18n translate --concurrency 5` to allow up to five simultaneous requests for the current language. Each free worker can start the next request. The same option works with single-item requests (`batch: false`) and multi-item batches.

Set `concurrency` in `defineTranslator()` for a provider-specific default. A numeric CLI value overrides it for the run. Use `--concurrency false` to run sequentially. Omitting the flag or passing `--concurrency true` uses the selected translator’s setting, which defaults to one.

## Package and verification

The publication plan selects `@fluentic/i18n-cli@0.1.0-beta.7`. Its packed compiler dependency resolves to `@fluentic/i18n-compiler@0.1.0-beta.6`. Workspace type checking, all 212 tests, and bundle checks passed. See the [publication plan](plan.json) and [archive checksum](SHA256SUMS).
