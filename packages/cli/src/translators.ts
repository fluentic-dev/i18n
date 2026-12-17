import { DiagnosticError } from './errors';
import { type ProviderDefaults, providerDefaults } from './provider';
import {
  deeplBetaSourceLanguages,
  deeplBetaTargetLanguages,
  deeplSourceLanguages,
  deeplTargetLanguages,
  googleLanguages,
} from './provider-languages';
import { defineTranslator } from './translator';
import { createContextualIcuToXmlConverter } from './translator-xml';
import type {
  DeepLTranslatorOptions,
  DefinedTranslator,
  ProviderTranslatorOptions,
  ProviderTranslatorOptionsFactory,
  TranslationRequest,
  Translator,
  TranslatorOptions,
} from './types';
import { validateSourceContext } from './validate-translators';

type ProviderOptions<T extends ProviderTranslatorOptions = ProviderTranslatorOptions> =
  | T
  | ProviderTranslatorOptionsFactory<T>;

export function createGoogleTranslator(options?: ProviderOptions): Translator {
  return defineTranslator({
    batch: 50,
    xml: false,
    support: (request) => supportsLanguages(request, options, googleLanguages, googleLanguages),
    translate: async ({ items, sourceLanguageId, targetLanguageId, env }) => {
      const resolved = resolveOptions(options, env);
      const key = resolved.apiKey ?? env(resolved.apiKeyEnv ?? 'GOOGLE_TRANSLATE_API_KEY');
      const endpoint = resolved.endpoint ?? 'https://translation.googleapis.com/language/translate/v2';
      const url = providerUrl(endpoint);
      url.searchParams.set('key', key);
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          q: items.map((item) => item.source),
          source: sourceLanguageId,
          target: targetLanguageId,
          format: 'text',
        }),
      });
      if (!response.ok) throw providerError('Google Translate', response.status);
      const body = await response.json().catch(() => {
        throw new Error('Translation service returned invalid JSON. Check the configured endpoint and try again.');
      }) as { data?: { translations?: Array<{ translatedText?: string; }>; }; };
      const translations = body.data?.translations;
      if (
        !Array.isArray(translations) || translations.length !== items.length ||
        translations.some((item) => !item || typeof item.translatedText !== 'string')
      ) {
        throw new Error('Google Translate returned an unexpected response');
      }
      return items.map((item, index) => ({ id: item.id, translation: translations[index].translatedText ?? '' }));
    },
  });
}

