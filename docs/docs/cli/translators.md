---
title: Connect a translation service
sidebar_label: Translation services
---

# Translation providers

Import built-in providers (`createGoogleTranslator`, `createDeepLTranslator`) from `@fluentic/i18n-cli/translators`. Core helpers (`defineConfig`, `defineTranslator`, `filterTranslator`) and shared provider types, including `ProviderTranslatorOptions` and `ProviderTranslatorOptionsFactory`, remain at `@fluentic/i18n-cli`.

Configure a `translator` with `defineTranslator` to integrate a translation provider or internal service. The CLI passes untranslated records to the callback and merges the returned translations by message ID. The callback receives `env(name)`, which reads `process.env` first, then `i18n.env.local`, then `i18n.env`.

Pass an ordered array when a secondary service should cover language pairs unsupported by the preferred provider. The CLI calls each optional `support` predicate and uses the first matching translator:

```ts
import { defineConfig } from '@fluentic/i18n-cli';
import { createDeepLTranslator, createGoogleTranslator } from '@fluentic/i18n-cli/translators';

export default defineConfig({
  languages: { source: 'en', targets: ['fr', 'haw'] },
  translator: [createDeepLTranslator(), createGoogleTranslator()],
});
```

In this example DeepL handles French and Google handles Hawaiian. Provider order is significant.

