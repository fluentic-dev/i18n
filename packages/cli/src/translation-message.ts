import { type MessageFormatElement, TYPE } from '@formatjs/icu-messageformat-parser';
import type { Element } from '@xmldom/xmldom';
import { validateAutoTranslation, validateRawTranslation } from './catalog-validation';
import { escapeIcu, escapeXml, parseIcu, parseXml, stringifyXml } from './message-utils';
import {
  createIcuToXmlConverter,
  createXmlToXmlConverter,
  elementWriter,
  isRawIcu,
  validateXml,
} from './translator-xml';
import type { TranslatorXmlConverter, XmlCodec, XmlConverterContext, XmlConverterNode } from './translator-xml-types';
import type { TranslationOptions, TranslatorXmlOptions } from './types';
import { validateTranslationOptions } from './validate-translators';

type Slot = {
  data: XmlConverterNode;
  source: string;
  open: string;
  close: string;
  children: Part[];
};
type Part = Slot | { text: string; plural: boolean; };

// Prefer small integers, then try fractions and the million forms used by Romance languages.
const samples = [
  1,
  2,
  3,
  4,
  5,
  0,
  ...Array.from({ length: 195 }, (_, i) => i + 6),
  1.5,
  0.1,
  2.1,
  1000,
  1000000,
  2000000,
];
const categoryOrder = ['zero', 'one', 'two', 'few', 'many', 'other'];

function pluralExamples(
  locale: string,
  type: Intl.PluralRuleType,
  offset: number,
  keys: string[],
  sourceLocale?: string,
) {
  const rules = new Intl.PluralRules(locale.replaceAll('_', '-'), { type });
  const categories = new Set<string>(rules.resolvedOptions().pluralCategories);
  const exact = new Set(keys.filter((key) => key.startsWith('=')).map((key) => Number(key.slice(1))));
  const sourceRules = sourceLocale ? new Intl.PluralRules(sourceLocale.replaceAll('_', '-'), { type }) : undefined;
  const examples = new Map<string, number>();
  const matched = new Set<string>();
  for (const n of samples) {
    if (exact.has(n + offset)) continue;
    const category = rules.select(n);
    const agrees = !sourceRules || sourceRules.select(n) === category;
    if (
      !examples.has(category) || (agrees && !matched.has(category)) ||
      (category === 'few' && n === 3 && (agrees || !matched.has(category)))
    ) examples.set(category, n);
    if (agrees) matched.add(category);
    if (matched.size === categories.size && n !== 2) break;
  }
  function sourceKey(category: string) {
    const n = examples.get(category);
    if (n === undefined || !sourceRules || category.startsWith('=')) return category;
    const key = sourceRules.select(n);
    return keys.includes(key) ? key : 'other';
  }
  return { categories, examples, sourceKey };
}

