import {
  type Converter,
  type ConverterImportInput,
  type ConverterInput,
  type ConverterOutput,
  defineConfig,
  defineConverter,
  defineTranslator,
  filterTranslator,
  type ProviderTranslatorOptions,
  type ProviderTranslatorOptionsFactory,
  type TranslationRecord,
  type TranslationRequest,
  type TranslationResult,
  type Translator,
  type TranslatorXmlOptions,
} from '@fluentic/i18n-cli';
import {
  createCsvConverter,
  createHandoffConverter,
  createJsonConverter,
  createXliffConverter,
} from '@fluentic/i18n-cli/converters';
import { createDeepLTranslator } from '@fluentic/i18n-cli/translators';

// @ts-expect-error XML helpers are only public through /utils.
import { prepareXmlMessage as rootPrepare } from '@fluentic/i18n-cli';
// @ts-expect-error Converter types are only public through /utils.
import type { TranslatorXmlConverter as RootConverter } from '@fluentic/i18n-cli';
// @ts-expect-error Core helpers belong to the root.
import { defineTranslator as providerDefineTranslator } from '@fluentic/i18n-cli/translators';
// @ts-expect-error Core translator types belong to the root.
import type { Translator as ProviderTranslator } from '@fluentic/i18n-cli/translators';
// @ts-expect-error Shared provider options belong to the root.
import type { ProviderTranslatorOptions as SubpathOptions } from '@fluentic/i18n-cli/translators';
// @ts-expect-error Shared converter contracts belong to the root.
import type { Converter as SubpathConverter } from '@fluentic/i18n-cli/converters';
// @ts-expect-error Provider aliases have been removed.
import { deeplTranslate, googleTranslate } from '@fluentic/i18n-cli/translators';

const options: ProviderTranslatorOptions = { apiKeyEnv: 'DEEPL_API_KEY' };
const factory: ProviderTranslatorOptionsFactory = () => options;
const translator: Translator = filterTranslator(createDeepLTranslator(factory), { allow: ['fr'] });
const custom = defineTranslator({
  translate: (request: TranslationRequest): TranslationResult[] =>
    request.items.map(({ id, source }) => ({ id, translation: source })),
});
const converter: Converter = {
  name: 'custom',
  export: (input: ConverterInput): ConverterOutput => ({
    files: [{ path: 'messages.json', content: JSON.stringify(input.items) }],
  }),
  import: (_input: ConverterImportInput): TranslationRecord[] => [],
};
defineConfig({
  languages: { source: 'en', targets: ['fr'] },
  translator: [translator, custom],
  lint: {
    forbiddenMessages: ['Acme', { terms: ['Legacy', 'Internal'] }, { match: 'contains', terms: 'private-' }],
    parameterChecks: { msg: { skip: { terms: 'Hello {name}' } } },
  },
  converter: [
    converter,
    createJsonConverter(),
    createCsvConverter({ plural: false }),
    createXliffConverter(),
    createHandoffConverter(),
  ],
});

import {
  createContextualIcuToXmlConverter,
  createIcuToXmlConverter,
  createRawIcuConverter,
  createXmlToXmlConverter,
  IcuType,
  mapIcu,
  parseXml,
  prepareXmlDocument,
  prepareXmlMessage,
  stringifyXml,
  type TranslatorXmlConverter,
} from '@fluentic/i18n-cli/utils';

const format: TranslatorXmlConverter = createIcuToXmlConverter({ tag: 'x-<id>' });
const xml: TranslatorXmlOptions = {
  tag: createXmlToXmlConverter({ attr: 'ref=<id>' }),
  icu: {
    encode: (context) =>
      context.node.type === 'option'
        ? context.render({ tag: 'opt' })
        : format.encode(context),
    decode: ({ text }) => stringifyXml(parseXml(text)),
  },
};
defineTranslator({ xml, translate: custom.translate });
defineTranslator({ xml: { enabled: false, icu: createRawIcuConverter() }, translate: custom.translate });
const prepared = prepareXmlMessage('Hi {name}', {
  icu: createContextualIcuToXmlConverter({
    map: ({ node }) => node.type === 'pound' ? { tag: 'count' } : undefined,
    example: ({ node, defaultValue }) => node.type === 'argument' ? 'Alex' : defaultValue,
  }),
});
prepared.restore(prepared.text);
prepareXmlDocument('<b>Hi</b>', { tag: ({ render }) => render() });
mapIcu('Hi {name}', ({ node }) => {
  if (node.type === IcuType.argument) node.value = 'other';
});
// @ts-expect-error templates belong to converter factories
defineTranslator({ xml: { tag: { tag: 't' } }, translate: custom.translate });
// @ts-expect-error use xml instead of the removed tag option
defineTranslator({ tag: true, translate: custom.translate });

import type { PluralOptions, TranslationOptions } from '@fluentic/i18n-cli';
const plural: PluralOptions = { expand: true };
// @ts-expect-error Example customization belongs to the contextual converter.
const invalidPlural: PluralOptions = { example: () => 4 };
const translation: TranslationOptions = { batch: false, concurrency: 2, plural };
defineConfig({
  languages: { source: 'en', targets: ['hr'] },
  translation,
  translator: defineTranslator({ translate: custom.translate, plural: false }),
});
prepareXmlMessage('Hi', { targetLanguageId: 'hr', plural });
// @ts-expect-error provider callback is translate
defineTranslator({ translator: custom.translate });
// @ts-expect-error provider selection stays at the root
const misplaced: TranslationOptions = { translator: custom };
// @ts-expect-error use translator for the configured provider
defineConfig({ languages: { source: 'en', targets: ['hr'] }, translate: custom.translate });
// @ts-expect-error plural belongs under translation
defineConfig({ languages: { source: 'en', targets: ['hr'] }, plural: true });

const customFormat = defineConverter({
  name: 'custom-format',
  plural: { expand: false },
  export: ({ items }) => ({
    files: items.map(({ id, template, source }) => ({ path: id, content: template ?? source })),
  }),
});
defineConfig({ languages: { source: 'en', targets: ['hr'] }, converter: customFormat });
// @ts-expect-error use converter
defineConfig({ languages: { source: 'en', targets: ['hr'] }, convert: [customFormat] });
