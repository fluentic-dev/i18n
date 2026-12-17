import { lintSource, type SourceDiagnostic } from '@fluentic/i18n-compiler';
import { glob } from 'fast-glob';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { displayPath } from './display-path';
import { contextualError } from './errors';
import { extractMessages } from './extract';
import { hashText } from './hash';
import { getPaths, recordId, writeJson } from './store';
import type { MessageRecord } from './types';

const collator = new Intl.Collator('en');

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  // Distinct keys can collate equally, for example composed and decomposed accents.
  return collator.compare(a, b) || (a < b ? -1 : 1);
}

export function compareMessages(a: MessageRecord, b: MessageRecord): number {
  return compareText(a.context ?? '', b.context ?? '') || compareText(a.source, b.source);
}

const CACHE_VERSION = 7;
export type ExtractStats = { files: number; cached: number; parsed: number; skipped: number; removed: number; };

type FileHash = { hash: number; size: number; updated: number; };
type FileHashes = {
  version: number;
  rootDir: string;
  fingerprint: string;
  hashes: Record<string, FileHash>;
};
type ExtractCache = {
  version: number;
  files: string[];
  messages: Record<string, MessageRecord[]>;
  diagnostics: Record<string, SourceDiagnostic[]>;
};

async function readCache<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function validHashes(value: FileHashes): boolean {
  return Boolean(
    value && typeof value === 'object' && value.hashes && typeof value.hashes === 'object' &&
      Object.values(value.hashes).every((item) =>
        item && typeof item.hash === 'number' && typeof item.size === 'number' && typeof item.updated === 'number'
      ),
  );
}

function validExtract(value: ExtractCache): boolean {
  return Boolean(
    value && typeof value === 'object' && Array.isArray(value.files) &&
      value.files.every((file) => typeof file === 'string') && value.messages && typeof value.messages === 'object' &&
      Object.values(value.messages).every(Array.isArray) && value.diagnostics &&
      typeof value.diagnostics === 'object' &&
      Object.values(value.diagnostics).every(Array.isArray),
  );
}

