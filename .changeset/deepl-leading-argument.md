---
"@fluentic/i18n-cli": patch
---

Use `{arg0}` in place of the temporary `{0}` example that DeepL can omit when translating into Croatian. Original ICU argument names and validation are unchanged.

Set `context` on `defineTranslator` to provide a shared hint or derive one per source message. The CLI batches matching hints together and DeepL receives the hint separately from the translated text.
