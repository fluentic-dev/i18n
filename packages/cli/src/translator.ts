import { type ProviderDefaults, providerDefaults } from './provider';
import { validateXml } from './translator-xml';
import type { DefinedTranslator, TranslationRequest, Translator, TranslatorOptions } from './types';
import { validateTranslationOptions } from './validate-translators';

/** Invoke a translator with an already prepared request. */
export function applyTranslator(translator: Translator, request: TranslationRequest) {
  return typeof translator === 'function' ? translator(request) : translator.translate(request);
}

export function defineTranslator(options: TranslatorOptions): DefinedTranslator {
  validateXml(options, 'translator');
  validateTranslationOptions(options, 'translator');
  if (typeof options.translate !== 'function') throw new Error('translator.translate must be a function');
  const defaults = (options as ProviderDefaults)[providerDefaults];
  return Object.freeze({
    ...(defaults && { [providerDefaults]: defaults }),
    concurrency: options.concurrency ?? 1,
    plural: options.plural,
    translate: options.translate,
    support: options.support,
    context: options.context,
    sourceContext: options.sourceContext,
    batch: options.batch ?? 50,
    xml: options.xml ?? false,
  });
}

export type TranslatorFilterOptions = {
  /** Target language IDs to allow. Omit to match every target outside the deny list. */
  allow?: readonly string[];
  /** Target language IDs to deny. Takes precedence over allow. */
  deny?: readonly string[];
  /** Skip the wrapped translator's support check for targets that pass this filter. */
  force?: boolean;
};

/** Restrict a translator's supported target languages using case-insensitive, exact IDs. */
export function filterTranslator(translator: Translator, options: TranslatorFilterOptions): DefinedTranslator {
  const provider: TranslatorOptions = typeof translator === 'function' ? { translate: translator } : translator;
  const force = options.force === true;
  const allow = options.allow && new Set(options.allow.map((id) => id.toLowerCase()));
  const deny = new Set(options.deny?.map((id) => id.toLowerCase()));

  return defineTranslator({
    ...provider,
    support: (request) => {
      const target = request.targetLanguageId.toLowerCase();
      if ((allow && !allow.has(target)) || deny.has(target)) return false;
      if (force) return true;
      return provider.support ? provider.support(request) : true;
    },
  });
}
