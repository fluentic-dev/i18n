import { IntlMessageFormat } from 'intl-messageformat';
import { createFormatting } from '../shared/formatting';
import { messageHash } from '../shared/hash';
import { interpret } from '../shared/interpreter';

const cache = new Map<string, IntlMessageFormat>();
type MessageAst = ReturnType<IntlMessageFormat['getAst']>;

// FormatJS uses one values map for arguments and tags. Give adapted tags their own keys
// so the same parameter can still be interpolated as an argument elsewhere in a message.
// A slash cannot appear in an ICU argument or tag name.
const tagKey = (name: string) => '/' + name;
function keyAdaptedTags(ast: MessageAst, tags: Set<string>): MessageAst {
  return ast.map((part) => {
    if ('children' in part) {
      return {
        ...part,
        value: tags.has(part.value) ? tagKey(part.value) : part.value,
        children: keyAdaptedTags(part.children, tags),
      };
    }
    if ('options' in part) {
      const options = Object.fromEntries(
        Object.entries(part.options).map((
          [key, option],
        ) => [key, { ...option, value: keyAdaptedTags(option.value, tags) }]),
      );
      return { ...part, options };
    }
    return part;
  });
}
const formatting = /* @__PURE__ */ createFormatting(
  (message, languageId, formats, values, compiled, tags) => {
    if (compiled) return interpret(message, languageId, formats, values, true, tags);
    if (typeof message !== 'string') throw new TypeError('[i18n] invalid translation');

    const tagNames = tags && Object.keys(tags).sort();
    const key = JSON.stringify([message, languageId, formats, tagNames]);
    const intlFormats = formats as ConstructorParameters<typeof IntlMessageFormat>[2];

    let formatter = cache.get(key);

    if (!formatter) {
      formatter = new IntlMessageFormat(message, languageId, intlFormats);
      if (tagNames) {
        const ast = keyAdaptedTags(formatter.getAst(), new Set(tagNames));
        formatter = new IntlMessageFormat(ast, languageId, intlFormats);
      }
      if (cache.size >= 500) cache.delete(cache.keys().next().value!);
      cache.set(key, formatter);
    }

    if (tags) {
      for (const [name, handler] of Object.entries(tags)) values[tagKey(name)] = handler;
    }

    return formatter.formatToParts(values as Parameters<IntlMessageFormat['formatToParts']>[0]).map((part) =>
      part.value
    );
  },
  false,
  (context, message) => messageHash(context ? `${context}\0${message}` : message),
);
export * from '../shared/runtime';

export const getText = (...args: Parameters<typeof formatting.getText>) => formatting.getText(...args);
export const getJsx = (...args: Parameters<typeof formatting.getJsx>) => formatting.getJsx(...args);
export const getMessageParts = (...args: Parameters<typeof formatting.getMessageParts>) =>
  formatting.getMessageParts(...args);
export const formatMessage = getText;