Automatic translation is optional. Omit both provider options to use the [manual workflow](./overview#3-understand-the-translation-files).

To choose providers from your environment, use `getTranslator({ env })`. The CLI calls it once per automatic translation run. Its return value takes precedence over `translator` and can be a callback, a provider object, or an ordered array of either. Return `undefined` or `[]` to skip automatic translation.

```ts
import { defineConfig } from '@fluentic/i18n-cli';
import { createDeepLTranslator } from '@fluentic/i18n-cli/translators';
import { createGoogleKeylessUnofficialTranslator } from './google-keyless-translator';

export default defineConfig({
  languages: { source: 'en', targets: ['fr', 'vi'] },
  getTranslator({ env }) {
    return env('USE_GOOGLE_KEYLESS') === 'true'
      ? createGoogleKeylessUnofficialTranslator()
      : createDeepLTranslator();
  },
});
```

Here the keyless provider lives in your app. Set `USE_GOOGLE_KEYLESS` to `true` or `false` in your environment or env file. The `env` helper throws for a missing variable.

For a custom translation callback that already has a request, import `applyTranslator` from `@fluentic/i18n-cli` and return `applyTranslator(provider, request)`. It calls the provider function or its `.translate(request)` method directly. Returning the provider from `getTranslator` lets the CLI handle its support checks, batching, and tags.

## Project translation settings

Keep `translator` or `getTranslator` at the root of `defineConfig`. Use `translation` to override the selected provider's settings across the project. A custom provider implements `defineTranslator({ translate })`.

```ts
import { defineConfig } from '@fluentic/i18n-cli';
import { createDeepLTranslator } from '@fluentic/i18n-cli/translators';

export default defineConfig({
  languages: { source: 'en', targets: ['hr', 'lt'] },
  translator: createDeepLTranslator(),
  translation: {
    batch: 30,
    concurrency: 2,
    plural: true,
  },
});
```

Each supplied field replaces the corresponding provider setting. For example, `translation: { plural: true }` enables expansion even when the provider sets `plural: { expand: false }`. Omitted fields inherit the provider's values. An explicit numeric `--concurrency` or `--concurrency false` overrides both levels.

- `plural: true` adapts cardinal and ordinal branches to the target locale. This is the default for protected XML and literal text. Raw ICU providers must opt in.
- `plural: false` or `{ enabled: false }` keeps the source categories.
- `plural: { expand: false }` removes unsupported categories and keeps the remaining branches without adding new ones.

Core selects sample numbers automatically. To customize the temporary text shown to a provider, use the contextual converter's `example({ node, defaultValue })` callback.

The same `PluralOptions` work in `prepareXmlMessage(source, { sourceLanguageId: 'en', targetLanguageId: 'hr', plural: true })`. Import `TranslationOptions` and `PluralOptions` from `@fluentic/i18n-cli`.

## Filter a translator's languages

Use `filterTranslator` to restrict the target languages accepted by a built-in or custom translator:

```ts
import { defineConfig, filterTranslator } from '@fluentic/i18n-cli';
import { createDeepLTranslator, createGoogleTranslator } from '@fluentic/i18n-cli/translators';

export default defineConfig({
  languages: { source: 'en', targets: ['fr', 'de', 'ja', 'vi'] },
  translator: [
    filterTranslator(createDeepLTranslator(), {
      allow: ['fr', 'de', 'ja'],
      deny: ['ja'],
    }),
    filterTranslator(createGoogleTranslator(), { deny: ['vi'] }),
  ],
});
```

DeepL handles `fr` and `de`, Google handles `ja`, and neither translator accepts `vi`. When no translator accepts a pair, the CLI reports it and skips translation for that target.

`allow` and `deny` match exact target language IDs, ignoring case (`pt` and `pt-BR` are distinct). Deny takes precedence. An empty `allow` array accepts no targets. By default, a target that passes the filter also has to pass the provider’s source-and-target support check.

Use `force: true` when a service accepts a language pair ahead of the CLI’s bundled list. The wrapper applies `allow` and `deny` first, then skips the provider’s entire `support()` check for matching targets. Omitting `allow` with `force: true` accepts every target outside `deny`.

```ts
const deepl = createDeepLTranslator();
const translators = [
  filterTranslator(deepl, { allow: ['hr'], force: true }),
  deepl,
  createGoogleTranslator(),
];
```

This order sends Croatian to DeepL for any source language. Other targets use ordinary DeepL selection and then Google as a fallback. A provider error follows the usual save-and-stop behavior.

## Implement a translator callback

```ts
import { defineTranslator } from '@fluentic/i18n-cli';

export const translate = defineTranslator({
  support: ({ sourceLanguageId, targetLanguageId }) =>
    sourceLanguageId === 'en' && ['fr', 'de'].includes(targetLanguageId),
  batch: 50,
  xml: false,
  translate: async ({
    sourceLanguageId,
    targetLanguageId,
    items,
    env,
  }) => {
    const apiKey = env('TRANSLATION_API_KEY');

    // Example: an endpoint you own that implements this JSON contract.
    const response = await fetch(env('TRANSLATION_SERVICE_URL'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sourceLanguageId, targetLanguageId, items }),
    });
    if (!response.ok) throw new Error(`Translation failed: ${response.status}`);

    const results: unknown = await response.json();
    if (!Array.isArray(results)) throw new Error('Expected a translation array');

    return results.map((result) => {
      if (typeof result?.id !== 'string' || typeof result?.translation !== 'string') {
        throw new Error('Each result needs a string id and translation');
      }
      return { id: result.id, translation: result.translation };
    });
  },
});
```

`support` may return a boolean or a promise. It receives the same request data as `translate`, including `sourceLanguageId`, `targetLanguageId`, `items`, and `env`. If it is omitted, the translator accepts every pair.

Wire it into `defineConfig({ languages: …, translator: translate })`. For common providers, use `createGoogleTranslator()` or `createDeepLTranslator()` from `@fluentic/i18n-cli/translators`.

```ts
import { defineConfig } from '@fluentic/i18n-cli';
import { createGoogleTranslator } from '@fluentic/i18n-cli/translators';

export default defineConfig({
  languages: { source: 'en', targets: ['fr'] },
  translator: createGoogleTranslator(),
});
```

## Input records and output validation

Each item contains `id`, `source`, `context`, `notes`, and optional `meta`. The built-in adapters keep catalog context, notes and metadata local by default.

### Give DeepL additional context

Use `defineTranslator` with a shared `context` string or a callback that receives each original message before XML encoding or chunking. DeepL receives this text separately from the text to translate. Use a sentence that explains the surrounding content in the source language.

```ts
import { defineTranslator } from '@fluentic/i18n-cli';
import { createDeepLTranslator } from '@fluentic/i18n-cli/translators';

const translator = defineTranslator({
  ...createDeepLTranslator(),
  context: ({ source }) =>
    source.startsWith('{reason} A table')
      ? 'The first sentence explains why this chart cannot display the selected metrics.'
      : undefined,
});
```

The CLI groups messages with the same trimmed context before applying the batch limit. Blank strings and `undefined` omit context. Unique hints can increase the number of requests. A custom translator receives the shared hint in `request.context` and decides how to use it. The catalog key remains available as `request.items[i].context`. The built-in Google adapter ignores the hint.

Keep the `id` unchanged in every result. The CLI restores protected syntax and checks each complete message against the source ICU contract before saving it. Review the translated wording before shipping a catalog.

## Source context

Enable `createDeepLTranslator({ sourceContext: true })` or set `sourceContext` on `defineTranslator` to use hints from the code. Custom translators receive a combined hint and individual occurrences. See [Source context](./source-context) for precise notes, options, privacy and export examples.

## Missing translations and merge behavior

For each target language, the CLI calls the translator with messages that have no translation in either the manual or automatic layer. Returned translations are written to the automatic layer; existing manual translations are never replaced. Results with an empty translation are ignored, and unknown IDs are not added to the catalog.

`update` merges afterward. If you run `translate` on its own, run `merge` next. Human translations remain the preferred layer.

## Batching and tags

`defineTranslator` accepts the following provider options.

- `support`: whether the provider accepts a language pair. It defaults to accepting every pair.
- `context` supplies optional provider context as a string or a function of the original message.
- `concurrency`: maximum simultaneous provider calls for one target language. Defaults to `1`. For example, `batch: false, concurrency: 4` sends one item per call with up to four calls in flight. Progress counts complete source messages. A tagged message counts once all its text chunks are translated. The CLI checkpoints the automatic catalog at about 1% of the missing messages, rounded up. It groups fast responses within 250 ms, flushes immediately when 10 messages are ready, and saves smaller pending groups after five seconds. It also flushes completed messages at language completion or on a provider error. Rerun the command to resume from the last checkpoint.
- `batch`: maximum number of items per call. It defaults to `50`. Set it to `false` to call the provider once per item.
- `plural` configures target-language plural adaptation as described above.
- `xml` controls how the CLI prepares ICU and rich text before batching. It defaults to `false`.

## Choose a message format

The top-level `tag` option was removed in beta.10. Replace `tag: false` with `xml: false`. For a service that previously received whole messages with `tag: true`, choose `xml: true` if it understands XML or `xml: { enabled: false, icu: createRawIcuConverter() }` if it needs the original source unchanged. The built-in providers already select their formats.

| `xml` setting                                      | What the provider receives                                    |
| -------------------------------------------------- | ------------------------------------------------------------- |
| Omitted, `false` or `{ enabled: false }`           | Literal text chunks without ICU or rich-text syntax           |
| `true` or `{}`                                     | One XML document per message with protected ICU and rich text |
| `{ icu: createRawIcuConverter() }`                 | One XML document with protected rich text and raw ICU syntax  |
| `{ enabled: false, icu: createRawIcuConverter() }` | Original source including ICU and rich-text tags              |

The `support` callback sees the original messages. The `translate` callback receives the prepared items. Return the translated `source` as `translation` with each item's unchanged `id`. A provider must preserve any syntax it receives. The CLI reconstructs and validates each message before checkpointing it in `auto.jsonl`. A malformed response stops translation. Completed messages remain saved.

### Literal text

Google Translate uses this mode. For `{booked} of {available} available nights`, the provider receives `of` and `available nights`. The CLI restores whitespace and placeholders in their original positions. Chunks carry `originalSource`, `originalId`, `chunkIndex` and `chunkCount`. An empty or missing chunk leaves the entire message pending. Messages consisting only of syntax can be restored locally.

### Protected XML

The CLI keeps argument names, format styles, offsets, exact selectors and numeric substitutions locally. Literal text stays inside its original branch. For example, `Hi <link>{name}</link>, {n, plural, one {# night} other {# nights}}` becomes one document with the default settings.

```xml
<m>
  Hi <tag id="0"><icu id="1" /></tag>, <icu id="2">
    <icu id="3"><icu id="4" /> night</icu>
    <icu id="5"><icu id="6" /> nights</icu>
  </icu>
</m>
```

The provider can move inline placeholders within their parent. Preserve the wrapper, element identities, nesting and branch order. Every source rich-text tag gets a separate identity, even a source tag named `icu` or `tag`. The DeepL adapter enables [XML handling](https://developers.deepl.com/docs/xml-and-html-handling/xml) and uses `option` elements for branch boundaries.

DeepL receives numbered examples inside argument elements and sample counts for plural substitutions. These help it choose word order, spacing and singular or plural wording. The contextual converter removes the examples and restores the original arguments and `#` substitutions. When a sentence starts with a plural followed by a shared phrase such as `not changed:`, the contextual converter can include the phrase in each branch so DeepL translates it with the correct subject. The translated ICU may therefore place some words inside the branches. Check the wording as well as running `lint`, especially for languages that need more plural forms than the source provides.

### Fix malformed placeholder examples

DeepL enables `fixPlaceholders` by default. To disable it, use `createDeepLTranslator({ fixPlaceholders: false })` or return the same option from the DeepL options factory.

Custom translators and `prepareXmlMessage` default to `false`. Enable the option alongside the contextual ICU converter when your provider sometimes moves braces across XML tags or adds spaces inside them.

```ts
import { defineTranslator } from '@fluentic/i18n-cli';
import { createContextualIcuToXmlConverter, prepareXmlMessage } from '@fluentic/i18n-cli/utils';

const xml = { icu: createContextualIcuToXmlConverter(), fixPlaceholders: true };
const translator = defineTranslator({ xml, translate });

const message = prepareXmlMessage('Hi {name}!', xml);
message.restore('<m>Hallo {<icu id="0"> name0 </icu>}!</m>'); // Hallo {name}!
```

During restoration the CLI can rejoin either or both braces from adjacent text and trim whitespace just inside them. It preserves surrounding words and spacing. The identifier must match the expected example exactly. For example, `{ name0 }` is recoverable, while `{name 0}`, `{name1}` and bare `name0` still fail validation. Missing or duplicated elements also fail.

The CLI leaves elements with a custom `decode` function to that decoder. If the source contains literal braces in the same XML scope, the CLI leaves adjacent braces in place to avoid consuming translated punctuation. The option has no effect on literal chunks or raw ICU.

### Target-language plural forms

Protected XML and literal mode use `Intl.PluralRules` to select cardinal and ordinal categories for the target locale. The CLI removes unsupported categories. For each target category it prefers a number that fits the same category in both languages, then uses the source branch selected by that number or falls back to `other`. It preserves exact selectors and offsets. For example, Croatian needs separate wording for 1, 3 and 5 expenses. The contextual converter gives DeepL these temporary counts for `one`, `few` and `other`, then restores `#`. Basic XML and literal mode create the same branches without sample counts, so review their wording. If omitting a branch would lose a required argument, the CLI rejects the result. In raw ICU modes the provider is responsible for producing valid target categories.

### Plural categories and shared wording

Consider the English message `{count, plural, one {# expense} other {# expenses}} deleted.` For Croatian, two independent settings affect the result.

- `translation.plural.expand` adds the missing `few` branch using the source text from `other`. The contextual converter can then show the provider 1, 3 and 5 as examples.
- `expandPluralPhrases` on `createContextualIcuToXmlConverter` moves the shared word `deleted` into each branch so the provider can choose a different verb form for each count.

With both enabled, the restored Croatian message can look like this.

```text
{count, plural, one {# trošak izbrisan} few {# troška izbrisana} other {# troškova izbrisano}}.
```

At runtime, ICU selects the branch and replaces `#` with the actual count. The sample numbers never become fixed counts in the catalog.

### Choose converters

Import the converters and utilities from `@fluentic/i18n-cli/utils`. Both `xml.tag` and `xml.icu` accept a `TranslatorXmlConverter`. Use the factories for common formats. The CLI supplies the defaults when you omit either field.

| Factory                               | Use                                                         | Default representation                                                     |
| ------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| `createXmlToXmlConverter()`           | Rich text or ordinary XML                                   | `<tag id="0">…</tag>`                                                      |
| `createIcuToXmlConverter()`           | Protect ICU syntax                                          | `<icu id="0"/>` for arguments, paired elements for choices and branches    |
| `createContextualIcuToXmlConverter()` | Give providers sample values for ordering and agreement     | `<icu id="0">{0}</icu>` for a simple argument and numeric examples for `#` |
| `createRawIcuConverter()`             | Let an ICU-aware provider translate the original ICU syntax | Raw ICU with rich tags handled separately                                  |

This example uses the same branch mapping as DeepL. The provider callback only sends the prepared strings and returns the translated strings with their original IDs.

```ts
import { defineTranslator, type TranslateFn } from '@fluentic/i18n-cli';
import {
  createContextualIcuToXmlConverter,
  createXmlToXmlConverter,
} from '@fluentic/i18n-cli/utils';

export function provider(translate: TranslateFn) {
  return defineTranslator({
    xml: {
      tag: createXmlToXmlConverter(),
      icu: createContextualIcuToXmlConverter({
        mappings: { option: { tag: 'option' } },
      }),
    },
    translate,
  });
}
```

The first three factories accept `tag` and `attr` templates. Put `<id>` in the name, the attribute value or both. Static names default to `id=<id>`. Dynamic names omit the attribute unless specified. The CLI quotes and escapes the attribute. For example, `createXmlToXmlConverter({ tag: 't-<id>' })` produces `<t-0>…</t-0>`. Use `createIcuToXmlConverter({ tag: 'x', attr: 'ref=<id>' })` for `<x ref="0"/>`.

Apply overrides by node type with `mappings`, then by individual node with `map({ node })`. The contextual converter puts temporary text inside a placeholder so the provider can choose word order and grammatical agreement. For instance, `# night` and `# nights` can appear as `1 night` and `2 nights` during translation. Core restores both numbers to `#` before saving. These examples never supply runtime values.

The contextual factory optionally accepts `example({ node, defaultValue })` for leaf nodes. `defaultValue` is the example core would use automatically. Return a string to replace it, an empty string to omit it or `undefined` to keep the default. Set `expandPluralPhrases: false` to leave a shared phrase outside its branches.

```ts
import { createContextualIcuToXmlConverter } from '@fluentic/i18n-cli/utils';

const icu = createContextualIcuToXmlConverter({
  mappings: { option: { tag: 'branch' } },
  map: ({ node }) => node.type === 'pound' ? { tag: 'count' } : undefined,
  example: ({ node, defaultValue }) =>
    node.type === 'argument' && node.name === 'customer' ? 'Alex' : defaultValue,
});
```

Examples are sent to the translation service. Use synthetic values safe to share. The contextual converter removes examples during restoration and keeps surrounding words, such as a translated preposition before a date. If a tag originally formatted only one argument, it continues to format only that argument.

### Write a custom converter

A `TranslatorXmlConverter` can be a function `({ text, node, children, render }) => string` or an object with `encode` and optional `decode` functions. Encoding starts with the innermost nodes. The input is the original source fragment. Return a single XML element. Use `render()` or `render({ tag, attr, example })` to handle IDs, escaping and nested content automatically.

```ts
import { type TranslatorXmlConverter } from '@fluentic/i18n-cli/utils';

const tag: TranslatorXmlConverter = ({ node, render }) =>
  render({ tag: node.type === 'tag' && node.name === 'link' ? 'url' : 'span' });

const icu: TranslatorXmlConverter = {
  encode({ node, render }) {
    if (node.type === 'argument') return render({ tag: 'variable', example: 'REF' });
    return render();
  },
  decode({ text, node }) {
    // Normalize a provider-specific spelling before core removes the example.
    return node.type === 'argument' ? text.replace('>RÉF<', '>REF<') : text;
  },
};
```

Pass these as `xml: { tag, icu }`. Each `node` has a string `id` and a `type`. Tags and named arguments expose `name`. Number, date and time formats can have a `style`. Plurals and ordinals have an `offset`. Options expose their selector as `key`. Pound nodes include their branch `key` and `offset`.

If you write XML by hand, include `children` unchanged exactly once for container nodes. A leaf has `children === undefined` and may contain one text example. Each combination of tag name and attributes must be unique within a message. Core matches the returned element to its source before calling `decode`. The hook receives the translated XML element in `text` and must return XML with the same identity. Core restores nested elements, strips examples, checks for missing or duplicated placeholders and validates the reconstructed ICU. You never need a shared lookup table.

### Preview and restore a message

`prepareXmlMessage` provides the same conversion and validation outside the CLI. Keep each returned `restore` function with its own `text`. The ID map belongs to that message, even when several translations are in flight. Pass `targetLanguageId` to filter plural categories for a locale. Omitting it keeps the original branches.

```ts
import { prepareXmlDocument, prepareXmlMessage } from '@fluentic/i18n-cli/utils';

const message = prepareXmlMessage('Hi <link>{name}</link>', { targetLanguageId: 'de' });
// message.text is <m>Hi <tag id="0"><icu id="1"/></tag></m>
message.restore(message.text.replace('Hi', 'Hallo')); // Hallo <link>{name}</link>

const document = prepareXmlDocument('<note lang="en">Hello &amp; welcome</note>');
document.restore(document.text.replace('Hello', 'Hi')); // <note lang="en">Hi &amp; welcome</note>
```

Use `prepareXmlDocument(source, { tag })` for a single XML element with nested elements and text. The CLI retains source names and attributes locally and treats braces as literal text. It can normalize XML formatting. DTDs and entity declarations are rejected.

### Parse and transform strings

| Format | Parse and serialize        | Escape literal text          | Traverse and return a string |
| ------ | -------------------------- | ---------------------------- | ---------------------------- |
| XML    | `parseXml`, `stringifyXml` | `escapeXml(text)`            | `mapXml(text, visit)`        |
| ICU    | `parseIcu`, `stringifyIcu` | `escapeIcu(text, inPlural?)` | `mapIcu(text, visit)`        |

Both traversal helpers visit children first. Edit each node in place or return a replacement. Each callback receives `{ node }`. The node is an xmldom `XmlElement` for XML or a FormatJS `IcuElement` for ICU. Use `IcuType` to narrow the node type.

```ts
import { IcuType, mapIcu, mapXml } from '@fluentic/i18n-cli/utils';

mapIcu('Hi {user}', ({ node }) => {
  if (node.type === IcuType.argument) node.value = 'customer';
});
mapXml('<note>Hi</note>', ({ node }) => {
  if (node.tagName === 'note') node.setAttribute('lang', 'en');
});
```

Existing translations are skipped. To retry corrupted rows, clear only their automatic values, check for manual overrides and run `update` again.

## Built-in provider settings

The CLI checks bundled language lists locally before selecting a provider. Refresh the snapshots at release time from DeepL’s stable text-translation catalog (`GET /v3/languages?resource=translate_text`, using each entry’s source and target flags) and Google’s Cloud Translation Basic NMT languages, including documented aliases. DeepL’s optional `include=beta` exposes preview entries. Google’s Basic v2 language list has no beta-status field. [DeepL language discovery](https://developers.deepl.com/docs/languages/using-the-languages-api) · [Google Basic language discovery](https://docs.cloud.google.com/translate/docs/list-supported-languages#list_basic) · [Google NMT languages](https://docs.cloud.google.com/translate/docs/languages#nmt)

Both adapters use batches of 50. Google defaults to the v2 endpoint and `GOOGLE_TRANSLATE_API_KEY`; DeepL defaults to the Free endpoint and `DEEPL_API_KEY`. Both accept `apiKey`, `apiKeyEnv`, `endpoint`, and `extraSupportedLanguages`, in an options object or a factory receiving `{ env }`. Extra language IDs extend both source and target support for that provider instance. Matching ignores case. DeepL also accepts `enableBetaLanguages` (default `false`) to include beta entries from the bundled snapshot, respecting their source and target flags. The December 2, 2026 snapshot contains zero beta-only entries. See [provider setup](./overview#4-automatically-translate-missing-messages).

## Retries and errors

The CLI reports the failing language pair and readable guidance for missing credentials, invalid endpoints, authentication failures, rate limits, and service outages. Use `--debug` when you need technical error details.

Choose a concurrency limit that fits your provider quota. Handle rate-limit retries inside your callback. A thrown error fails the command; the optional result `error` field doesn't trigger a retry or reporting by itself.

If a translation needs another attempt, clear its automatic value and ensure no manual override exists, then run `update`. Changing the source text creates a new message identity that is included in the next extraction.
