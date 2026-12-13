import { compileMessage } from '@fluentic/i18n-compiler';

// Compare semantic ICU contracts, allowing reordered text and locale-specific plural categories.
export function messageContract(message: string): string[] {
  const signatures = new Set<string>();
  function walk(value: ReturnType<typeof compileMessage>): void {
    if (typeof value === 'string') return;
    for (const part of value) {
      if (typeof part === 'string') continue;
      const type = part[0];
      if (type === 4 || type === 5) {
        const branches = type === 4 ? part[2] : part[4];
        signatures.add(JSON.stringify(
          type === 4
            ? [type, part[1], Object.keys(branches).sort()]
            : [type, part[1], part[2], part[3], Object.keys(branches).filter((key) => key.startsWith('=')).sort()],
        ));
        for (const branch of Object.values(branches)) walk(branch);
      } else if (type === 7) {
        signatures.add(JSON.stringify([type, part[1]]));
        walk(part[2]);
      } else signatures.add(JSON.stringify(part));
    }
  }
  walk(compileMessage(message));
  return [...signatures].sort();
}

// Placeholder IDs are checked per branch during reconstruction. Also enforce the
// same contract as lint, including when locale-specific branches were omitted.
export function validateAutoTranslation(source: string, translation: string): void {
  const expected = messageContract(source);
  const actual = messageContract(translation);
  if (expected.length !== actual.length || expected.some((part, i) => part !== actual[i])) {
    throw new Error('ICU structure differs');
  }
}

// Raw providers can edit the syntax itself. Compare occurrences and nesting as
// well as the lint contract so losing one of several pound signs is observable.
export function validateRawTranslation(source: string, translation: string, locale?: string) {
  function shape(value: ReturnType<typeof compileMessage>, target: boolean): unknown[] {
    if (typeof value === 'string') return [];
    const parts: unknown[] = [];
    for (const part of value) {
      if (typeof part === 'string') continue;
      if (part[0] === 7) {
        parts.push([7, part[1], shape(part[2], target)]);
      } else if (part[0] === 4 || part[0] === 5) {
        const branches = part[0] === 4 ? part[2] : part[4];
        const categories = locale && part[0] === 5
          ? new Set<string>(
            new Intl.PluralRules(locale, { type: part[3] ? 'ordinal' : 'cardinal' }).resolvedOptions().pluralCategories,
          )
          : null;
        const fallback = shape(branches.other, target);
        const options = [];
        for (const key of Object.keys(branches).sort()) {
          if (key === 'other') continue;
          const category = categories && !key.startsWith('=');
          if (category && !categories.has(key)) {
            if (target) throw new Error(`Invalid plural category ${key} for ${locale}`);
            continue;
          }
          const branch = shape(branches[key], target);
          if (!category || JSON.stringify(branch) !== JSON.stringify(fallback)) options.push([key, branch]);
        }
        parts.push([...part.slice(0, -1), fallback, options]);
      } else parts.push(part);
    }
    return parts.sort((a, b) => {
      const left = JSON.stringify(a);
      const right = JSON.stringify(b);
      return left < right ? -1 : left > right ? 1 : 0;
    });
  }
  if (
    JSON.stringify(shape(compileMessage(source), false)) !== JSON.stringify(shape(compileMessage(translation), true))
  ) {
    throw new Error('ICU structure differs');
  }
}
