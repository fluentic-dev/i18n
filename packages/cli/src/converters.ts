import { DOMParser, type Element } from '@xmldom/xmldom';
import { createHash } from 'node:crypto';
import type { I18nConfig } from './config';
import { configuredConverter, defineConverter } from './converter';
import { parseExchangeJson } from './exchange-json';
import { exportHandoff, importHandoff } from './handoff';
import { readPo, writePo } from './po';
import { contextField, serializeContext } from './source-context';
import { recordId } from './store';
import type { Converter, ConverterImportInput, ConverterOptions, TranslationRecord } from './types';

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function record(value: unknown): TranslationRecord {
  if (
    !isObject(value) || typeof value.source !== 'string' || typeof value.translation !== 'string' ||
    !(value.context === null || typeof value.context === 'string')
  ) {
    throw new Error('Expected records with source and translation strings and a string or null context');
  }
  const id = recordId(value.context, value.source);
  if (value.id !== undefined && value.id !== id) {
    throw new Error(`Source/context does not match record id: ${JSON.stringify(value.source)}`);
  }
  if (
    value.notes !== undefined && (!Array.isArray(value.notes) || !value.notes.every((note) => typeof note === 'string'))
  ) {
    throw new Error('Record notes must be an array of strings');
  }
  return {
    id,
    source: value.source,
    context: value.context,
    translation: value.translation,
    notes: (value.notes ?? []) as string[],
    origin: 'imported',
  };
}

function fileText(input: ConverterImportInput, name: string): string {
  if (input.files.length !== 1 || input.files[0].path !== name) {
    throw new Error(`Expected exactly ${name}; re-export this locale or remove unexpected files`);
  }
  const content = input.files[0].content;
  return (typeof content === 'string' ? content : new TextDecoder('utf-8', { fatal: true }).decode(content)).replace(
    /^\uFEFF/,
    '',
  );
}

const json = {
  name: 'json',
  export: ({ items, sourceContextFormat }) => {
    const rows = items.map((item) =>
      item.sourceContext ? { ...item, sourceContext: serializeContext(item.sourceContext, sourceContextFormat) } : item
    );
    return { files: [{ path: 'messages.json', content: JSON.stringify(rows, null, 2) + '\n' }] };
  },
  import: (input) => {
    const value = parseExchangeJson(fileText(input, 'messages.json'));
    if (!Array.isArray(value)) throw new Error('Expected a JSON array of translation records');
    return value.map(record);
  },
} satisfies Converter;

