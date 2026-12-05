import { defineConfig } from '@fluentic/i18n-cli';

export default defineConfig({
  languages: { source: 'en', targets: ['fr'] },
  files: { includes: ['src/**/*.{ts,tsx}'] },
  output: '.',
  lint: {
    forbiddenMessages: { match: 'contains', terms: 'OldBrand' },
  },
});
