---
"@fluentic/i18n": patch
"@fluentic/i18n-compiler": patch
"@fluentic/i18n-nextjs": patch
---

Accept JSX elements directly in `t.jsx()` parameters. ICU arguments insert elements as supplied, and ICU tags wrap their translated children in the element. Use `t.jsx` as a descriptor schema marker to accept elements, strings, or numbers in `t.jsx()` and strings or numbers in `t.text()` and descriptor bindings.