// Only local slots contain ICU syntax. Even user tags named "icu" become rich slots.
function template(
  source: string,
  locale: string | undefined,
  raw: boolean,
  pluralOption: TranslationOptions['plural'],
  sourceLocale?: string,
) {
  const options = typeof pluralOption === 'object' ? pluralOption : { enabled: pluralOption ?? !raw };
  let next = 0;
  function build(elements: MessageFormatElement[], plural?: { key: string; offset: number; sample?: number; }): Part[] {
    return elements.map((element): Part => {
      const { start, end } = element.location!;
      if (element.type === TYPE.literal) {
        return { text: raw ? source.slice(start.offset, end.offset) : element.value, plural: !!plural };
      }
      const id = String(next++);
      const fragment = source.slice(start.offset, end.offset);
      if (element.type === TYPE.tag) {
        return {
          data: { type: 'tag', id, name: element.value },
          source: fragment,
          open: `<${element.value}>`,
          close: `</${element.value}>`,
          children: build(element.children, plural),
        };
      }
      if (element.type === TYPE.plural || element.type === TYPE.select) {
        const rules = options.enabled !== false && locale && element.type === TYPE.plural
          ? pluralExamples(
            locale,
            element.pluralType ?? 'cardinal',
            element.offset,
            Object.keys(element.options),
            sourceLocale,
          )
          : undefined;
        // Numeric select keys can be enumerated out of source order.
        const entries = Object.entries(element.options).sort(([, a], [, b]) =>
          a.location!.start.offset - b.location!.start.offset
        );
        const [firstKey, firstOption] = entries[0];
        const prefix = source.slice(start.offset, firstOption.location!.start.offset).trimEnd();
        const open = prefix.slice(0, -firstKey.length);
        let cursor = start.offset + open.length;
        const children: Slot[] = [];
        for (const [key, option] of entries) {
          const location = option.location!;
          const selector = source.slice(cursor, location.start.offset + 1);
          cursor = location.end.offset;
          if (rules && !key.startsWith('=') && !rules.categories.has(key)) continue;
          // Give every target form its own bindings, including nested ICU and rich tags.
          const missing = rules && options.expand !== false && key === 'other'
            ? categoryOrder.filter((k) => rules.categories.has(k) && !Object.hasOwn(element.options, k))
            : [];
          for (const branch of [...missing, key]) {
            if (next > 10000) throw new Error('ICU message exceeds the expanded placeholder limit');
            const header = branch !== key
              ? ' ' + branch + ' {'
              : missing.length
              ? ' ' + selector.trimStart()
              : selector;
            const input = element.options[rules?.sourceKey(branch) ?? branch] ?? option;
            const span = input.location!;
            children.push({
              data: { type: 'option', id: String(next++), key: branch },
              source: header.trimStart() + source.slice(span.start.offset + 1, span.end.offset),
              open: children.length ? header : header.trimStart(),
              close: '}',
              children: build(
                input.value,
                element.type === TYPE.plural
                  ? { key: branch, offset: element.offset, sample: rules?.examples.get(branch) }
                  : undefined,
              ),
            });
          }
        }
        const data: XmlConverterNode = element.type === TYPE.select
          ? { type: 'select', id, name: element.value }
          : {
            type: element.pluralType === 'ordinal' ? 'selectordinal' : 'plural',
            id,
            name: element.value,
            offset: element.offset,
          };
        return { data, source: fragment, open, close: source.slice(cursor, end.offset), children };
      }
      const open = fragment;
      const data: XmlConverterNode = element.type === TYPE.pound
        ? { type: 'pound', id, ...plural! }
        : element.type === TYPE.argument
        ? { type: 'argument', name: element.value, id }
        : {
          type: element.type === TYPE.number ? 'number' : element.type === TYPE.date ? 'date' : 'time',
          name: element.value,
          id,
          style: open.split(',').slice(2).join(',').slice(0, -1).trim() || undefined,
        };
      return { data, source: fragment, open, close: '', children: [] };
    });
  }
  // Flatten raw ICU syntax into text, retaining rich tags at any nesting depth.
  function flatten(parts: Part[]): Part[] {
    return parts.flatMap((part): Part[] => {
      if ('text' in part) return [part];
      const children = flatten(part.children);
      if (part.data.type === 'tag') return [{ ...part, children }];
      return [{ text: part.open, plural: false }, ...children, { text: part.close, plural: false }];
    });
  }
  const parts = build(parseIcu(source));
  return raw ? flatten(parts) : parts;
}

function rawText(parts: Part[]): string {
  return parts.map((part) => 'text' in part ? part.text : part.open + rawText(part.children) + part.close).join('');
}

/** Build target plural branches while preserving the original ICU spelling and quoted literals. */
export function adaptIcuPlurals(source: string, { sourceLanguageId, targetLanguageId, plural = true }: {
  sourceLanguageId?: string;
  targetLanguageId: string;
  plural?: TranslationOptions['plural'];
}) {
  validateTranslationOptions({ plural }, 'message');
  if (
    !plural || (typeof plural === 'object' && plural.enabled === false) ||
    !/,\s*(plural|selectordinal)\s*,/.test(source)
  ) return source;
  const adapted = rawText(template(source, targetLanguageId, true, plural, sourceLanguageId));
  if (adapted !== source) validateAutoTranslation(source, adapted);
  return adapted;
}