export function createDeepLTranslator(options?: ProviderOptions<DeepLTranslatorOptions>): DefinedTranslator {
  const provider = {
    batch: 50,
    sourceContext: typeof options === 'function' ? undefined : options?.sourceContext,
    [providerDefaults]: (env: TranslationRequest['env']) => resolveOptions(options, env),
    xml: {
      ...(typeof options !== 'function' && { fixPlaceholders: options?.fixPlaceholders ?? true }),
      icu: createContextualIcuToXmlConverter({
        mappings: { option: { tag: 'option' } },
        // DeepL can drop the entire inline element around {0} in Croatian.
        example: ({ defaultValue }) => defaultValue === '{0}' ? '{arg0}' : defaultValue,
      }),
    },
    support: (request) =>
      supportsLanguages(request, options, deeplSourceLanguages, deeplTargetLanguages, {
        sources: deeplBetaSourceLanguages,
        targets: deeplBetaTargetLanguages,
      }),
    translate: async ({ items, sourceLanguageId, targetLanguageId, env, context }) => {
      const resolved = resolveOptions(options, env);
      const key = resolved.apiKey ?? env(resolved.apiKeyEnv ?? 'DEEPL_API_KEY');
      const endpoint = resolved.endpoint ?? 'https://api-free.deepl.com/v2/translate';
      const response = await fetch(providerUrl(endpoint), {
        method: 'POST',
        headers: { Authorization: `DeepL-Auth-Key ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: items.map((item) => item.source),
          context,
          tag_handling_version: 'v2',
          tag_handling: 'xml',
          non_splitting_tags: ['icu', 'tag'],
          splitting_tags: ['option'],
          source_lang: sourceLanguageId.toUpperCase(),
          target_lang: targetLanguageId.toUpperCase(),
        }),
      });
      if (!response.ok) throw providerError('DeepL', response.status);
      const body = await response.json().catch(() => {
        throw new Error('Translation service returned invalid JSON. Check the configured endpoint and try again.');
      }) as { translations?: Array<{ text?: string; }>; };
      const translations = body.translations;
      if (
        !Array.isArray(translations) || translations.length !== items.length ||
        translations.some((item) => !item || typeof item.text !== 'string')
      ) {
        throw new Error('DeepL returned an unexpected response');
      }
      return items.map((item, index) => ({
        id: item.id,
        translation: translations[index].text ?? '',
      }));
    },
  } satisfies TranslatorOptions & ProviderDefaults;
  return defineTranslator(provider);
}

function supportsLanguages(
  request: TranslationRequest,
  options: ProviderOptions<DeepLTranslatorOptions> | undefined,
  sources: ReadonlySet<string>,
  targets: ReadonlySet<string>,
  beta?: { sources: ReadonlySet<string>; targets: ReadonlySet<string>; },
): boolean {
  const source = request.sourceLanguageId.toLowerCase();
  const target = request.targetLanguageId.toLowerCase();
  if (sources.has(source) && targets.has(target)) return true;
  const resolved = resolveOptions(options, request.env);
  const extra = new Set(resolved.extraSupportedLanguages?.map((code) => code.trim().toLowerCase()));
  const preview = resolved.enableBetaLanguages ? beta : undefined;
  return Boolean(
    (sources.has(source) || extra.has(source) || preview?.sources.has(source)) &&
      (targets.has(target) || extra.has(target) || preview?.targets.has(target)),
  );
}

function resolveOptions(
  options: ProviderOptions<DeepLTranslatorOptions> | undefined,
  env: (name: string) => string,
): DeepLTranslatorOptions {
  const value = typeof options === 'function' ? options({ env }) : options ?? {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid translator options. Return an options object from the provider factory.');
  }
  for (const field of ['apiKey', 'apiKeyEnv', 'endpoint'] as const) {
    if (value[field] !== undefined && (typeof value[field] !== 'string' || !value[field].trim())) {
      throw new Error(`Invalid translator option "${field}". Use a non-empty string.`);
    }
  }
  const extra = value.extraSupportedLanguages;
  if (
    extra !== undefined &&
    (!Array.isArray(extra) || !Array.from(extra).every((code) => typeof code === 'string' && code.trim()))
  ) {
    throw new Error('Invalid translator option "extraSupportedLanguages". Use an array of non-empty language IDs.');
  }
  validateSourceContext(value.sourceContext, 'provider');
  if (value.fixPlaceholders !== undefined && typeof value.fixPlaceholders !== 'boolean') {
    throw new Error('Invalid translator option "fixPlaceholders". Use a boolean.');
  }
  if (value.enableBetaLanguages !== undefined && typeof value.enableBetaLanguages !== 'boolean') {
    throw new Error('Invalid translator option "enableBetaLanguages". Use a boolean.');
  }
  return value;
}

function providerUrl(endpoint: string): URL {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
    return url;
  } catch {
    throw new Error('Invalid translator endpoint. Use a full http:// or https:// URL.');
  }
}

function providerError(provider: string, status: number): Error {
  const advice = status === 401 || status === 403
    ? 'Check your API key and service permissions.'
    : status === 429
    ? 'Rate limit reached. Wait before retrying, or check your quota.'
    : status === 456
    ? 'Translation quota exceeded. Check your plan and usage.'
    : status >= 500
    ? 'The service is temporarily unavailable. Try again later.'
    : 'Check the language pair, request size, and configured endpoint.';
  const [reason, ...next] = advice.split('. ');
  return new DiagnosticError(`${provider} request failed (HTTP ${status}). ${advice}`, {
    Provider: provider,
    HTTP: String(status),
    Reason: next.length ? reason : `${provider} request failed`,
    Next: next.length ? next.join('. ') : advice,
  });
}
