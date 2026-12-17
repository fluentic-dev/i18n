import { parse } from '@babel/parser';
import * as traverseModule from '@babel/traverse';
import type { Binding, NodePath } from '@babel/traverse';
import * as b from '@babel/types';
import { normalizeMessage } from '@fluentic/i18n/compiler-support';

const traverse = ((traverseModule.default as unknown as { default?: typeof traverseModule.default; }).default ??
  traverseModule.default) as typeof traverseModule.default;
export { traverse };

export const importMap: Record<string, string> = {
  '@fluentic/i18n': '@fluentic/i18n/compiled',
  '@fluentic/i18n/core': '@fluentic/i18n/compiled',
};
export type Scope = { exclusive?: true; context: string | null; notes: string[]; meta?: unknown; };
export type ExtractedMessage = Scope & { id: string; source: string; };

export function parseSource(code: string, filename: string) {
  return parse(code, {
    sourceFilename: filename,
    sourceType: 'unambiguous',
    plugins: [
      ...(/\.[cm]?tsx?$/.test(filename) ? ['typescript' as const] : []),
      ...(!/\.[cm]?ts$/.test(filename) ? ['jsx' as const] : []),
      'decorators-legacy',
      'importAttributes',
    ],
  });
}

export function unwrap(path: NodePath): NodePath {
  while (
    path.isTSAsExpression() || path.isTSSatisfiesExpression() || path.isTSNonNullExpression() ||
    path.isTypeCastExpression() || path.isParenthesizedExpression()
  ) path = path.get('expression') as NodePath;

  return path;
}

export function literal(path: NodePath): string | null {
  const value = staticString(path, new Set());
  return value === null ? null : normalizeMessage(value);
}

/** Descend only through conditionals written directly in the marked argument. */
export function messageBranches(path: NodePath): NodePath[] {
  path = unwrap(path);
  if (path.isConditionalExpression()) {
    return [...messageBranches(path.get('consequent')), ...messageBranches(path.get('alternate'))];
  }
  return [path];
}

function staticString(path: NodePath, seen: Set<Binding>): string | null {
  path = unwrap(path);
  if (path.isStringLiteral()) return path.node.value;
  if (path.isTemplateLiteral()) {
    let value = path.node.quasis[0].value.cooked ?? '';
    for (const [index, expression] of path.get('expressions').entries()) {
      const part = staticString(expression, seen);
      if (part === null) return null;
      value += part + path.node.quasis[index + 1].value.cooked;
    }
    return value;
  }
  if (path.isBinaryExpression({ operator: '+' })) {
    const left = staticString(path.get('left'), seen);
    if (left === null) return null;
    const right = staticString(path.get('right'), seen);
    return right === null ? null : left + right;
  }
  if (path.isIdentifier()) {
    const binding = path.scope.getBinding(path.node.name);

    if (binding?.constant && binding.path.isVariableDeclarator() && !seen.has(binding)) {
      seen.add(binding);

      const value = staticString(binding.path.get('init') as NodePath, seen);
      seen.delete(binding);
      return value;
    }
  }

  return null;
}

export function memberName(path: NodePath): string | null {
  if (!path.isMemberExpression()) return null;

  const property = path.get('property');

  return !path.node.computed && property.isIdentifier()
    ? property.node.name
    : property.isStringLiteral()
    ? property.node.value
    : null;
}

