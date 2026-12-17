import * as generatorModule from '@babel/generator';
import type { NodePath } from '@babel/traverse';
import * as b from '@babel/types';
import { DEFAULT_HASH_LENGTH, normalizeHashLength } from '@fluentic/i18n/compiler-support';
import {
  analyzer,
  collectMessages,
  type ExtractedMessage,
  importMap,
  literal,
  memberName,
  messageBranches,
  parseSource,
  traverse,
} from './analyze';
import { compileMessage, messageId } from './message';

export { collectMessages, type ExtractionWarning } from './analyze';
export * from './filter';
export * from './lint';
export * from './message';
export type { PluginOptions } from './options';

const generate = ((generatorModule.default as unknown as { default?: typeof generatorModule.default; }).default ??
  generatorModule.default) as typeof generatorModule.default;
export type CompiledOptions = { hashLength?: number; };
export type CompilerOptions = CompiledOptions & { filename?: string; bindReactText?: boolean; };

type FunctionPath = NodePath<
  b.ArrowFunctionExpression | b.FunctionDeclaration | b.FunctionExpression | b.ObjectMethod | b.ClassMethod
>;

function reactFunction(path: NodePath): FunctionPath | null {
  for (
    let current = path.findParent((parent) => parent.isFunction());
    current;
    current = current.findParent(
      (parent) => parent.isFunction(),
    )
  ) {
    const fn = current as FunctionPath;
    const parent = fn.parentPath;
    const ownName = (b.isFunctionDeclaration(fn.node) || b.isFunctionExpression(fn.node)) ? fn.node.id?.name : null;
    const variableId = parent?.isVariableDeclarator() ? parent.get('id') : null;
    const name = ownName ?? (variableId?.isIdentifier() ? variableId.node.name : null);
    const exported = parent?.isExportDefaultDeclaration();

    if (exported || (name && (/^[A-Z]/.test(name) || /^use[A-Z]/.test(name)))) return fn;
  }

  return null;
}

function hashLength(length: CompilerOptions['hashLength']): number {
  return normalizeHashLength(length ?? DEFAULT_HASH_LENGTH);
}

function resolveJsxCallback(path: NodePath, seen = new Set<unknown>()): FunctionPath | null {
  while (
    path.isTSAsExpression() || path.isTSSatisfiesExpression() || path.isTSNonNullExpression() ||
    path.isTypeCastExpression() || path.isParenthesizedExpression()
  ) path = path.get('expression') as NodePath;
  if (path.isArrowFunctionExpression() || path.isFunctionExpression() || path.isFunctionDeclaration()) {
    return path as FunctionPath;
  }
  if (!path.isIdentifier()) return null;
  const binding = path.scope.getBinding(path.node.name);
  if (!binding?.constant || seen.has(binding)) return null;
  seen.add(binding);
  if (binding.path.isFunctionDeclaration()) return binding.path as FunctionPath;
  if (!binding.path.isVariableDeclarator()) return null;
  return resolveJsxCallback(binding.path.get('init') as NodePath, seen);
}