// Include shared words such as "not changed" in each subject's translation.
// Keep punctuation and following arguments in the original scope.
function expandPluralPhrase(parts: Part[]) {
  const [choice, tail] = parts;
  if (
    !choice || !('data' in choice) || !['plural', 'selectordinal'].includes(choice.data.type) ||
    !tail || !('text' in tail)
  ) return;
  const phrase = tail.text.match(/^\s+[\p{L}\p{M} '’-]+(?=[:.!?])/u)?.[0];
  if (!phrase?.trim()) return;
  const branches = choice.children.filter((p): p is Slot => 'data' in p);
  if (!branches.every((branch) => branch.children.length && 'text' in branch.children[branch.children.length - 1])) {
    return;
  }
  for (const branch of branches) branch.children.push({ text: phrase, plural: true });
  tail.text = tail.text.slice(phrase.length);
}

function invalid(): never {
  throw new Error('Invalid XML or changed protected placeholder');
}

function identity(node: Element) {
  return JSON.stringify([node.tagName, ...Array.from(node.attributes).map((a) => [a.name, a.value]).sort()]);
}

function codec(value: TranslatorXmlConverter): XmlCodec {
  return typeof value === 'function' ? { encode: value } : value;
}

type Binding = {
  slot: Slot;
  context: XmlConverterContext;
  example?: string;
  decode?: XmlCodec['decode'];
};

function fixPlaceholderExamples(node: Element, parts: Part[], bindings: Map<string, Binding>) {
  // A literal brace in this scope could belong to the translation itself.
  const literalBraces = parts.some((part) => 'text' in part && /[{}]/.test(part.text));
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType !== 1 || child.childNodes.length !== 1 || child.firstChild?.nodeType !== 3) continue;
    const binding = bindings.get(identity(child as Element));
    const example = binding?.example;
    const text = child.textContent ?? '';
    if (binding?.decode || !example || text.includes(example) || !/^\{[^{}\s]+\}$/.test(example)) continue;

    // DeepL can return {<icu id="0">arg0}</icu>. Only borrow a delimiter
    // from adjacent text, and commit both edits after verifying the full ID.
    const before = child.previousSibling;
    const after = child.nextSibling;
    const left = !text.includes('{');
    const right = !text.includes('}');
    if (literalBraces && (left || right)) continue;
    const prefix = before?.nodeType === 3 ? before.nodeValue ?? '' : '';
    const suffix = after?.nodeType === 3 ? after.nodeValue ?? '' : '';
    if (left && !/\{\s*$/.test(prefix)) continue;
    if (right && !/^\s*\}/.test(suffix)) continue;
    const candidate = (left ? '{' : '') + text + (right ? '}' : '');
    const match = /^([^{}]*)\{([^{}]*)\}([^{}]*)$/.exec(candidate);
    if (!match || match[2].trim() !== example.slice(1, -1)) continue;
    if (left && before) before.textContent = prefix.slice(0, prefix.lastIndexOf('{'));
    if (right && after) after.textContent = suffix.slice(suffix.indexOf('}') + 1);
    child.textContent = match[1] + example + match[3];
  }
}