export function analyzer(imports = Object.keys(importMap)) {
  const root: Scope = { context: null, notes: [] };
  const memo = new Map<Binding, Scope | null>();
  const scopedBindings = new Set<Binding>();
  const scopeCalls = new Set<NodePath>();

  const resolve = (path: NodePath, visiting = new Set<Binding>()): Scope | null => {
    path = unwrap(path);
    if (path.isIdentifier()) {
      const binding = path.scope.getBinding(path.node.name);

      if (!binding) return null;
      if (memo.has(binding)) return memo.get(binding)!;
      if (visiting.has(binding)) throw new Error('[i18n] circular translator alias');
      if (binding.path.isImportSpecifier()) {
        const declaration = binding.path.parentPath;
        const imported = binding.path.node.imported;

        return declaration.isImportDeclaration() && imports.includes(declaration.node.source.value) &&
            (b.isIdentifier(imported) ? imported.name : imported.value) === 't' &&
            declaration.node.importKind !== 'type'
          ? root
          : null;
      }
      if (binding.path.isVariableDeclarator()) {
        visiting.add(binding);
        const scope = resolve(binding.path.get('init') as NodePath, visiting);
        visiting.delete(binding);
        if (scope && !binding.constant) {
          throw new Error('[i18n] translator aliases must not be reassigned: ' + path.node.name);
        }
        memo.set(binding, scope);
        if (scope) scopedBindings.add(binding);

        return scope;
      }

      return null;
    }
    if (path.isMemberExpression() && memberName(path) === 't') {
      const object = path.get('object');

      if (!object.isIdentifier()) return null;

      const binding = object.scope.getBinding(object.node.name);
      const declaration = binding?.path.parentPath;

      if (
        binding?.path.isImportNamespaceSpecifier() && declaration?.isImportDeclaration() &&
        imports.includes(declaration.node.source.value)
      ) return root;
    }
    if (!path.isCallExpression()) return null;

    const callee = path.get('callee');
    const member = memberName(callee);
    let parent: Scope | null;
    if (member && ['context', 'note', 'meta'].includes(member)) {
      parent = resolve((callee as NodePath<b.MemberExpression>).get('object'), visiting);
    } else {
      if (callee.isMemberExpression()) return null;
      parent = resolve(callee, visiting);
      if (parent === root) return null;
    }
    if (!parent) return null;
    const method = member ?? 'context';

    let exclusive = parent.exclusive;
    if (method === 'note' && path.node.arguments.length === 2) {
      const options = path.node.arguments[1];
      const prop = b.isObjectExpression(options) && options.properties.length === 1 ? options.properties[0] : undefined;
      if (
        !b.isObjectProperty(prop) || prop.computed ||
        !(b.isIdentifier(prop.key, { name: 'exclusive' }) || b.isStringLiteral(prop.key, { value: 'exclusive' })) ||
        !b.isBooleanLiteral(prop.value, { value: true })
      ) {
        throw new Error('[i18n] note options must be a literal { exclusive: true }');
      }
      exclusive = true;
    } else if (path.node.arguments.length !== 1) throw new Error('[i18n] scope methods require one static argument');

    const argument = path.get('arguments.0') as NodePath;
    scopeCalls.add(path);
    if (method === 'meta') {
      const evaluated = argument.evaluate();

      if (!evaluated.confident) throw new Error('[i18n] metadata must be statically known');

      return { ...parent, meta: evaluated.value };
    }

    const value = staticString(argument, new Set());

    if (value === null) throw new Error('[i18n] ' + method + ' must be a static string');

    return method === 'note'
      ? { ...parent, ...(exclusive && { exclusive }), notes: [...parent.notes, value] }
      : { ...parent, context: parent.context ? `${parent.context}.${value}` : value };
  };

  return { root, resolve, scopedBindings, scopeCalls };
}

export type ExtractionWarning = {
  code: 'placeholder-only' | 'dynamic-message';
  message: string;
  line: number;
  column: number;
};

/** Only inspect local object literals whose property values cannot be hidden by a spread or getter. */
function lookupValues(path: NodePath, key: string | null, seen: Set<Binding>): NodePath[] {
  path = unwrap(path);
  if (path.isIdentifier()) {
    const binding = path.scope.getBinding(path.node.name);
    if (!binding?.constant || !binding.path.isVariableDeclarator() || seen.has(binding)) return [];
    seen.add(binding);
    return lookupValues(binding.path.get('init') as NodePath, key, seen);
  }
  if (!path.isObjectExpression()) return [];
  const values = new Map<string, NodePath>();
  for (const property of path.get('properties')) {
    if (!property.isObjectProperty()) return [];
    const name = property.get('key');
    const propertyKey = !property.node.computed && name.isIdentifier()
      ? name.node.name
      : name.isNumericLiteral()
      ? String(name.node.value)
      : staticString(name, new Set());
    if (propertyKey === null) return [];
    values.set(propertyKey, property.get('value') as NodePath);
  }
  return key === null ? [...values.values()] : values.has(key) ? [values.get(key)!] : [];
}

