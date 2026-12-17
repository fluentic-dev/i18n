---
title: Source context
sidebar_label: Source context
description: Give translators precise notes, infer local UI hints, and share usage information with human reviewers or AI agents.
---

# Source context

A translator needs to know whether “Order” is a heading or a button. Enable `sourceContext` to give it evidence from the code where each message is defined. Fluentic uses the compiler's syntax tree to gather this information locally. It never executes application code or calls a model to produce context.

```tsx
function CheckoutForm() {
  return (
    <form>
      <button>{t.note('Submit this purchase').text('Order')}</button>
      <button>{t.text('Cancel')}</button>
    </form>
  );
}
```

```ts
import { createDeepLTranslator } from '@fluentic/i18n-cli/translators';

const translator = createDeepLTranslator({ sourceContext: true });
```

For this example in `CheckoutForm.tsx`, the CLI sends DeepL the following hint separately from the protected message.

```text
Notes: Submit this purchase
UI: form > button
Scope: Checkout Form
Related messages: Cancel
```

Use `.note()` to explain intent or constraints. The CLI combines notes from repeated uses. Use `.context('checkout')` and `.context('orders')` when the same wording requires different translations. Only the explicit message context and source text determine identity. Changing a hint leaves existing translations in place.

## Choose explicit notes or inferred context

| What you need                                                | What to use                                            |
| ------------------------------------------------------------ | ------------------------------------------------------ |
| Translate “Save” differently for a goalkeeper and a document | Give each meaning a distinct `.context()`              |
| Explain a constraint that the code cannot show               | Add `.note('Keep under 20 characters')`                |
| Supply hints automatically across many messages              | Enable `sourceContext: true` on a translator or export |
| Supply only developer notes for one call                     | Mark any note in its chain with `{ exclusive: true }`  |
| Give an agent the evidence behind a hint                     | Export structured handoff context with an outline      |

### Use only explicit notes for one occurrence

Suppose a reusable dialog contains unrelated buttons. Give the translator precise directions for the label whose meaning could be obscured by its neighbors.

```tsx
t.note('This action submits a purchase.')
  .note('Use a verb.', { exclusive: true })
  .note('Keep it under 20 characters.')
  .text('Order');
```

All three notes accumulate in order. Marking any one of them as exclusive suppresses inferred fields for the entire chain, including calls made from a saved scope. Subsequent notes keep that decision. Omit the second argument for normal behavior. The only accepted options literal is `{ exclusive: true }`. The compiler rejects `false`, empty options and dynamic expressions.

If this is the only use, `item.notes` contains all three notes and `item.sourceContext.occurrences` is empty. With source context enabled and notes included, the combined hint is:

```text
Notes: This action submits a purchase. · Use a verb. · Keep it under 20 characters.
```

If another file uses the same message normally, that site's context still contributes to the combined hint. The exclusive occurrence is also omitted from other messages' sibling hints. For safety, the CLI withholds raw snippets and full files for **every** occurrence in a file containing an exclusive call. Other calls can still have outlines. This setting does not hide the message, its explicit notes, or separately configured provider guidance. Use a different `.context()` if the two uses need separate translations.

Notes are always available in catalog metadata and on the original item. Setting `notes: false` omits them from generated hints only. When source context is disabled, adding a note does not turn on DeepL hints by itself.

## Choose what to share

Source context is disabled by default. Both `defineTranslator` and `createDeepLTranslator` accept `sourceContext` at the top level. DeepL also accepts it in an options factory. Passing `true` or `{}` selects `balanced`.

| Mode       | Information used for the hint                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------- |
| `minimal`  | Developer notes, file name and nearest named scope                                                          |
| `balanced` | Minimal plus local variable and property names, JSX ancestry and attribute, and nearby messages             |
| `detailed` | Balanced plus project-relative directories, enclosing scope chain, static argument keys and marked comments |

Override individual fields with booleans. The switches are `file`, `scope`, `variables`, `elements`, `siblings`, `notes`, `arguments` and `comments`. For comments, only leading comments marked `// i18n: ...` on a call or its enclosing syntax are eligible. Prefer `.note()` for instructions that should also appear in catalog metadata.

```ts
const translator = createDeepLTranslator({
  sourceContext: {
    mode: 'balanced',
    file: false,
    siblings: false,
    arguments: true,
    maxLength: 500,
  },
});
```

The composer splits identifier names into words, removes duplicate values within each field and puts notes first. `maxLength` bounds each generated text separately in Unicode code points, including the ellipsis. It defaults to 1,000. The limit leaves the structured occurrences intact. A separately configured translator `context` comes first in DeepL's request and has its own length.

DeepL accepts one context per request. Matching hints share a batch up to the configured limit. Distinct hints can increase request counts. Start with `minimal` or disable `siblings` if this matters. The built-in Google adapter sends literal chunks without generated hints.

## Read each occurrence in a custom translator

```ts
import { defineTranslator } from '@fluentic/i18n-cli';

const translator = defineTranslator({
  xml: true,
  sourceContext: { mode: 'detailed', source: 'outline' },
  async translate({ items, targetLanguageId }) {
    return Promise.all(items.map(async ({ id, source, sourceContext }) => {
      const translation = await translateWithYourProvider({
        text: source,
        target: targetLanguageId,
        hint: sourceContext?.text,
        usages: sourceContext?.occurrences.map((site) => ({
          hint: site.text,
          outline: site.source,
        })),
      });
      return { id, translation };
    }));
  },
});
```

Supply your own `translateWithYourProvider` implementation. Return the protected XML with identifiers intact. Custom translators keep their usual batching. To group by generated hint, set `context: item => item.sourceContext?.text`. The callback sees the original message before XML conversion or literal splitting. Every literal chunk carries the context of its original message.

