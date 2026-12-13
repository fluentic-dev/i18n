---
"@fluentic/i18n-cli": patch
---

Protect nested ICU messages during automatic translation and validate results before saving. Replace the translator's top-level `tag` flag with `xml`. Use `xml: true` for numbered placeholders, `xml: false` for literal text chunks, or `xml: { enabled: false, icu: createRawIcuConverter() }` for raw messages. Configure `xml.tag` and `xml.icu` with shared XML converters from `@fluentic/i18n-cli/utils`. DeepL uses the contextual converter. Expand cardinal and ordinal branches for the target language and give contextual translators locale-specific sample counts. Preview and restore messages with `prepareXmlMessage` and `prepareXmlDocument`.
