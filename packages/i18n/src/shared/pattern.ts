import type { CompactPart } from './compact';

const escape = (text: string) => text.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');

// Compiled literal chunks already have ICU quoting resolved. Never recapture their braces.
const modifiers = /\\[stn][+*?]?|\[[.!? ]+\][+*?]/g;
const tokens = new RegExp(/\{([a-zA-Z_]\w*)\}/.source + '|' + modifiers.source, 'g');

// A doubled apostrophe is literal. A quote before either brace runs through
// the next unpaired apostrophe (or the end of the pattern).
function quotedParts(text: string): CompactPart[] {
  const parts: CompactPart[] = [];
  let literal = '';
  let offset = 0;
  for (const token of text.matchAll(/''|'([{}](?:[^']|'')*)(?:'|$)|\{([a-zA-Z_]\w*)\}/g)) {
    literal += text.slice(offset, token.index);
    const [value, quoted, name] = token;
    if (name) {
      if (literal) parts.push(literal);
      parts.push([0, name]);
      literal = '';
    } else {
      literal += quoted === undefined ? "'" : quoted.replace(/''/g, "'");
    }
    offset = token.index! + value.length;
  }
  parts.push(literal + text.slice(offset));
  return parts;
}

export function compileMatcherPattern(pattern: string | CompactPart[]) {
  const first = typeof pattern === 'string' ? pattern : pattern[0];
  const prefix = typeof first === 'string' ? /^\(\?(i=?|=)\)/.exec(first) : null;
  const flags = prefix?.[1] ?? '';
  const names: string[] = [];
  const raw = typeof pattern === 'string';
  const quoted = raw && !flags.includes('=') && /'['{}]/.test(pattern);
  // Most static messages need neither tokenization nor a RegExp.
  if (raw && !prefix && !quoted && !/[{\\\[]/.test(pattern)) {
    return { literal: pattern, names };
  }
  let source = '';
  let literal = '';
  const capture = (name: string) => {
    const index = names.indexOf(name);
    if (index < 0) {
      names.push(name);
      source += '([\\s\\S]+?)';
    } else {
      source += '(?:\\' + (index + 1) + ')';
    }
  };
  const parts = !raw ? pattern : quoted ? quotedParts(pattern) : [pattern];
  for (const [i, part] of parts.entries()) {
    if (typeof part !== 'string') {
      if (part[0] !== 0) throw new TypeError('[i18n] Use an explicit [message, pattern] for complex ICU messages');
      if (flags.includes('=')) literal += '{' + part[1] + '}';
      else capture(part[1]);
      continue;
    }
    const text = i === 0 && prefix ? part.slice(prefix[0].length) : part;
    if (flags.includes('=')) {
      literal += text;
      continue;
    }
    let offset = 0;
    for (const token of text.matchAll(raw && !quoted ? tokens : modifiers)) {
      source += escape(text.slice(offset, token.index));
      if (token[1]) capture(token[1]);
      else source += token[0];
      offset = token.index! + token[0].length;
    }
    if (!source && !offset && parts.length === 1) literal = text;
    else source += escape(text.slice(offset));
  }
  if (!source && !flags.includes('i')) return { literal, names };
  return { regex: new RegExp('^' + (source || escape(literal)) + '$', flags.includes('i') ? 'iu' : 'u'), names };
}
