---
title: Context, notes, and metadata
---

# Context, notes, and metadata

Use context to distinguish messages with identical source text. Add notes for translator guidance and metadata for translation tooling. All three can be chained before `msg()`, `text()`, or `jsx()`.

## Distinguish messages with context

```tsx
import { t } from '@fluentic/i18n';

t.context('file-action').jsx('Open');
t.context('shop-status').jsx('Open');
```

The context and source text together identify the message. In this example, the action “Open” and the status “Open” can have separate translations.

You can compose it inline:

```ts
t.context('billing').context('invoice').msg('Open');
```

That message has the context `billing.invoice`. Changing context changes identity, so existing translations won't automatically move to the new one.

## Add translator notes

Use `.note()` to describe usage, UI constraints, or intended meaning:

```tsx
t.context('checkout')
  .note('Primary button below the order summary. Takes the customer to payment.')
  .note('Keep it short enough for a mobile button.')
  .jsx('Continue');
```

Notes accumulate along the chain. They don't change the rendered message or its identity. Repeated uses of one identity share a record with deduplicated notes. Use `.note('Use a verb', { exclusive: true })` to keep all notes in the chain and skip inferred hints for that occurrence. See [Source context](../cli/source-context).

## Attach structured metadata

```ts
t.context('checkout')
  .meta({ screen: 'payment', characterLimit: 24 })
  .msg('Continue');
```

Metadata accepts JSON-compatible values and is included in the extracted record. Your translator or tooling can use it for validation or categorization. Fluentic doesn’t enforce metadata fields such as `characterLimit`. A later `.meta()` call replaces an earlier value.

A descriptor keeps the context, notes, and metadata from its definition. Applying a scope at render time, such as `t.context('other').jsx(descriptor)`, does not override them.

## Extraction requirements

Extraction, lint checks, and compilation follow renamed `t` imports, immutable same-file translator aliases, and scopes stored in local variables. Context names and message text support local static string constants, concatenation, and templates with static string substitutions. Imported string constants, reassigned translator aliases, and runtime context names cannot be resolved.

A scoped translator is callable: `settings('profile')` is shorthand for `settings.context('profile')`.

```ts
const section = 'settings';
const child = 'profile';
const settings = t.context(section);
const save = settings(child).note('Button label').msg('Save');
```

This extracts `Save` under `settings.profile`, including its note. Notes and metadata must also be statically resolvable. Export the resulting descriptor to reuse it in other files.

See [extraction](../cli/overview#2-understand-extraction) for supported markers and [message definitions](../intro#define-reusable-descriptors) for reuse.

If a contextual translation is missing, runtime lookup can use a context-free translation of the same source text in that catalog. Avoid adding a generic translation when it would be wrong for one of the specialized meanings.