export function compileProgram(code: string, filename: string, options: CompilerOptions = {}) {
  const ast = parseSource(code, filename);
  const messages: ExtractedMessage[] = [];

  const analysis = analyzer();

  const plans: Array<
    {
      path: NodePath<b.CallExpression>;
      branches: Array<{ path: NodePath; source: string | null; }>;
      scope: NonNullable<ReturnType<typeof analysis.resolve>>;
      reactOwner?: FunctionPath;
    }
  > = [];
  const declarations: NodePath<b.ImportDeclaration>[] = [];
  const jsxCallbacks = new Set<b.Function>();

  traverse(ast, {
    CallExpression(path) {
      const callee = path.get('callee');
      if (memberName(callee) !== 'jsx') return;
      const scope = analysis.resolve((callee as NodePath<b.MemberExpression>).get('object'));
      if (!scope) return;
      const callback = resolveJsxCallback(path.get('arguments.0') as NodePath);
      if (callback) jsxCallbacks.add(callback.node);
    },
  });

  let program: NodePath<b.Program> | undefined;
  const clientModule = ast.program.directives.some((directive) => directive.value.value === 'use client');
  traverse(ast, {
    Program(path) {
      program = path;
    },
    ExportAllDeclaration(path) {
      if (importMap[path.node.source.value]) {
        throw new Error('[i18n] do not re-export the translator in compiled mode; import t directly at each use');
      }
    },
    ExportNamedDeclaration(path) {
      if (
        path.node.source && importMap[path.node.source.value] &&
        path.node.specifiers.some((specifier) =>
          b.isExportSpecifier(specifier) && (b.isIdentifier(specifier.local) ? specifier.local.name : '') === 't'
        )
      ) throw new Error('[i18n] do not re-export the translator in compiled mode; export message descriptors instead');
    },
    ImportDeclaration(path) {
      if (importMap[path.node.source.value] && path.node.importKind !== 'type') declarations.push(path);
    },
    CallExpression(path) {
      const callee = path.get('callee');
      const method = memberName(callee);

      if (!method || !['msg', 'jsx', 'text'].includes(method)) return;

      const scope = analysis.resolve((callee as NodePath<b.MemberExpression>).get('object'));

      if (!scope) return;

      if (scope === analysis.root && method === 'jsx' && resolveJsxCallback(path.get('arguments.0') as NodePath)) {
        return;
      }

      const branches = messageBranches(path.get('arguments.0') as NodePath).map((path) => ({
        path,
        source: literal(path),
      }));

      const callbackOwned = method === 'text' && Boolean(
        path.findParent((parent) => parent.isFunction() && jsxCallbacks.has(parent.node as b.Function)),
      );
      const reactOwner = options.bindReactText && clientModule && method === 'text' && !callbackOwned
        ? reactFunction(path)
        : undefined;
      if (options.bindReactText && clientModule && method === 'text' && !callbackOwned && !reactOwner) {
        throw new Error(
          `[i18n] ${filename}:${path.node.loc?.start.line}: client t.text must be rendered inside a component or hook`,
        );
      }
      plans.push({ path, branches, scope, reactOwner: reactOwner ?? undefined });
      for (const { source } of branches) {
        if (source === null) continue;
        messages.push({ ...scope, source, id: scope.context ? `${scope.context}\0${source}` : source });
      }
    },
  });
  // Discover unused/escaping scopes as well as scopes reached by message calls.
  traverse(ast, {
    VariableDeclarator(path) {
      analysis.resolve(path.get('id') as NodePath);
    },
    CallExpression(path) {
      const name = memberName(path.get('callee'));

      if (!name || ['context', 'note', 'meta'].includes(name)) analysis.resolve(path);
    },
  });
  const expressionUse = (path: NodePath): NodePath => {
    while (
      path.parentPath &&
      (path.parentPath.isTSAsExpression() || path.parentPath.isTSSatisfiesExpression() ||
        path.parentPath.isTSNonNullExpression() || path.parentPath.isTypeCastExpression() ||
        path.parentPath.isParenthesizedExpression())
    ) path = path.parentPath;

    return path;
  };

  const jsxSchemaReferences = new Set<NodePath>();
  const isJsxSchemaReference = (member: NodePath) => {
    if (!member.isMemberExpression() || memberName(member) !== 'jsx') return false;
    const value = expressionUse(member);
    const property = value.parentPath;
    if (!property?.isObjectProperty() || property.get('value') !== value) return false;
    const schema = property.parentPath;
    if (!schema?.isObjectExpression()) return false;
    const argument = expressionUse(schema);
    const call = argument.parentPath;
    if (!call?.isCallExpression() || call.get('arguments.1') !== argument) return false;
    const callee = call.get('callee');
    return callee.isMemberExpression() && memberName(callee) === 'msg' && analysis.resolve(callee.get('object'));
  };
  for (const path of analysis.scopeCalls) {
    const use = expressionUse(path);
    const parent = use.parentPath;

    if (parent?.isVariableDeclarator() || parent?.isExpressionStatement()) continue;
    if (parent?.isCallExpression() && parent.get('callee') === use && analysis.scopeCalls.has(parent)) continue;
    if (parent?.isMemberExpression() && parent.get('object') === use) {
      if (parent.parentPath?.isCallExpression()) continue;
      if (isJsxSchemaReference(parent)) {
        jsxSchemaReferences.add(parent);
        continue;
      }
    }
    throw new Error('[i18n] scoped translator escapes same-file message calls');
  }
  for (const binding of analysis.scopedBindings) {
    if (binding.path.parentPath?.parentPath?.isExportNamedDeclaration()) {
      throw new Error('[i18n] scoped translators cannot be exported; repeat the context in the consuming file');
    }

    for (const reference of binding.referencePaths) {
      if (reference.findParent((parent) => parent.isTSType())) continue;

      const use = expressionUse(reference);
      const parent = use.parentPath;

      if (parent?.isVariableDeclarator() && parent.get('init') === use) continue;
      if (parent?.isCallExpression() && parent.get('callee') === use && analysis.scopeCalls.has(parent)) continue;
      if (parent?.isMemberExpression() && parent.get('object') === use) {
        const method = memberName(parent);

        if (isJsxSchemaReference(parent)) {
          jsxSchemaReferences.add(parent);
          continue;
        }
        if (
          method && ['msg', 'text', 'jsx', 'context', 'note', 'meta'].includes(method) &&
          parent.parentPath?.isCallExpression()
        ) continue;
      }
      throw new Error('[i18n] scoped translator escapes same-file message calls: ' + binding.identifier.name);
    }
  }
  if (!declarations.length) return { ast, messages, changed: false };

  const helper = program!.scope.generateUidIdentifier('tc');
  const rendererHook = program!.scope.generateUidIdentifier('useI18nRenderer');
  const rendererBindings = new Map<FunctionPath, b.Identifier>();

  if (plans.length || jsxSchemaReferences.size) {
    program!.unshiftContainer(
      'body',
      b.importDeclaration([b.importSpecifier(helper, b.identifier('t'))], b.stringLiteral('@fluentic/i18n/compiled')),
    );
  }
  if (plans.some((plan) => plan.reactOwner)) {
    program!.unshiftContainer(
      'body',
      b.importDeclaration(
        [b.importSpecifier(rendererHook, b.identifier('useI18nRenderer'))],
        b.stringLiteral('@fluentic/i18n/react'),
      ),
    );
    for (const owner of new Set(plans.map((plan) => plan.reactOwner).filter(Boolean) as FunctionPath[])) {
      const binding = owner.scope.generateUidIdentifier('text');
      rendererBindings.set(owner, binding);
      const body = owner.get('body');
      if (!body.isBlockStatement()) {
        const expression = body.node as b.Expression;
        body.replaceWith(b.blockStatement([b.returnStatement(expression)]));
      }
      (owner.get('body') as NodePath<b.BlockStatement>).unshiftContainer(
        'body',
        b.variableDeclaration('const', [
          b.variableDeclarator(
            b.cloneNode(binding),
            b.callExpression(b.cloneNode(rendererHook), [
              b.memberExpression(b.cloneNode(helper), b.identifier('text')),
            ]),
          ),
        ]),
      );
    }
  }

  for (const { path, branches, scope, reactOwner } of plans) {
    const callee = path.get('callee') as NodePath<b.MemberExpression>;
    const renderer = reactOwner && rendererBindings.get(reactOwner);
    if (renderer) callee.replaceWith(b.cloneNode(renderer));
    else callee.get('object').replaceWith(b.cloneNode(helper));
    for (const { path: branch, source } of branches) {
      if (source === null) continue;
      const replacement = b.valueToNode([
        messageId(scope.context, source, hashLength(options.hashLength)),
        compileMessage(source),
      ]);
      b.inherits(replacement, branch.node);
      branch.replaceWith(replacement);
    }
  }
  for (const reference of jsxSchemaReferences) {
    reference.replaceWith(b.memberExpression(b.cloneNode(helper), b.identifier('jsx')));
  }
  for (const path of analysis.scopeCalls) {
    if (!path.removed) {
      const use = expressionUse(path);

      if (use.parentPath?.isExpressionStatement()) use.parentPath.remove();
    }
  }
  // All scope uses were checked before mutation. Remove aliases from leaves to roots.
  let removed = true;

  while (removed) {
    removed = false;
    program!.scope.crawl();

    for (const binding of analysis.scopedBindings) {
      if (binding.path.removed) continue;

      const current = binding.path.scope.getBinding(binding.identifier.name);

      if (current && !current.referenced) {
        binding.path.remove();
        removed = true;
      }
    }
  }

  for (const declaration of declarations) declaration.node.source.value = importMap[declaration.node.source.value];
  program!.scope.crawl();

  for (const declaration of declarations) {
    declaration.node.specifiers = declaration.node.specifiers.filter((specifier) => {
      if (
        !b.isImportSpecifier(specifier) ||
        (b.isIdentifier(specifier.imported) ? specifier.imported.name : specifier.imported.value) !== 't'
      ) return true;

      return Boolean(program!.scope.getBinding(specifier.local.name)?.referenced);
    });
    if (!declaration.node.specifiers.length) declaration.remove();
  }

  return { ast, messages, changed: true };
}

export function transform(code: string, options: CompilerOptions = {}) {
  const filename = options.filename ?? 'source.tsx';
  const result = compileProgram(code, filename, options);

  if (!result.changed) return null;

  const output = generate(result.ast, { sourceMaps: true, sourceFileName: filename, comments: true }, code);

  return { code: output.code, map: output.map, messages: result.messages };
}
export * from './usage';
