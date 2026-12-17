import { escapeXml } from './message-utils';
import type {
  ContextualXmlConverterOptions,
  TranslatorXmlConverter,
  XmlCodec,
  XmlConverterNode,
  XmlConverterOptions,
  XmlElementOptions,
} from './translator-xml-types';
import type { TranslationRequest, TranslatorOptions, TranslatorXmlOptions } from './types';

// A provider factory needs the project environment before message preparation.
export const xmlDefaults = Symbol.for('@fluentic/i18n-cli/xmlDefaults');
type ProviderXml = TranslatorXmlOptions & {
  [xmlDefaults]?: (env: TranslationRequest['env']) => TranslatorXmlOptions;
};

export function resolveTranslatorXml(xml: boolean | ProviderXml, env: TranslationRequest['env']) {
  if (typeof xml === 'boolean' || !xml[xmlDefaults]) return xml;
  return { ...xml[xmlDefaults](env), ...xml };
}

export function elementWriter(options: XmlElementOptions, fallback: string) {
  const tag = options.tag ?? fallback;
  if (typeof tag !== 'string' || (options.attr !== undefined && typeof options.attr !== 'string')) {
    throw new Error('XML tag and attr templates must be strings');
  }
  const attr = options.attr ?? (tag.includes('<id>') ? undefined : 'id=<id>');
  const match = attr?.match(/^([A-Za-z_][\w.-]*)=(?:"([^"]*)"|'([^']*)'|([^\s"'=]+))$/);
  if (
    !/^[A-Za-z_][\w.-]*$/.test(tag.replaceAll('<id>', '0')) || (attr !== undefined && !match) ||
    (!tag.includes('<id>') && !attr?.includes('<id>'))
  ) {
    throw new Error('Invalid translator XML template. Use a valid tag and include <id> in the tag or attr.');
  }
  return (id: string, children?: string) => {
    const name = tag.replaceAll('<id>', id);
    const attributes = match ? [[match[1], (match[2] ?? match[3] ?? match[4]).replaceAll('<id>', id)]] : [];
    const attrText = attributes.map(([key, value]) => ` ${key}="${escapeXml(value)}"`).join('');
    const start = `<${name}${attrText}`;
    return {
      key: JSON.stringify([name, ...attributes]),
      xml: children === undefined ? start + '/>' : `${start}>${children}</${name}>`,
    };
  };
}

function converter(
  fallback: string,
  options: XmlConverterOptions,
  example?: (node: XmlConverterNode) => string,
): XmlCodec {
  const { tag = fallback, attr, mappings, map } = options;
  elementWriter({ tag, attr }, fallback);
  return {
    encode({ node, children, render }) {
      const template = { tag, attr, ...mappings?.[node.type], ...map?.({ node }) };
      return render({ ...template, example: children === undefined ? example?.(node) : undefined });
    },
  };
}

export function createXmlToXmlConverter(options: XmlConverterOptions = {}): XmlCodec {
  return converter('tag', options);
}

export function createIcuToXmlConverter(options: XmlConverterOptions = {}): XmlCodec {
  return converter('icu', options);
}

const counts = new Map([['zero', '0'], ['one', '1'], ['few', '3'], ['many', '10']]);
function defaultExample(node: XmlConverterNode) {
  if (node.type === 'pound') {
    if (node.sample !== undefined) return String(node.sample);
    return node.key.startsWith('=') ? String(Number(node.key.slice(1)) - node.offset) : counts.get(node.key) ?? '2';
  }
  const kind = node.type === 'argument'
    ? (/^(date|name|time)$/i.test(node.name) ? node.name.toLowerCase() : '')
    : node.type;
  return `{${kind}${node.id}}`;
}

export function createContextualIcuToXmlConverter(options: ContextualXmlConverterOptions = {}): XmlCodec {
  return {
    ...converter('icu', options, (node) => {
      const defaultValue = defaultExample(node);
      return options.example?.({ node, defaultValue }) ?? defaultValue;
    }),
    expandPluralPhrases: options.expandPluralPhrases ?? true,
  };
}

/** Preserve raw ICU in source order. XML escaping and rich tags are handled independently. */
export function createRawIcuConverter(): XmlCodec & { raw: true; } {
  return { raw: true, encode: ({ text }) => text };
}

export function isRawIcu(value?: TranslatorXmlConverter): boolean {
  return typeof value === 'object' && value !== null && 'raw' in value && value.raw === true;
}

export function validateXml(options: Pick<TranslatorOptions, 'xml'>, field: string) {
  if ('tag' in options) throw new Error(`${field}.tag was removed. Use ${field}.xml instead.`);
  const xml = options.xml;
  if (xml === undefined || typeof xml === 'boolean') return;
  if (!xml || typeof xml !== 'object' || Array.isArray(xml)) {
    throw new Error(`${field}.xml must be a boolean or options object`);
  }
  if (xml.enabled !== undefined && typeof xml.enabled !== 'boolean') {
    throw new Error(`${field}.xml.enabled must be a boolean`);
  }
  if (xml.fixPlaceholders !== undefined && typeof xml.fixPlaceholders !== 'boolean') {
    throw new Error(`${field}.xml.fixPlaceholders must be a boolean`);
  }
  for (const key of ['tag', 'icu'] as const) {
    const value = xml[key];
    if (value === undefined) continue;
    const raw = isRawIcu(value);
    if (raw && key !== 'icu') throw new Error(`${field}.xml.tag cannot use raw ICU`);
    if (xml.enabled === false && !raw) throw new Error(`${field}.xml.${key} requires XML to be enabled`);
    if (typeof value === 'function') continue;
    if (
      !value || typeof value !== 'object' || typeof value.encode !== 'function' ||
      (value.decode !== undefined && typeof value.decode !== 'function') ||
      (value.expandPluralPhrases !== undefined && typeof value.expandPluralPhrases !== 'boolean')
    ) {
      throw new Error(`${field}.xml.${key} must be a converter function or an object with encode and optional decode`);
    }
  }
}
