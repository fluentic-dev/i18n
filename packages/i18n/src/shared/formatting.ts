import {
  isMessageDescriptor,
  isMessageDescriptorSchema,
  isMessageJsxSchema,
  isMessageSchemaValue,
  isMessageTagHandler,
} from '../core/types';
import type { JsxMessageParam, MessageFormatOptions, MessageSchema, MessageSchemaValue } from '../core/types';
import type { CompactMessage } from './compact';
import { getMessageData, normalizeMessage } from './message';
import { type Formats, getFormats, getRuntime, type Runtime } from './runtime';

type TagHandlers = Record<string, (chunks: unknown[]) => unknown>;
const unwrapTag = (chunks: unknown[]) => chunks;

export type Engine = (
  message: CompactMessage,
  languageId: string,
  formats: Partial<Formats>,
  values: Record<string, unknown>,
  compiled: boolean,
  tags?: TagHandlers,
) => unknown[];

export type Formatting = ReturnType<typeof createFormatting>;

export function createFormatting(
  engine: Engine,
  compiled = false,
  getCompiledId?: (context: string | null, message: string) => string,
) {
  const getMessageParts = (options: MessageFormatOptions, runtime = getRuntime(), jsx = false): unknown[] => {
    if (!runtime.ready) throw new Error('[i18n] runtime is not ready; await adapter initialization before rendering');

    const languageId = options.languageId ?? runtime.languageId;

    const descriptor = isMessageDescriptor(options.msg)
      ? getMessageData(options.msg)
      : { text: options.msg, context: null, schema: {}, compiled: undefined, boundParams: undefined };

    if (compiled && !descriptor.compiled) {
      throw new TypeError('[i18n] compiled runtime requires compiled messages; enable the Fluentic plugin');
    }

    const key = descriptor.compiled?.[0] ?? descriptor.text;

    const translated = runtime.translationsEnabled
      ? runtime.translationGetter?.({
        languageId,
        context: descriptor.compiled ? null : descriptor.context,
        message: key,
        getCompiledId: getCompiledId && !descriptor.compiled
          ? () => getCompiledId(descriptor.context, descriptor.text)
          : undefined,
      })
      : null;
    const compiledTranslation = typeof translated === 'object' && translated !== null && !Array.isArray(translated);
    if (compiled && typeof translated === 'string') {
      throw new TypeError('[i18n] compiled runtime requires compiled translations');
    }

    const message = compiledTranslation
      ? translated.compiled
      : translated ?? descriptor.compiled?.[1] ?? descriptor.text;
    const isCompiled = compiled || compiledTranslation || Array.isArray(message);
    const values: Record<string, unknown> = {};
    const params = { ...descriptor.boundParams, ...options.params };
    let tags: TagHandlers | undefined;
    const schema: MessageSchema = descriptor.schema;

    const resolve = (value: JsxMessageParam, key: string, expected?: MessageSchemaValue): unknown => {
      const jsxSchema = isMessageJsxSchema(expected);
      if (isMessageTagHandler(value) && !isMessageDescriptorSchema(expected) && !jsxSchema) return value;
      if (isMessageSchemaValue(value)) {
        throw new Error('[i18n] Message parameter schemas are only valid in t.msg(); pass a real value');
      }
      if (typeof value === 'function' && !isMessageTagHandler(value)) {
        return resolve(value({ languageId }), key, expected);
      }
      if (jsxSchema && (typeof value === 'string' || typeof value === 'number')) {
        (tags ??= Object.create(null))[key] = unwrapTag;
        return value;
      }
      if (runtime.isJsxElement?.(value)) {
        if (!options.params || !Object.hasOwn(options.params, key)) {
          throw new TypeError('[i18n] JSX elements must be supplied to t.jsx(), not bound with t.msg()');
        }
        if (!jsx) throw new TypeError('[i18n] t.text() received a JSX element; pass a string or number');
        if (!expected || jsxSchema) {
          if (runtime.tagElement) (tags ??= Object.create(null))[key] = runtime.tagElement(value);
          return value;
        }
      }
      if (jsxSchema) {
        const types = jsx ? 'a string, number, or JSX element' : 'a string or number';
        throw new TypeError('[i18n] Message parameter "' + key + '" must be ' + types);
      }
      if (value !== undefined && isMessageDescriptorSchema(expected) && !isMessageDescriptor(value)) {
        throw new Error('[i18n] Message parameter "' + key + '" must be a MessageDescriptor');
      }
      if (isMessageDescriptor(value)) {
        if (expected === String) throw new Error('[i18n] Message parameter "' + key + '" must be a String');
        return getText({ msg: value, languageId }, runtime);
      }
      if (jsx && value && typeof value === 'object' && !(value instanceof Date) && !expected) {
        throw new TypeError(
          '[i18n] Unsupported JSX parameter "' + key + '"; wrap JSX children in an element or fragment',
        );
      }

      return value;
    };

    for (const [key, value] of Object.entries(params)) values[key] = resolve(value, key, schema[key]);
    values.break = jsx ? runtime.jsxLineBreak : '\n';

    for (const [key, expected] of Object.entries(descriptor.schema)) {
      if (key !== 'break' && params[key] === undefined) {
        throw new Error('[i18n] Missing required message parameter: ' + key);
      }

      const value = values[key];

      const valid = expected === String || isMessageDescriptorSchema(expected)
        ? typeof value === 'string'
        : expected === Number
        ? typeof value === 'number'
        : expected === Boolean
        ? typeof value === 'boolean'
        : expected === Date
        ? value instanceof Date && !Number.isNaN(value.getTime())
        : true;

      if (!valid) {
        throw new Error('[i18n] Message parameter "' + key + '" must be a ' + (expected as { name: string; }).name);
      }
    }

    return engine(
      typeof message === 'string' ? normalizeMessage(message) : message,
      languageId,
      getFormats(runtime, languageId),
      values,
      isCompiled,
      tags,
    );
  };

  const getText = (options: MessageFormatOptions, runtime = getRuntime()): string => {
    const parts = getMessageParts(options, runtime);

    if (parts.some((part) => typeof part !== 'string')) {
      throw new Error('[i18n] t.text() received a non-text rich value; use t.jsx() instead');
    }

    return parts.join('');
  };

  const getJsx = (options: MessageFormatOptions): unknown => {
    const runtime = getRuntime();

    if (!runtime.jsxHandler) throw new Error('[i18n] JSX renderer is not configured; initialize a platform adapter');
    // Capture notranslate at element creation, not at React's later render.
    const enabled = runtime.translationsEnabled;

    return runtime.jsxHandler(
      options,
      (current = getRuntime()) =>
        getMessageParts(options, enabled ? current : { ...current, translationsEnabled: false }, true),
    );
  };

  return { getText, getJsx, getMessageParts, formatMessage: getText };
}
