# Fluentic i18n 0.1.0-beta.16

## DeepL placeholder handling

DeepL can omit a leading `{0}` example when translating into Croatian. The CLI now sends `{arg0}` for that example and restores the original ICU argument, such as `{reason}`, from the protected XML. The CLI still rejects missing or changed placeholders.

## Optional translation context

Set `context` on `defineTranslator` to give DeepL extra information without including it in the text to translate. Supply a shared string or choose a hint for each original message.

```ts
import { defineTranslator } from '@fluentic/i18n-cli';
import { createDeepLTranslator } from '@fluentic/i18n-cli/translators';

const translator = defineTranslator({
  ...createDeepLTranslator(),
  context: ({ source }) =>
    source === '{reason} A table can show all the selected metrics.'
      ? 'The first sentence explains why this chart cannot display the selected metrics.'
      : undefined,
});
```

Messages with matching hints share a batch up to the configured limit. Distinct hints can increase request counts. Custom translators can read the shared hint from `request.context`. The Google adapter ignores it.

## Release contents

The [publication plan](./plan.json) selects only `@fluentic/i18n-cli` at beta.16. The compiler stays at beta.14, core at beta.12, and the Web, React Native, and Next.js adapters at beta.8.

Verify the archive from this directory with `shasum -a 256 -c SHA256SUMS`.