function isDynamicSource(path: NodePath, seen = new Set<Binding>()): boolean {
  if (path.isTSAsExpression() && b.isTSStringKeyword(path.node.typeAnnotation)) return true;
  path = unwrap(path);
  if (path.isTemplateLiteral() || path.isStringLiteral() || path.isBinaryExpression({ operator: '+' })) return true;
  if (path.isCallExpression()) {
    const callee = path.get('callee').resolve();
    if (!callee.isFunction() || callee.node.async || callee.node.generator) return false;
    const annotation = callee.node.returnType;
    return b.isTSTypeAnnotation(annotation) && b.isTSStringKeyword(annotation.typeAnnotation);
  }
  if (path.isConditionalExpression()) {
    return isDynamicSource(path.get('consequent'), new Set(seen)) ||
      isDynamicSource(path.get('alternate'), new Set(seen));
  }
  if (path.isLogicalExpression()) {
    return (path.node.operator !== '&&' && isDynamicSource(path.get('left'), new Set(seen))) ||
      isDynamicSource(path.get('right'), new Set(seen));
  }
  if (path.isMemberExpression() || path.isOptionalMemberExpression()) {
    const property = path.get('property') as NodePath;
    const key = !path.node.computed && property.isIdentifier()
      ? property.node.name
      : property.isNumericLiteral()
      ? String(property.node.value)
      : staticString(property, new Set());
    return lookupValues(path.get('object') as NodePath, key, seen).some((value) =>
      isDynamicSource(value, new Set(seen))
    );
  }
  if (!path.isIdentifier()) return false;
  const binding = path.scope.getBinding(path.node.name);
  if (!binding) return path.node.name !== 'undefined';
  const annotation = binding.identifier.typeAnnotation;
  if (b.isTSTypeAnnotation(annotation) && b.isTSStringKeyword(annotation.typeAnnotation)) return true;
  if (!binding.path.isVariableDeclarator() || seen.has(binding)) return false;
  seen.add(binding);
  return isDynamicSource(binding.path.get('init') as NodePath, seen);
}

export function messageWarning(
  argument: NodePath,
  source: string | null,
  method: string,
): ExtractionWarning | undefined {
  const start = argument.node?.loc?.start;
  const location = { line: start?.line ?? 1, column: (start?.column ?? 0) + 1 };
  if (source !== null && /^\s*\{\s*[\p{L}\p{N}_][\p{L}\p{N}\p{M}_-]*\s*\}\s*$/u.test(source)) {
    return {
      ...location,
      code: 'placeholder-only',
      message: `t.${method} message ${
        JSON.stringify(source)
      } contains only a placeholder. Consider rendering the value directly.`,
    };
  }
  if (source === null && argument.node && isDynamicSource(argument)) {
    return {
      ...location,
      code: 'dynamic-message',
      message:
        `t.${method} cannot extract this dynamic message. Use a static message with ICU parameters or pass a message descriptor.`,
    };
  }
}

export function collectMessages(
  code: string,
  filename: string,
  imports?: string[],
  onWarning?: (warning: ExtractionWarning) => void,
): ExtractedMessage[] {
  const messages = new Map<string, ExtractedMessage>();
  visitMessages(code, filename, imports, (item) => {
    const previous = messages.get(item.id);
    if (previous) item.notes = [...new Set([...previous.notes, ...item.notes])];
    messages.set(item.id, item);
  }, onWarning);
  return [...messages.values()];
}

export function visitMessages(
  code: string,
  filename: string,
  imports: string[] | undefined,
  visit: (message: ExtractedMessage, call: NodePath<b.CallExpression>, branch: NodePath) => void,
  onWarning?: (warning: ExtractionWarning) => void,
) {
  const ast = parseSource(code, filename);
  const { resolve } = analyzer(imports);
  traverse(ast, {
    CallExpression(path) {
      const callee = path.get('callee');
      const method = memberName(callee);

      if (!method || !['msg', 'text', 'jsx'].includes(method)) return;

      const scope = resolve((callee as NodePath<b.MemberExpression>).get('object'));

      if (!scope) return;

      const argument = path.get('arguments.0') as NodePath;
      for (const branch of messageBranches(argument)) {
        const source = literal(branch);
        if (onWarning) {
          const warning = messageWarning(branch, source, method);
          if (warning) onWarning(warning);
        }
        if (source === null) continue;
        visit({ ...scope, id: scope.context ? `${scope.context}\0${source}` : source, source }, path, branch);
      }
    },
  });
}
