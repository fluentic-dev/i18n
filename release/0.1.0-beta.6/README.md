# Fluentic i18n 0.1.0-beta.6

Prepared December 2, 2026 for the npm `beta` channel.

## JSX parameters

Pass a JSX element directly as a parameter to `t.jsx()`. ICU arguments such as `{icon}` insert the element with its existing children. ICU tags such as `<layout>{name}</layout>` clone the element with the translated content as its children.

```tsx
const overlap = t.msg('Overlaps layout <layout>{name}</layout>', {
  layout: t.jsx,
  name: String,
});

t.jsx(overlap, { layout: <button type='button' />, name: 'Main hall' });
t.text(overlap, { layout: '', name: 'Main hall' });
```

A slot declared with `t.jsx` accepts a JSX element, string, or number at a JSX render site. Text rendering and descriptor binding accept strings or numbers. A scalar is interpolated in an argument and leaves an ICU tag’s translated children unwrapped. Use a fragment for multiple JSX children or `t.tag(callback)` for custom tag behavior.

## CLI translation providers

Use `getTranslator({ env })` to choose a provider or an ordered list from your configuration environment. The CLI calls the factory once per automatic translation run and reuses its result across target languages and batches. When both options are present, the factory takes precedence over `translator`. Return `undefined` or `[]` to skip automatic translation.

Import `applyTranslator(translator, request)` from `@fluentic/i18n-cli` to delegate a prepared request to either a callback or a provider created with `defineTranslator()`.

## Prepared packages

| Package                   | Planned version |
| ------------------------- | --------------- |
| `@fluentic/i18n`          | `0.1.0-beta.6`  |
| `@fluentic/i18n-compiler` | `0.1.0-beta.6`  |
| `@fluentic/i18n-cli`      | `0.1.0-beta.6`  |
| `@fluentic/i18n-nextjs`   | `0.1.0-beta.6`  |

The web and React Native packages retain their current published versions. See [the publication plan](plan.json) and [archive checksums](SHA256SUMS).

## Verification

- All 208 workspace tests passed, including runtime, React, compiler, and CLI lint coverage. Bundle checks, workspace type checking, formatting, and the documentation build passed.
- Next.js cookie and URL integration passed, including JSX elements in server-rendered messages and scalar parameters in metadata.
- All four archives match their SHA-256 checksums and SHA-512 integrities. Packed package versions and workspace dependency references were verified.
- A fresh npm install of the archives passed raw and compiled React rendering, strict TypeScript checks against the shipped declarations, and CLI startup.
- A fresh install of the refreshed archives loaded the translator setting from `i18n.env.local` and translated two messages into two languages. Four single-item requests shared one factory call and delegated through `applyTranslator`.
