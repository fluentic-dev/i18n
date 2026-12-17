---
"@fluentic/i18n-cli": patch
---

Imports now write to `auto.jsonl` by default for all converters, including handoff. Use `--to manual` or set `import: { to: 'manual' }` in `defineConfig` to preserve the previous behavior. An explicit `--to auto` or `--to manual` overrides the project setting.

Set `export.plural` to configure plural templates across formats. CLI flags and converter settings override this default. Projects that omit it continue to use `translation.plural`.

Use `move --to auto` or `move --to manual` to consolidate translations across all target languages. When both files contain different text, the manual text is kept. Both files retain their keys and the source values are cleared.

Sort catalog entries consistently by context and source during extraction, translation checkpoints, imports, moves, and merges.
