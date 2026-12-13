const escape = (text: string) => text.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');

// Only these tokens have special meaning. Ordinary punctuation and [403] stay literal.
const tokens = /\{([a-zA-Z_]\w*)\}|\\[stn][+*?]?|\[[.!? ]+\][+*?]/g;

export function compileMatcherPattern(pattern: string) {
  const prefix = /^\(\?(i=?|=)\)/.exec(pattern);
  const flags = prefix?.[1] ?? '';
  const text = pattern.slice(prefix?.[0].length ?? 0);
  const names: string[] = [];
  let source = '';
  let offset = 0;
  if (!flags.includes('=')) {
    for (const token of text.matchAll(tokens)) {
      source += escape(text.slice(offset, token.index));
      const name = token[1];
      if (name) {
        const index = names.indexOf(name);
        if (index < 0) {
          names.push(name);
          source += '([\\s\\S]+?)';
        } else {
          source += '(?:\\' + (index + 1) + ')';
        }
      } else {
        source += token[0];
      }
      offset = token.index! + token[0].length;
    }
  }
  if (!offset && !flags.includes('i')) return { literal: text, names };
  source += escape(text.slice(offset));
  return { regex: new RegExp('^' + source + '$', flags.includes('i') ? 'iu' : 'u'), names };
}
