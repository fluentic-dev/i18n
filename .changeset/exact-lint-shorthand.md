---
"@fluentic/i18n-cli": patch
"@fluentic/i18n-compiler": patch
---

Accept plain strings in `lint.forbiddenMessages` as case-sensitive exact matches. Term-based rules in `forbiddenMessages` and `parameterChecks.skip` now default to `match: 'exact'`.