- `item.sourceContext.text` is composed from all matching sites, with repeated notes, UI paths and sibling messages deduplicated.
- `item.sourceContext.occurrences` contains one entry per eligible static argument or conditional branch in file and source order, including repeated calls within a file. Each has its own `text`, project-relative `file` when enabled, `location`, `scopes`, `variables`, `elements`, optional JSX `attribute`, `arguments`, `siblings`, `notes` and `comments`. Disabled lists are empty. `notes: false` omits notes from generated context while retaining the existing catalog field `item.notes`.
- `location.start` and `location.end` cover the argument expression. Lines and columns start at one. Offsets are zero-based UTF-16 indices with an exclusive end, suitable for `file.slice(start.offset, end.offset)`.
- Nearby messages come from up to three preceding and three following occurrences within the same function or top-level scope. Only distinct messages with the same explicit context qualify. Descriptor definitions count at their declaration. The compiler does not trace downstream renders of a descriptor or resolve dynamic strings.
- With no matching source files, the occurrences list is empty and available catalog notes can still supply a hint.

## Export for human review or AI handoff

Export has a separate opt-in. Enabling context on DeepL leaves exported files unchanged. For a translator working in a spreadsheet, start with a single column of plain text.

```sh
pnpm exec fluentic-i18n extract
pnpm exec fluentic-i18n export csv --source-context
```

To give a translation agent more detail, enable structured hints specifically for handoff.

```ts
import { defineConfig } from '@fluentic/i18n-cli';
import { createHandoffConverter } from '@fluentic/i18n-cli/converters';

export default defineConfig({
  languages: { source: 'en', targets: ['de', 'fr'] },
  files: { includes: ['src/**/*.{ts,tsx}'] },
  export: { sourceContext: false },
  converter: createHandoffConverter({
    sourceContext: {
      mode: 'detailed',
      format: 'structured',
      source: 'outline',
      comments: false,
    },
  }),
});
```

```sh
pnpm exec fluentic-i18n export handoff --output ./translation-handoff
```

Open `input/de.json` and find the short key for a missing message, for example `m0`. In `context.json`, `m0.sourceContext.text` summarizes that message across the project. Each entry under `m0.sourceContext.occurrences` has its own hint and location. The optional outline shows the hierarchy at that site. All languages share this information. Ask the agent to use the context as reference, keep ICU placeholders intact, and write only translated strings under the same keys in `output/de.json` and `output/fr.json`.

```sh
pnpm exec fluentic-i18n import handoff --input ./translation-handoff
pnpm exec fluentic-i18n merge
```

See [handoff validation and refresh behavior](./formats) for handling stale input and corrected results.

### Options and precedence

Set `export.sourceContext` in `defineConfig` for project defaults or `sourceContext` on a converter to replace that setting. The command line takes priority. `--source-context` selects balanced text for this run, and `--no-source-context` disables generated hints. Programmatic callers can pass `{ sourceContext: ... }` as the fourth argument of `exportTranslations`. Each override replaces the whole setting.

All export formats accept the same extraction options as translators plus `format: 'text' | 'structured'`. Text is the default. Structured output adds individual occurrences, locations, and any explicitly selected source view. Only use `source: 'file'` when the recipient can read the entire file. This can repeat substantial amounts of code. Review the files before sharing.

| Format    | Where the hint goes                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| JSON      | The record's `sourceContext` string or object                                                                |
| CSV       | A quoted `sourceContext` column                                                                              |
| PO        | Extracted comments beginning with `#.`                                                                       |
| XLIFF 1.2 | A note with `from="fluentic-source-context"`                                                                 |
| Handoff   | One `sourceContext` per short key in the shared `context.json`                                               |
| Custom    | `item.sourceContext` is structured. The export callback receives `sourceContextFormat` to choose its output. |

CSV, PO and XLIFF encode structured data as JSON text. Custom converters read `site.source` explicitly to include a lazy source view. The CLI omits generated context when disabled. Existing notes, metadata, message identity and plural templates follow their usual format rules.

Built-in importers ignore generated context. A translator can remove it or edit the hint without changing the catalog's source notes, identity or metadata. The surrounding file must still be valid for its format. Custom importers should discard hints and return translation records. Only handoff performs the additional snapshot and ICU contract checks.

## Source access and privacy

The CLI scans configured source files for opted-in exports and when a selected translator needs context for missing messages. It caches structured usage metadata in the local cache directory, keyed by file content, and reuses it across languages. Keep this directory out of version control. Raw file contents and source views stay out of this cache and generated catalogs. No context data is added to runtime bundles.

| `sourceContext.source` | What a custom translator can read from `site.source`           |
| ---------------------- | -------------------------------------------------------------- |
| `false` (default)      | No source view                                                 |
| `'outline'`            | A synthetic outline using selected identifiers and the message |
| `'snippet'`            | Original lines containing the message argument                 |
| `'file'`               | Original contents of the entire file                           |

Source views are lazy, non-enumerable properties. Read them explicitly before serializing a provider payload. Generated text and the built-in DeepL request exclude these views. Hints can still disclose identifiers, nearby messages, notes and selected comments. Review the selected fields before enabling external translation. Snippets and files can contain sensitive data beyond those fields.

Import `ExportSourceContextOptions`, `SourceContextOptions`, `SourceContext`, `SourceOccurrence` and `SourceLocation` from `@fluentic/i18n-cli`. For standalone analysis, `collectMessageUsages(code, filename)` from `@fluentic/i18n-compiler` returns the structured occurrences for a single file.
