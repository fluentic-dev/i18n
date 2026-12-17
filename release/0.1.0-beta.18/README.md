# Fluentic i18n 0.1.0-beta.18

## Source context

Enable `createDeepLTranslator({ sourceContext: true })` to supply UI and scope hints. Custom translators receive a combined hint and structured occurrences. Add `.note(text, { exclusive: true })` to any note in a chain to retain every note and skip inference for that occurrence.

Exports opt in independently through `export.sourceContext` or `--source-context`. JSON, CSV, XLIFF, PO and handoff support text or structured context. Imports ignore generated hints. The new PO converter keeps ICU plural expressions inside each message. See the [source context guide](../../docs/docs/cli/source-context.md) for privacy controls and examples.

## Export selection

Select the export layer with `--from merged|manual|auto` and filter each locale with `--include all|missing|translated`. Handoff defaults to missing messages and includes existing translations in `context.json` for review when selected.

## Release contents

The [plan](./plan.json) selects core, compiler and CLI at beta.18. Web, React Native and Next.js remain at beta.8. Verify the archives from this directory with `shasum -a 256 -c SHA256SUMS`.

## Size report

Measurements use esbuild 0.25.12. Compiler rows cover the Node ESM root entry. The application rows exclude React, catalogs and per-message fallback data. These are separate bundles.

| Bundle                                        | Minified bytes | Gzip bytes |
| --------------------------------------------- | -------------: | ---------: |
| Compiler, external dependencies               |         24,741 |      8,862 |
| Compiler, bundled dependencies                |        927,536 |    238,865 |
| Compiled message runtime                      |          7,977 |      3,038 |
| Compiled runtime with React manager and state |         14,413 |      5,129 |

## Compiler benchmark

Run `pnpm build:packages`, `pnpm test:bundles` and `pnpm bench:compiler` at the repository root. This local run used Node 22.22.3 on an Apple M1 Pro. Each operation processed 1,000 messages across 50 synthetic TSX files or the corresponding catalog. The fixture mixes literals, arguments, plurals and rich text. Each row covers five warmups followed by 25 timed passes.

| Operation                      |   Median |      p95 |
| ------------------------------ | -------: | -------: |
| Extract messages               | 25.17 ms | 31.06 ms |
| Collect source occurrences     | 25.43 ms | 32.90 ms |
| Transform TSX with source maps | 72.69 ms | 81.71 ms |
| Compile catalog                |  4.24 ms |  4.36 ms |

These independent in-memory timings exclude process startup, filesystem work, CLI hint composition and translation requests. Results vary by machine and workload.