// RFC 4180 quoted fields, including embedded newlines and doubled quotes.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else value += char;
    } else if (char === ',' || char === '\n' || char === '\r') {
      row.push(value);
      value = '';
      closed = false;
      if (char !== ',') {
        rows.push(row);
        row = [];
        if (char === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (char === '"' && !value && !closed) quoted = true;
    else {
      if (closed || char === '"') throw new Error(`Invalid CSV quoting near character ${i + 1}`);
      value += char;
    }
  }
  if (quoted) throw new Error('Unclosed quoted CSV field');
  if (row.length || value || closed) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

const csv = {
  name: 'csv',
  export: ({ items, sourceContextFormat }) => {
    const hints = Boolean(sourceContextFormat) || items.some((item) => item.sourceContext);
    const templates = items.some((item) => item.template !== undefined);
    return {
      files: [{
        path: 'messages.csv',
        content: [
          ['context', 'source', 'translation', ...(templates ? ['template'] : []), ...(hints ? ['sourceContext'] : [])],
          ...items.map((
            item,
          ) => [
            item.context ?? '',
            item.source,
            item.translation,
            ...(templates ? [item.template ?? ''] : []),
            ...(hints ? [item.sourceContext ? contextField(item.sourceContext, sourceContextFormat) : ''] : []),
          ]),
        ]
          .map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\r\n') + '\r\n',
      }],
    };
  },
  import: (input) => {
    const [header, ...rows] = parseCsv(fileText(input, 'messages.csv'));
    if (
      !header ||
      header.some((key) => !['context', 'source', 'translation', 'template', 'sourceContext'].includes(key)) ||
      new Set(header).size !== header.length ||
      !['context', 'source', 'translation'].every((column) => header.includes(column))
    ) {
      throw new Error('CSV header must contain context,source,translation (each exactly once)');
    }
    return rows.map((row, index) => {
      if (row.length !== header.length) throw new Error(`CSV row ${index + 2}: expected ${header.length} fields`);
      const field = (name: string) => row[header.indexOf(name)];
      return record({ context: field('context') || null, source: field('source'), translation: field('translation') });
    });
  },
} satisfies Converter;

const namespace = 'urn:oasis:names:tc:xliff:document:1.2';
function xml(value: string): string {
  if (/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)) {
    throw new Error('Text contains a character not representable in XML 1.0');
  }
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;').replaceAll('\r', '&#13;').replaceAll('\n', '&#10;').replaceAll(
      '\t',
      '&#9;',
    );
}
function children(element: Element, name: string): Element[] {
  return Array.from(element.childNodes).filter((node): node is Element => node.nodeType === 1)
    .filter((node) => node.localName === name && node.namespaceURI === namespace);
}
function one(element: Element, name: string): Element {
  const matches = children(element, name);
  if (matches.length !== 1) throw new Error(`XLIFF ${element.tagName}: expected exactly one ${name}`);
  return matches[0];
}
function textOnly(element: Element): string {
  if (Array.from(element.childNodes).some((node) => ![3, 4, 8].includes(node.nodeType))) {
    throw new Error(
      `XLIFF ${element.tagName}: inline XML codes are not supported; preserve message markup as escaped text or use a custom converter`,
    );
  }
  return element.textContent ?? '';
}
const xliff = {
  name: 'xliff',
  export: ({ sourceLanguageId, languageId, items, sourceContextFormat }) => {
    if (!sourceLanguageId) throw new Error('XLIFF export requires sourceLanguageId');
    const units = items.map((item) => {
      const id = createHash('sha256').update(item.id).digest('hex');
      return `      <trans-unit id="${id}" xml:space="preserve">\n` +
        `        <source>${xml(item.source)}</source>\n        <target>${xml(item.translation)}</target>\n` +
        (item.context !== null
          ? `        <context-group purpose="information"><context context-type="x-fluentic-context">${
            xml(item.context)
          }</context></context-group>\n`
          : '') +
        (item.template ? `        <note from="fluentic-template">${xml(item.template)}</note>\n` : '') +
        (item.sourceContext
          ? `        <note from="fluentic-source-context">${
            xml(contextField(item.sourceContext, sourceContextFormat))
          }</note>\n`
          : '') +
        item.notes.map((note) => `        <note>${xml(note)}</note>\n`).join('') +
        '      </trans-unit>';
    }).join('\n');
    return {
      files: [{
        path: 'messages.xlf',
        content: '<?xml version="1.0" encoding="UTF-8"?>\n' +
          `<xliff xmlns="${namespace}" version="1.2">\n` +
          `  <file original="fluentic" datatype="plaintext" source-language="${
            xml(sourceLanguageId)
          }" target-language="${xml(languageId)}">\n` +
          `    <body>\n${units}\n    </body>\n  </file>\n</xliff>\n`,
      }],
    };
  },
  import: (input) => {
    const text = fileText(input, 'messages.xlf');
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('XLIFF DTD and entity declarations are not supported');
    const document = new DOMParser({
      onError: (_level, message) => {
        throw new Error(message);
      },
    }).parseFromString(text, 'application/xml');
    const root = document.documentElement;
    if (
      !root || root.localName !== 'xliff' || root.namespaceURI !== namespace || root.getAttribute('version') !== '1.2'
    ) {
      throw new Error('Expected an XLIFF 1.2 document');
    }
    const file = one(root, 'file');
    if (
      file.getAttribute('target-language') !== input.languageId ||
      (input.sourceLanguageId && file.getAttribute('source-language') !== input.sourceLanguageId)
    ) {
      throw new Error('XLIFF source-language or target-language does not match configuration');
    }
    const body = one(file, 'body');
    const units = children(body, 'trans-unit');
    if (Array.from(body.childNodes).some((node) => node.nodeType === 1 && !units.includes(node as Element))) {
      throw new Error('XLIFF body must contain trans-unit elements directly; groups require a custom converter');
    }
    const ids = new Set<string>();
    return units.map((unit) => {
      const id = unit.getAttribute('id');
      if (!id || ids.has(id)) throw new Error('XLIFF trans-unit IDs must be present and unique');
      ids.add(id);
      const contexts = children(unit, 'context-group').flatMap((group) => children(group, 'context'))
        .filter((context) => context.getAttribute('context-type') === 'x-fluentic-context');
      if (contexts.length > 1) throw new Error(`XLIFF unit ${id}: duplicate Fluentic context`);
      return record({
        source: textOnly(one(unit, 'source')),
        translation: textOnly(one(unit, 'target')),
        context: contexts.length ? textOnly(contexts[0]) : null,
        notes: children(unit, 'note').filter((note) =>
          !['fluentic-template', 'fluentic-source-context'].includes(note.getAttribute('from') ?? '')
        ).map(textOnly),
      });
    });
  },
} satisfies Converter;

