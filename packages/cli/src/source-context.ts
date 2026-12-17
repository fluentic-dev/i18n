import { collectMessageUsages, type MessageUsage } from '@fluentic/i18n-compiler';
import { glob } from 'fast-glob';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { mayContainMessages } from './cache';
import type { prepareConfig } from './config';
import { contextualError } from './errors';
import { getPaths, recordId, writeJson } from './store';
import type { MessageRecord, SourceContext, SourceContextOptions, SourceOccurrence } from './types';

type Site = { file: string; usage: MessageUsage; code: string; };
type Index = { sites: Map<string, Site[]>; includesCode: boolean; };
type Cached = { hash: string; usages: MessageUsage[]; };

function validUsage(usage: MessageUsage) {
  return usage && typeof usage.source === 'string' && (usage.context === null || typeof usage.context === 'string') &&
    Number.isInteger(usage.location?.start?.offset) && Number.isInteger(usage.location?.end?.offset) &&
    [usage.notes, usage.scopes, usage.elements, usage.comments, usage.arguments, usage.siblings, usage.variables]
      .every((group) => Array.isArray(group) && group.every((value) => typeof value === 'string'));
}

// Build only for opted-in translation or export. Standalone
// translate also works with no extraction cache or a changed source tree.
export async function indexSource(config: ReturnType<typeof prepareConfig>, includesCode: boolean): Promise<Index> {
  const root = path.resolve(config.root);
  const canonicalRoot = await realpath(root);
  const files = await glob(config.files?.includes ?? ['**/*.{ts,tsx,js,jsx}'], {
    cwd: root,
    ignore: ['node_modules/**', ...(config.files?.excludes ?? [])],
    followSymbolicLinks: false,
  });
  const cache = path.join(getPaths(config).cache, 'source-context-v2.json');
  const previous = new Map<string, Cached>();
  try {
    const data = JSON.parse(await readFile(cache, 'utf8'));
    for (const [file, entry] of data) {
      if (entry && Array.isArray(entry.usages) && entry.usages.every(validUsage)) previous.set(file, entry);
    }
  } catch {
    // Missing or incomplete caches are rebuilt from the current source.
  }
  const next = new Map<string, Cached>();
  const sitesById = new Map<string, Site[]>();
  for (const entry of [...new Set(files)].sort()) {
    const absolute = path.resolve(root, entry);
    const file = path.relative(root, absolute).split(path.sep).join('/');
    if (file.startsWith('../') || path.isAbsolute(file)) continue;
    if (await realpath(absolute) !== path.join(canonicalRoot, file)) continue;
    const code = await readFile(absolute, 'utf8');
    if (!mayContainMessages(code)) continue;
    const hash = createHash('sha256').update(code).digest('hex');
    const saved = previous.get(file);
    let usages: MessageUsage[];
    try {
      usages = saved?.hash === hash ? saved.usages : collectMessageUsages(code, file);
    } catch (error) {
      throw contextualError('Could not collect source context from ' + file, error);
    }
    next.set(file, { hash, usages });
    // A raw view of another message could disclose the excluded call.
    const allowCode = includesCode && !usages.some((usage) => usage.exclusive);
    for (const usage of usages) {
      if (usage.exclusive) continue;
      const id = recordId(usage.context, usage.source);
      const sites = sitesById.get(id) ?? [];
      sites.push({ file, usage, code: allowCode ? code : '' });
      sitesById.set(id, sites);
    }
  }
  if (previous.size !== next.size || [...next].some(([file, value]) => previous.get(file)?.hash !== value.hash)) {
    await writeJson(cache, [...next]);
  }
  return { sites: sitesById, includesCode };
}

function words(value: string) {
  return value.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/[-_/]+/g, ' ');
}

