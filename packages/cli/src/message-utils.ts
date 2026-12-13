import { type MessageFormatElement, parse, TYPE } from '@formatjs/icu-messageformat-parser';
import { printAST } from '@formatjs/icu-messageformat-parser/printer.js';
import { DOMParser, type Element } from '@xmldom/xmldom';

export { TYPE as IcuType };
export type { Element as XmlElement, MessageFormatElement as IcuElement };

export function escapeXml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

/** Parse exactly one XML element without DTDs or entity declarations. */
export function parseXml(xml: string): Element {
  function invalid(): never {
    throw new Error('Invalid XML. Expected one element without a DTD or entity declarations.');
  }
  if (typeof xml !== 'string' || /<!DOCTYPE|<!ENTITY/i.test(xml)) invalid();
  const document = new DOMParser({ onError: invalid }).parseFromString(xml.trim(), 'application/xml');
  if (document.childNodes.length !== 1 || !document.documentElement) invalid();
  return document.documentElement;
}

export function stringifyXml(element: Element): string {
  return element.toString();
}

/** Visit child elements first. Edit the element in place or return a replacement. */
export function mapXml(text: string, visit: (args: { node: Element; }) => Element | void): string {
  function walk(node: Element): Element {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType !== 1) continue;
      const mapped = walk(child as Element);
      if (mapped !== child) node.replaceChild(mapped, child);
    }
    return visit({ node }) ?? node;
  }
  return stringifyXml(walk(parseXml(text)));
}

export function parseIcu(text: string): MessageFormatElement[] {
  return parse(text, { captureLocation: true });
}

export function escapeIcu(text: string, inPlural = false): string {
  return text.replaceAll("'", "''").replace(inPlural ? /[{}<#]+/g : /[{}<]+/g, "'$&'");
}

/** Serialize literals in their plural context, including inside nested rich text. */
export function stringifyIcu(elements: MessageFormatElement[], inPlural = false): string {
  return elements.map((element) => {
    if (element.type === TYPE.literal) return escapeIcu(element.value, inPlural);
    if (element.type === TYPE.tag) {
      return `<${element.value}>${stringifyIcu(element.children, inPlural)}</${element.value}>`;
    }
    if (element.type !== TYPE.plural && element.type !== TYPE.select) return printAST([element]);
    const plural = element.type === TYPE.plural;
    const type = !plural ? 'select' : element.pluralType === 'ordinal' ? 'selectordinal' : 'plural';
    const offset = plural && element.offset ? `offset:${element.offset} ` : '';
    const options = Object.entries(element.options).map(([key, option]) =>
      `${key} {${stringifyIcu(option.value, plural)}}`
    ).join(' ');
    return `{${element.value}, ${type}, ${offset}${options}}`;
  }).join('');
}

/** Visit every ICU node, including tags and choice branches, from the inside out. */
export function mapIcu(
  text: string,
  visit: (args: { node: MessageFormatElement; }) => MessageFormatElement | void,
): string {
  function walk(node: MessageFormatElement): MessageFormatElement {
    if (node.type === TYPE.tag) node.children = node.children.map(walk);
    if (node.type === TYPE.plural || node.type === TYPE.select) {
      for (const option of Object.values(node.options)) option.value = option.value.map(walk);
    }
    return visit({ node }) ?? node;
  }
  return stringifyIcu(parseIcu(text).map(walk));
}