const po = {
  name: 'po',
  export: (input) => ({ files: [{ path: 'messages.po', content: writePo(input) }] }),
  import: (input) => readPo(fileText(input, 'messages.po'), input.languageId).map(record),
} satisfies Converter;

export function createPoConverter(options: ConverterOptions = {}) {
  return defineConverter({
    ...po,
    plural: options.plural,
    from: options.from,
    include: options.include,
    sourceContext: options.sourceContext,
  });
}

export function createJsonConverter(options: ConverterOptions = {}) {
  return defineConverter({
    ...json,
    plural: options.plural,
    from: options.from,
    include: options.include,
    sourceContext: options.sourceContext,
  });
}
export function createCsvConverter(options: ConverterOptions = {}) {
  return defineConverter({
    ...csv,
    plural: options.plural,
    from: options.from,
    include: options.include,
    sourceContext: options.sourceContext,
  });
}
export function createXliffConverter(options: ConverterOptions = {}) {
  return defineConverter({
    ...xliff,
    plural: options.plural,
    from: options.from,
    include: options.include,
    sourceContext: options.sourceContext,
  });
}

// The handoff workflow operates on the whole directory, not individual locale files.
export function createHandoffConverter(options: ConverterOptions = {}) {
  return defineConverter({
    name: 'handoff',
    kind: 'folder',
    plural: options.plural,
    from: options.from,
    include: options.include,
    sourceContext: options.sourceContext,
  });
}

const builtins = [
  createJsonConverter(),
  createCsvConverter(),
  createXliffConverter(),
  createHandoffConverter(),
  createPoConverter(),
];
export function resolveConverter(config: I18nConfig, name: string) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(name)) throw new Error(`Invalid converter name: ${JSON.stringify(name)}`);
  const list = config.converter === undefined
    ? []
    : Array.isArray(config.converter)
    ? config.converter
    : [config.converter];
  const configured = configuredConverter(config.converter, name);
  const converter: Converter | undefined = configured ?? builtins.find((item) => item.name === name);
  if (!converter) {
    throw new Error(
      `Unknown converter "${name}".\nAvailable formats: ${
        [...new Set([...builtins, ...list].map((item) => item.name))].join(', ')
      }.\nChoose one of these formats, or register "${name}" in config.converter.`,
    );
  }
  if (
    name === 'handoff' && 'kind' in converter && converter.kind === 'folder' && !converter.import && !converter.export
  ) {
    return { kind: 'folder', converter, export: exportHandoff, import: importHandoff } as const;
  }
  return {
    kind: 'records',
    converter,
    builtin: !configured || builtins.some((item) => 'import' in item && item.import === converter.import),
  } as const;
}
