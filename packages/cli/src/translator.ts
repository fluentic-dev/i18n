import { validateXml } from './translator-xml';
import type { DefinedTranslator, TranslationRequest, Translator, TranslatorOptions } from './types';

/** Invoke a translator with an already prepared request. */
export function applyTranslator(translator: Translator, request: TranslationRequest) {
  return typeof translator === 'function' ? translator(request) : translator.translate(request);
}

export function defineTranslator(options: TranslatorOptions): DefinedTranslator {
  validateXml(options, 'translator');
  const batch = options.batch === false ? false : options.batch ?? 50;
  if (batch !== false && (!Number.isInteger(batch) || batch < 1)) {
    throw new Error('Translator batch must be a positive integer or false');
  }
  const concurrency = options.concurrency === undefined ? 1 : options.concurrency;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error('Translator concurrency must be a positive integer');
  }
  return Object.freeze({
    concurrency,
    translate: options.translate,
    support: options.support,
    batch,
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