function compose(sites: SourceOccurrence[], notes: string[], options: SourceContextOptions) {
  const lines: string[] = [];
  const add = (label: string, values: string[]) => {
    const unique = new Set(values.map((value) => value.replace(/\s+/g, ' ').trim()).filter(Boolean));
    if (unique.size) lines.push(label + ': ' + [...unique].join(' · '));
  };
  add('Notes', [...notes, ...sites.flatMap((site) => site.notes)]);
  add('Comments', sites.flatMap((site) => site.comments));
  add('UI', sites.map((site) => [...site.elements.map(words), site.attribute].filter(Boolean).join(' > ')));
  add('Label', sites.map((site) => site.variables.map(words).join(' > ')));
  const scopes = sites.map((site) => site.scopes.map(words).join(' > '));
  add('Scope', scopes);
  const names = sites.flatMap((site) => {
    if (!site.file) return [];
    const file = options.mode === 'detailed' ? site.file : path.basename(site.file);
    return [words(file.replace(/\.[^.]+$/, ''))];
  });
  const known = new Set(scopes.map((scope) => scope.toLowerCase()));
  add('File', names.filter((file) => !known.has(file.toLowerCase())));
  add('Arguments', sites.flatMap((site) => site.arguments.map(words)));
  add('Related messages', sites.flatMap((site) => site.siblings));
  const limit = options.maxLength ?? 1000;
  const chars = Array.from(lines.join('\n'));
  return chars.length <= limit ? chars.join('') : chars.slice(0, limit - 1).join('').trimEnd() + '…';
}

function outline(site: SourceOccurrence, message: string) {
  const parents = [
    ...site.scopes.map((scope) => scope + '()'),
    ...site.variables,
    ...site.elements.map((tag) => '<' + tag + '>'),
    ...(site.attribute ? [site.attribute] : []),
  ];
  return [...parents, JSON.stringify(message)].map((part, depth) => '  '.repeat(depth) + part).join('\n');
}

export function composeSourceContext(
  index: Index,
  item: MessageRecord,
  setting: true | SourceContextOptions,
): SourceContext {
  const options = setting === true ? {} : setting;
  const detailed = options.mode === 'detailed';
  const balanced = options.mode !== 'minimal';
  const notes = options.notes ?? true;
  const occurrences = (index.sites.get(item.id) ?? []).map(({ file, usage, code }) => {
    const elements = options.elements ?? balanced;
    const site: SourceOccurrence = {
      text: '',
      location: structuredClone(usage.location),
      ...(options.file !== false && { file }),
      scopes: options.scope === false ? [] : detailed ? [...usage.scopes] : usage.scopes.slice(-1),
      variables: (options.variables ?? balanced) ? [...usage.variables] : [],
      elements: elements ? [...usage.elements] : [],
      ...(elements && usage.attribute && { attribute: usage.attribute }),
      siblings: (options.siblings ?? balanced) ? [...usage.siblings] : [],
      arguments: (options.arguments ?? detailed) ? [...usage.arguments] : [],
      comments: (options.comments ?? detailed) ? [...usage.comments] : [],
      notes: notes ? [...usage.notes] : [],
    };
    site.text = compose([site], [], options);
    const mode = options.source;
    if (mode && (mode === 'outline' || code)) {
      Object.defineProperty(site, 'source', {
        get() {
          if (mode === 'outline') return outline(site, item.source);
          if (mode === 'file') return code;
          const { start, end } = usage.location;
          const stop = code.indexOf('\n', end.offset);
          return code.slice(code.lastIndexOf('\n', start.offset - 1) + 1, stop < 0 ? undefined : stop);
        },
      });
    }
    return site;
  });
  return { occurrences, text: compose(occurrences, notes ? item.notes : [], options) };
}

// Read lazy source views only for explicitly structured output.
export function serializeContext(
  context: SourceContext,
  format: 'text' | 'structured' = 'text',
): string | SourceContext {
  if (format === 'text') return context.text;
  return {
    text: context.text,
    occurrences: context.occurrences.map((site) => {
      const source = site.source;
      return source === undefined ? site : { ...site, source };
    }),
  };
}

export function contextField(context: SourceContext, format?: 'text' | 'structured') {
  const value = serializeContext(context, format);
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export function needsCode(options: true | SourceContextOptions) {
  return options !== true && (options.source === 'file' || options.source === 'snippet');
}
