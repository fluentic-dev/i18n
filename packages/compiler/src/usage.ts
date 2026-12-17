import type { NodePath } from '@babel/traverse';
import * as b from '@babel/types';
import { visitMessages } from './analyze';

export type SourcePosition = { line: number; column: number; offset: number; };
export type MessageUsage = {
  exclusive?: true;
  source: string;
  context: string | null;
  notes: string[];
  location: { start: SourcePosition; end: SourcePosition; };
  scopes: string[];
  variables: string[];
  elements: string[];
  attribute?: string;
  arguments: string[];
  comments: string[];
  siblings: string[];
};

function name(node?: b.Node | null): string | undefined {
  if (b.isIdentifier(node) || b.isJSXIdentifier(node)) return node.name;
  if (b.isStringLiteral(node)) return node.value;
  if (b.isJSXMemberExpression(node)) return name(node.object) + '.' + node.property.name;
}

function scopeName(path: NodePath) {
  const node = path.node;
  if (b.isObjectMethod(node) || b.isClassMethod(node)) return name(node.key);
  if ((b.isFunctionDeclaration(node) || b.isFunctionExpression(node) || b.isClass(node)) && node.id) {
    return node.id.name;
  }
  const owner = path.parent;
  if (b.isVariableDeclarator(owner)) return name(owner.id);
  if (b.isObjectProperty(owner) || b.isClassProperty(owner)) return name(owner.key);
}

function position(point: { line: number; column: number; index: number; }): SourcePosition {
  return { line: point.line, column: point.column + 1, offset: point.index };
}

/** One entry per static message argument, including repeated calls and conditional branches. */
export function collectMessageUsages(code: string, filename: string, imports?: string[]): MessageUsage[] {
  const usages: MessageUsage[] = [];
  const groups = new Map<b.Node, MessageUsage[]>();
  visitMessages(code, filename, imports, (message, call, branch) => {
    const loc = branch.node.loc!;
    const usage: MessageUsage = {
      source: message.source,
      context: message.context,
      notes: [...message.notes],
      location: { start: position(loc.start), end: position(loc.end) },
      scopes: [],
      variables: [],
      elements: [],
      arguments: [],
      comments: [],
      siblings: [],
    };
    if (message.exclusive) {
      usages.push({ ...usage, exclusive: true });
      return;
    }
    const params = call.node.arguments[1];
    if (b.isObjectExpression(params)) {
      for (const prop of params.properties) {
        if (b.isSpreadElement(prop) || prop.computed) continue;
        const key = name(prop.key);
        if (key) usage.arguments.push(key);
      }
    }
    let group: b.Node | undefined;
    let insideFunction = false;
    for (const path of call.getAncestry()) {
      const node = path.node;
      if (!insideFunction) {
        for (const comment of node.leadingComments ?? []) {
          const hint = comment.value.trim().match(/^i18n:\s*(.+)/i)?.[1];
          if (hint) usage.comments.push(hint);
        }
        if (b.isJSXAttribute(node)) usage.attribute ??= name(node.name);
        if (b.isJSXElement(node)) {
          const element = name(node.openingElement.name);
          if (element) usage.elements.unshift(element);
        }
        const variable = b.isVariableDeclarator(node)
          ? name(node.id)
          : b.isObjectProperty(node) || b.isClassProperty(node)
          ? name(node.key)
          : undefined;
        if (variable) usage.variables.unshift(variable);
      }
      if (b.isFunction(node) || b.isClass(node)) {
        const scope = scopeName(path);
        if (scope) usage.scopes.unshift(scope);
        insideFunction = true;
      }
      if (b.isFunction(node) || b.isProgram(node) || b.isClass(node)) group ??= node;
    }
    usages.push(usage);
    if (group) {
      const related = groups.get(group) ?? [];
      related.push(usage);
      groups.set(group, related);
    }
  });
  for (const group of groups.values()) {
    group.forEach((usage, i) => {
      const nearby = group.slice(Math.max(0, i - 3), i + 4);
      usage.siblings = [
        ...new Set(
          nearby.filter((other) => other.source !== usage.source && other.context === usage.context).map((other) =>
            other.source
          ),
        ),
      ];
    });
  }
  return usages;
}
