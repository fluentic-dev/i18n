import type { Translator } from './types';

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
    if (
      provider.batch !== undefined && provider.batch !== false &&
      (!Number.isInteger(provider.batch) || provider.batch < 1)
    ) fail(`${field}.batch`, 'must be a positive integer or false');
    if (
      provider.concurrency !== undefined && (!Number.isSafeInteger(provider.concurrency) || provider.concurrency < 1)
    ) {
      fail(`${field}.concurrency`, 'must be a positive integer');
    }
    if (provider.tag !== undefined && typeof provider.tag !== 'boolean') fail(`${field}.tag`, 'must be a boolean');
  }
}
