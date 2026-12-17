---
"@fluentic/i18n": patch
"@fluentic/i18n-cli": patch
"@fluentic/i18n-compiler": patch
---

Add opt-in `sourceContext` for DeepL and custom translators. Collect each static message occurrence with its own location, notes and UI context. Compose deduplicated hints locally and expose optional source views to custom translators. Preserve notes from repeated calls in a single file.

Use `.note(text, { exclusive: true })` to retain all chained notes and suppress inferred hints for that occurrence. Export text or structured hints in JSON, CSV, XLIFF, PO and handoff, or read them from a custom converter. Imports ignore generated hints.

Select the export layer with `--from merged|manual|auto` and filter each locale with `--include all|missing|translated`. Handoff defaults to missing messages and includes existing translations in `context.json` for review when selected.
