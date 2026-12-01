# Fluentic i18n 0.1.0-beta.6

Prepared December 1, 2026 for the npm `beta` channel.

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

## Prepared packages

| Package                   | Planned version |
| ------------------------- | --------------- |
| `@fluentic/i18n`          | `0.1.0-beta.6`  |
| `@fluentic/i18n-compiler` | `0.1.0-beta.6`  |
| `@fluentic/i18n-cli`      | `0.1.0-beta.6`  |
| `@fluentic/i18n-nextjs`   | `0.1.0-beta.6`  |

The web and React Native packages retain their current published versions. See [the publication plan](plan.json) and [archive checksums](SHA256SUMS).

## Verification

- All 206 workspace tests passed, including runtime, React, compiler, and CLI lint coverage. Bundle checks, workspace type checking, formatting, and the documentation build passed.
- Next.js cookie and URL integration passed, including JSX elements in server-rendered messages and scalar parameters in metadata.
- All four archives match their SHA-256 checksums and SHA-512 integrities. Packed package versions and workspace dependency references were verified.
- A fresh npm install of the archives passed raw and compiled React rendering, strict TypeScript checks against the shipped declarations, and CLI startup.
