import type { NodePath } from '@babel/traverse';
import { compileMatcherPattern } from '@fluentic/i18n/compiler-support';
import { literal, memberName, unwrap } from './analyze';

function isMatcherCall(path: NodePath | null): path is NodePath<import('@babel/types').CallExpression> {
  if (!path?.isCallExpression()) return false;
  const callee = path.get('callee');
  return callee.isMemberExpression() && ['create', 'items'].includes(memberName(callee) ?? '') &&
    callee.get('object').referencesImport('@fluentic/i18n/matcher', 'Matcher');
}

function enclosing(path: NodePath) {
  while (path.parentPath && unwrap(path.parentPath) === path) path = path.parentPath;
  return path;
}

// undefined means ordinary descriptor. null means a matcher with a dynamic source.
export function matcherCaptures(
  path: NodePath,
  source: string,
  seen: Map<object, Set<string>>,
  duplicate: (pattern: string) => void,
): string[][] | null | undefined {
  function names(group: NodePath, pattern: string) {
    const patterns = seen.get(group.node) ?? new Set<string>();
    if (patterns.has(pattern)) duplicate(pattern);
    patterns.add(pattern);
    seen.set(group.node, patterns);
    return compileMatcherPattern(pattern).names;
  }
  const item = enclosing(path);
  const array = item.parentPath;
  if (!array?.isArrayExpression()) return;
  const parent = enclosing(array).parentPath;
  if (isMatcherCall(parent)) return [names(parent, source)];
  if (item.key !== 0 || !parent?.isArrayExpression()) return;
  const group = enclosing(parent).parentPath;
  if (!isMatcherCall(group)) return;
  const variants = array.get('elements').slice(1);
  if (!variants.length) return [names(group, source)];
  const captures: string[][] = [];
  for (const variant of variants) {
    if (!variant.node) continue;
    const value = literal(variant as NodePath);
    if (value !== null) captures.push(names(group, value));
  }
  return captures.length ? captures : null;
}
