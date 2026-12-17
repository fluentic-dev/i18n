# Fluentic i18n 0.1.0-beta.15

## Import destination changed

**Imports now write to `auto.jsonl` by default.** This applies to JSON, CSV, XLIFF, handoff, and custom converters. Existing manual translations still win during merge, so an import into auto will leave a manual override visible.

To keep the previous behavior, add `import: { to: 'manual' }` to `defineConfig`. Override the project default for one run with `--to auto` or `--to manual`.

```sh
fluentic-i18n import handoff --to auto
fluentic-i18n import csv --to manual
fluentic-i18n merge
```

## Export plural templates

Set `export.plural` to a boolean or plural options object to configure all formats independently of automatic translation. CLI flags override converter settings, which override `export.plural`. If omitted, the CLI uses `translation.plural` and finally defaults to `true`.

## Move and sort translations

Run `fluentic-i18n move --to auto` or `fluentic-i18n move --to manual` to consolidate translations for all configured languages. The command keeps the keys in both files and clears the source values. **If both files contain different text for a key, the manual text survives and the automatic text is discarded.**

Extraction, translation checkpoints, imports, moves, and merges use the same ordering by context and then source text.

## Release contents

The [publication plan](./plan.json) selects only `@fluentic/i18n-cli` at beta.15. The compiler stays at beta.14, core at beta.12, and the Web, React Native, and Next.js adapters at beta.8.

Verify the archive from this directory with `shasum -a 256 -c SHA256SUMS`.
