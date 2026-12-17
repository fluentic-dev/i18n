import { validateXml } from './translator-xml';
import type { TranslationOptions, Translator, TranslatorOptions } from './types';

export function validateTranslators(configured: Translator | Translator[] | undefined, name: string): void {
  if (configured === undefined) return;
  const fail = (field: string, expected: string): never => {
    throw new Error(`Invalid i18n config: ${field} ${expected}. Check your config file.`);
  };
  const providers = Array.isArray(configured) ? configured : [configured];
  for (const [index, provider] of providers.entries()) {
    if (typeof provider === 'function') continue;
    const field = `${name}[${index}]`;
    if (
      !provider || typeof provider !== 'object' || Array.isArray(provider) || typeof provider.translate !== 'function'
    ) {
      fail(field, 'must be a callback or a translator with a translate function');
    }
    if (provider.support !== undefined && typeof provider.support !== 'function') {
      fail(`${field}.support`, 'must be a function');
    }
    validateTranslationOptions(provider, field);
    validateXml(provider, field);
  }
}

export function validateTranslationOptions(
  options: TranslationOptions & Pick<TranslatorOptions, 'context'>,
  field: string,
) {
  if (options.context !== undefined && typeof options.context !== 'string' && typeof options.context !== 'function') {
    throw new Error(field + '.context must be a string or function');
  }
  const { batch, concurrency, plural } = options;
  if (batch !== undefined && batch !== false && (!Number.isSafeInteger(batch) || batch < 1)) {
    throw new Error(field + '.batch must be a positive integer or false');
  }
  if (concurrency !== undefined && (!Number.isSafeInteger(concurrency) || concurrency < 1)) {
    throw new Error(field + '.concurrency must be a positive integer');
  }
  if (plural === undefined || typeof plural === 'boolean') return;
  if (!plural || typeof plural !== 'object' || Array.isArray(plural)) {
    throw new Error(field + '.plural must be a boolean or options object');
  }
  for (const [key, value] of Object.entries(plural)) {
    if (!['enabled', 'expand'].includes(key)) {
      throw new Error(field + '.plural.' + key + ' is not supported');
    }
    if (value !== undefined && typeof value !== 'boolean') {
      throw new Error(field + '.plural.' + key + ' must be a boolean');
    }
  }
}
