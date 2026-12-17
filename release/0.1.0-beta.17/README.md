# Fluentic i18n 0.1.0-beta.17

## XML placeholder fixes

DeepL sometimes moves braces across an XML tag or inserts whitespace around an example identifier. For instance, the Indonesian translation of `All of {period}: {amount}` placed the opening brace before the first tag. The CLI can now restore the original arguments when the identifier matches exactly. Missing or changed identifiers still fail validation.

DeepL enables this behavior by default. Use `createDeepLTranslator({ fixPlaceholders: false })` to disable it. Custom translators can set `xml.fixPlaceholders` to `true` with a contextual ICU converter. The same option is available on `prepareXmlMessage`.

## Release contents

The [publication plan](./plan.json) selects only `@fluentic/i18n-cli` at beta.17. The compiler stays at beta.14, core at beta.12, and the Web, React Native, and Next.js adapters at beta.8.

Verify the archive from this directory with `shasum -a 256 -c SHA256SUMS`.