function xmlMessage(parts: Part[], options: TranslatorXmlOptions, document = false) {
  const tag = codec(options.tag ?? createXmlToXmlConverter());
  const icu = codec(options.icu ?? createIcuToXmlConverter());
  const raw = isRawIcu(options.icu);
  if (icu.expandPluralPhrases) expandPluralPhrase(parts);
  const bindings = new Map<string, Binding>();

  function encode(part: Part): string {
    if ('text' in part) return escapeXml(part.text);
    const node = part.data;
    const format = node.type === 'tag' ? tag : icu;
    const container = ['tag', 'option', 'plural', 'selectordinal', 'select'].includes(node.type);
    const children = container ? part.children.map(encode).join('') : undefined;
    let generated: { xml: string; key: string; example?: string; } | undefined;
    const context: XmlConverterContext = {
      text: part.source,
      node: Object.freeze(node),
      children,
      render({ example, ...template } = {}) {
        if (container && example !== undefined) throw new Error('Only leaf placeholders can have examples');
        const write = elementWriter(template, node.type === 'tag' ? 'tag' : 'icu');
        generated = { ...write(node.id, children ?? (example ? escapeXml(example) : undefined)), example };
        return generated.xml;
      },
    };
    const xml = format.encode(context);
    // Templates already know their identity. Parse only handwritten XML fragments.
    let key: string;
    let example: string | undefined;
    if (generated && generated.xml === xml) {
      ({ key, example } = generated);
    } else {
      const wrapper = parseXml(xml);
      if (container) {
        if (wrapper.childNodes.toString() !== (children ? parseXml(`<m>${children}</m>`).childNodes.toString() : '')) {
          throw new Error('XML converters must preserve children exactly');
        }
      } else if (wrapper.hasChildNodes()) {
        if (wrapper.childNodes.length !== 1 || wrapper.firstChild?.nodeType !== 3) invalid();
        example = wrapper.textContent || undefined;
      }
      key = identity(wrapper);
    }
    if (bindings.has(key)) throw new Error('XML converters must produce unique placeholder identities');
    bindings.set(key, { slot: part, context, example, decode: format.decode });
    return xml;
  }

  function restoreExample(node: Element, slot: Slot, example: string, plural: boolean) {
    if (node.childNodes.length !== 1 || node.firstChild?.nodeType !== 3) invalid();
    const text = node.textContent ?? '';
    // DeepL localizes decimal marks and digit grouping inside protected sample elements.
    let value = text;
    if (slot.data.type === 'pound') {
      if (/^-?\d+\.\d+$/.test(example)) value = text.replace(example.replace('.', ','), example);
      if (/^\d{7,}$/.test(example)) {
        value = text.replace(
          /\d{1,3}([.,\p{Zs}])\d{3}(?:\1\d{3})+/gu,
          (group) => group.replace(/\D/g, '') === example ? example : group,
        );
      }
    }
    const pieces = value.split(example);
    if (pieces.length === 2 && !pieces.some((piece) => /[{}\d]/.test(piece))) {
      return escapeIcu(pieces[0], plural) + slot.open + escapeIcu(pieces[1], plural);
    }
    // Providers sometimes spell out numeric samples, e.g. German "einer".
    if (slot.data.type === 'pound' && /^-?\d+$/.test(example) && /^\p{L}+$/u.test(text)) return slot.open;
    return invalid();
  }

  function decode(node: Element, parts: Part[], choice = false, plural = false): string {
    if (options.fixPlaceholders && !choice) fixPlaceholderExamples(node, parts, bindings);
    const slots = parts.filter((p): p is Slot => 'data' in p);
    const pending = new Set(slots);
    const literal = (value: string) => document ? escapeXml(value) : raw ? value : escapeIcu(value, plural);
    let result = '';
    let hasText = false;
    let index = 0;
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        const value = child.nodeValue ?? '';
        if (choice) {
          if (value.trim()) invalid();
        } else {
          if (value.trim()) hasText = true;
          result += literal(value);
        }
        continue;
      }
      if (child.nodeType !== 1) invalid();
      let element = child as Element;
      const key = identity(element);
      const binding = bindings.get(key);
      if (!binding || !pending.delete(binding.slot)) invalid();
      const { slot, context, example } = binding;
      if (choice && slot !== slots[index++]) invalid();
      if (binding.decode) {
        element = parseXml(binding.decode({ ...context, text: stringifyXml(element) }));
        if (identity(element) !== key) invalid();
      }
      if (example) {
        result += restoreExample(element, slot, example, plural);
        continue;
      }
      if (context.children === undefined && element.hasChildNodes()) invalid();
      const kind = slot.data.type;
      const isChoice = kind === 'plural' || kind === 'selectordinal' || kind === 'select';
      const insidePlural = kind === 'plural' || kind === 'selectordinal' || (kind !== 'select' && plural);
      const content = decode(element, slot.children, isChoice, insidePlural);
      // Keep articles and prepositions outside tags that only format one argument.
      const only = slot.children[0];
      if (kind === 'tag' && slot.children.length === 1 && 'data' in only && !only.close && !document && !raw) {
        const at = content.indexOf(only.open);
        if (at < 0) invalid();
        result += content.slice(0, at) + slot.open + only.open + slot.close + content.slice(at + only.open.length);
      } else result += slot.open + content + slot.close;
    }
    if (pending.size || (!hasText && parts.some((p) => 'text' in p && p.text.trim()))) invalid();
    return result;
  }
  return {
    text: `<m>${parts.map(encode).join('')}</m>`,
    restore(value: string) {
      const root = parseXml(value);
      if (root.tagName !== 'm' || root.attributes.length) invalid();
      return decode(root, parts);
    },
  };
}