export function mayContainMessages(text: string): boolean {
  return /(?:from\s*|require\s*\(\s*)['"]@fluentic\/i18n(?:\/core)?['"]/.test(text) &&
    /(?:\.\s*(?:msg|text|jsx)|\[\s*['"](?:msg|text|jsx)['"]\s*\])\s*\(/.test(text);
}

export async function extractWithCache(
  config: ReturnType<typeof import('./config').prepareConfig>,
  onFile: (file: string) => void,
  { lint = false, onSummary, onDiagnostic, sourceFiles }: {
    lint?: boolean;
    onSummary?: (stats: ExtractStats) => void;
    onDiagnostic?: (file: string, diagnostic: SourceDiagnostic) => void;
    sourceFiles?: Map<string, string>;
  } = {},
): Promise<MessageRecord[]> {
  const rootDir = path.resolve(config.root);
  if (!(await stat(rootDir)).isDirectory()) {
    throw new Error(`Source root is not a folder: ${displayPath(rootDir)}. Check config.root.`);
  }
  const includes = config.files?.includes ?? ['**/*.{ts,tsx,js,jsx}'];
  const excludes = ['node_modules/**', ...(config.files?.excludes ?? [])];
  const checks = lint ? config.lint?.parameterChecks : undefined;
  const parameterChecks = typeof checks === 'object' ? { msg: checks.msg, text: checks.text, jsx: checks.jsx } : checks;
  // Predicates may close over changing state, so their results cannot be reused.
  let reusable = true;
  const fingerprint = JSON.stringify([CACHE_VERSION, includes, excludes, lint, parameterChecks], (_, value) => {
    if (typeof value === 'function') reusable = false;
    return value;
  });
  const paths = getPaths(config);
  const emptyHashes: FileHashes = { version: CACHE_VERSION, rootDir, fingerprint, hashes: {} };
  const emptyExtract: ExtractCache = { version: CACHE_VERSION, files: [], messages: {}, diagnostics: {} };
  let hashes = await readCache(paths.fileHashes, emptyHashes);
  let extracted = await readCache(paths.extractCache, emptyExtract);

  if (
    !reusable || !validHashes(hashes) || !validExtract(extracted) || hashes.version !== CACHE_VERSION ||
    hashes.rootDir !== rootDir || hashes.fingerprint !== fingerprint || extracted.version !== CACHE_VERSION
  ) {
    hashes = emptyHashes;
    extracted = emptyExtract;
  }

  const entries = await glob(includes, {
    cwd: rootDir,
    ignore: excludes,
    followSymbolicLinks: false,
    stats: true,
  });
  entries.sort((a, b) => a.path.localeCompare(b.path));
  const files = entries.map((entry) => entry.path);
  const fileSet = new Set(files);
  const stats: ExtractStats = {
    files: files.length,
    cached: 0,
    parsed: 0,
    skipped: 0,
    removed: extracted.files.filter((file) => !fileSet.has(file)).length,
  };
  const nextHashes: Record<string, FileHash> = {};
  const nextMessages: Record<string, MessageRecord[]> = {};

  const diagnostics: Record<string, SourceDiagnostic[]> = {};
  for (const entry of entries) {
    const file = entry.path;
    const updated = entry.stats?.mtimeMs ?? 0;
    const size = entry.stats?.size ?? 0;
    const cachedHash = hashes.hashes[file];
    const cachedMessages = extracted.messages[file];

    if (cachedHash && cachedMessages && cachedHash.updated === updated && cachedHash.size === size) {
      nextHashes[file] = cachedHash;
      nextMessages[file] = cachedMessages;
      if (extracted.diagnostics[file]) diagnostics[file] = extracted.diagnostics[file];
      stats.cached++;
      continue;
    }

    const text = await readFile(path.join(rootDir, file), 'utf8');
    const hash = hashText(text);
    nextHashes[file] = { hash, size, updated };

    if (cachedHash && cachedMessages && cachedHash.hash === hash) {
      nextMessages[file] = cachedMessages;
      if (extracted.diagnostics[file]) diagnostics[file] = extracted.diagnostics[file];
      stats.cached++;
      continue;
    }

    if (lint || mayContainMessages(text)) {
      try {
        if (lint) {
          const result = lintSource(text, file, undefined, { parameterChecks });
          nextMessages[file] = result.messages.map((item) => ({
            ...item,
            id: recordId(item.context, item.source),
          })) as MessageRecord[];
          if (result.diagnostics.length) diagnostics[file] = result.diagnostics;
        } else {
          nextMessages[file] = extractMessages(text, file, {
            onWarning: (warning) => (diagnostics[file] ??= []).push({ severity: 'warning', ...warning }),
          });
        }
      } catch (error) {
        throw contextualError(`Could not extract messages from ${displayPath(file)}`, error);
      }
      stats.parsed++;
      onFile(file);
    } else {
      nextMessages[file] = [];
      stats.skipped++;
    }
  }

  const nextExtract: ExtractCache = { version: CACHE_VERSION, files, messages: nextMessages, diagnostics };
  const nextFileHashes: FileHashes = {
    version: CACHE_VERSION,
    rootDir,
    fingerprint: reusable ? fingerprint : 'uncacheable',
    hashes: nextHashes,
  };
  await writeJson(paths.fileHashes, nextFileHashes);
  await writeJson(paths.extractCache, nextExtract);

  const messages = new Map<string, MessageRecord>();
  for (const file of files) {
    for (const item of nextMessages[file]) {
      sourceFiles?.set(item.id, path.join(rootDir, file));
      const previous = messages.get(item.id);
      if (!previous) {
        messages.set(item.id, item);
        continue;
      }
      if (JSON.stringify(previous.meta) !== JSON.stringify(item.meta)) {
        throw new Error(`[i18n] conflicting metadata for ${JSON.stringify(item.source)}`);
      }
      previous.notes = [...new Set([...previous.notes, ...item.notes])];
    }
  }
  for (const [file, entries] of Object.entries(diagnostics)) {
    for (const diagnostic of entries) onDiagnostic?.(file, diagnostic);
  }
  onSummary?.(stats);
  return [...messages.values()].sort(compareMessages);
}
