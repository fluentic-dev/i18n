import type { DeepLTranslatorOptions, DefinedTranslator, TranslationRequest } from './types';

// Preserve built-in provider behavior across filterTranslator and object spreads,
// even when the config and CLI load different copies of this module.
export const providerDefaults = Symbol.for('@fluentic/i18n-cli/providerDefaults');
export type ProviderDefaults = {
  [providerDefaults]?: (
    env: TranslationRequest['env'],
  ) => Pick<DeepLTranslatorOptions, 'sourceContext' | 'fixPlaceholders'>;
};

export function resolveProvider(translator: DefinedTranslator & ProviderDefaults, env: TranslationRequest['env']) {
  const defaults = translator[providerDefaults]?.(env);
  return {
    ...translator,
    sourceContext: translator.sourceContext ?? defaults?.sourceContext,
    xml: defaults && typeof translator.xml === 'object'
      ? { fixPlaceholders: defaults.fixPlaceholders ?? true, ...translator.xml }
      : translator.xml,
    sharedContext: Boolean(defaults),
  };
}