/** Protect one ICU message. Keep this result together with its provider response. */
export function prepareXmlMessage(
  source: string,
  options: Pick<TranslatorXmlOptions, 'tag' | 'icu' | 'fixPlaceholders'> & Pick<TranslationOptions, 'plural'> & {
    targetLanguageId?: string;
    sourceLanguageId?: string;
  } = {},
) {
  validateXml({ xml: options }, 'message');
  validateTranslationOptions({ plural: options.plural }, 'message');
  const raw = isRawIcu(options.icu);
  const message = xmlMessage(
    template(source, options.targetLanguageId, raw, options.plural, options.sourceLanguageId),
    options,
  );
  return {
    text: message.text,
    restore(value: string) {
      const translation = message.restore(value);
      validateAutoTranslation(source, translation);
      if (raw) validateRawTranslation(source, translation, options.targetLanguageId);
      return translation;
    },
  };
}

/** Protect arbitrary XML element names and attributes, treating text as literal XML content. */
export function prepareXmlDocument(source: string, options: Pick<TranslatorXmlOptions, 'tag'> = {}) {
  validateXml({ xml: options }, 'document');
  let next = 0;
  function build(node: Element): Slot {
    const id = String(next++);
    const source = stringifyXml(node);
    const attrs = Array.from(node.attributes).map((a) => ` ${a.name}="${escapeXml(a.value)}"`).join('');
    const children = Array.from(node.childNodes).map((child): Part => {
      if (child.nodeType === 1) return build(child as Element);
      if (child.nodeType !== 3 && child.nodeType !== 4) throw new Error('Expected XML elements and text only');
      return { text: child.nodeValue ?? '', plural: false };
    });
    return {
      source,
      data: { type: 'tag', name: node.tagName, id },
      open: `<${node.tagName}${attrs}>`,
      close: `</${node.tagName}>`,
      children,
    };
  }
  const message = xmlMessage([build(parseXml(source))], options, true);
  return {
    text: message.text,
    restore(value: string) {
      return stringifyXml(parseXml(message.restore(value)));
    },
  };
}

export function prepareMessage(
  source: string,
  locale: string,
  xml: boolean | TranslatorXmlOptions,
  plural?: TranslationOptions['plural'],
  sourceLanguageId?: string,
) {
  const options = typeof xml === 'boolean' ? { enabled: xml } : xml;
  if (options.enabled !== false) {
    const message = prepareXmlMessage(source, { ...options, targetLanguageId: locale, plural, sourceLanguageId });
    return { chunks: [message.text], restore: ([value]: string[]) => message.restore(value) };
  }
  if (isRawIcu(options.icu)) {
    const adapt = plural === true || (typeof plural === 'object' && plural.enabled !== false);
    return {
      chunks: [adapt ? rawText(template(source, locale, true, plural, sourceLanguageId)) : source],
      restore: ([value]: string[]) => {
        validateAutoTranslation(source, value);
        validateRawTranslation(source, value, locale);
        return value;
      },
    };
  }
  const parts = template(source, locale, false, plural, sourceLanguageId);
  const chunks: string[] = [];
  const pieces: Array<string | ((values: string[]) => string)> = [];
  function split(parts: Part[]) {
    for (const part of parts) {
      if ('data' in part) {
        pieces.push(part.open);
        split(part.children);
        pieces.push(part.close);
      } else {
        const body = part.text.trim();
        if (!body) {
          pieces.push(part.text);
          continue;
        }
        const index = chunks.push(body) - 1;
        const start = part.text.indexOf(body);
        pieces.push(
          part.text.slice(0, start),
          (values) => escapeIcu(values[index].trim(), part.plural),
          part.text.slice(start + body.length),
        );
      }
    }
  }
  split(parts);
  return {
    chunks,
    restore(values: string[]) {
      const translation = pieces.map((piece) => typeof piece === 'string' ? piece : piece(values)).join('');
      validateAutoTranslation(source, translation);
      return translation;
    },
  };
}
