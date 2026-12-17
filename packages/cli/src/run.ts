import { compileCatalog } from '@fluentic/i18n-compiler';
import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { compareMessages, type ExtractStats, extractWithCache } from './cache';
import { getConfigEnv, type I18nConfig, prepareConfig } from './config';
import { exportContext, exportPlural, exportSelection, importDestination, selectRecords } from './converter';
import { resolveConverter } from './converters';
import { displayPath } from './display-path';
import { contextualError, errorMessage } from './errors';
import type { Reporter } from './events';
import { noSymlinks } from './exchange-paths';
import { hashText } from './hash';
import { checkForbiddenMessages, type LintDiagnostic, reportDiagnostics } from './lint';
import { resolveProvider } from './provider';
import { composeSourceContext, indexSource, needsCode } from './source-context';
import { getPaths, readMeta, readRecords, recordId, writeJson, writeMeta, writeRecords } from './store';
import { adaptIcuPlurals, prepareMessage } from './translation-message';
import type {
  DefinedTranslator,
  ExchangeOptions,
  ExportOptions,
  ImportOptions,
  MessageRecord,
  TranslationItem,
  TranslationRecord,
  TranslationRequest,
  TranslationResult,
  Translator,
} from './types';
import { validateTranslators } from './validate-translators';

export type ExtractionOptions = { lint?: boolean; strict?: boolean; };

export async function extract(
  config: I18nConfig,
  report?: Reporter,
  options: ExtractionOptions = {},
): Promise<MessageRecord[]> {
  const prepared = (await import('./config')).prepareConfig(config);
  report?.({ type: 'phase:start', phase: 'extract' });
  report?.({
    type: 'info',
    message: `Source: ${displayPath(prepared.root)}\nCatalogs: ${displayPath(getPaths(prepared).translations)}`,
  });
  const started = Date.now();
  let stats!: ExtractStats;
  const lint = options.lint ?? (prepared.lint !== undefined || options.strict === true);
  const diagnostics: LintDiagnostic[] = [];
  const sourceFiles = lint && prepared.lint?.forbiddenMessages ? new Map<string, string>() : undefined;
  const messages = await extractWithCache(
    prepared,
    (file) => report?.({ type: 'file:processed', file }),
    {
      lint,
      sourceFiles,
      onSummary: (value) => {
        stats = value;
      },
      onDiagnostic: (file, item) =>
        diagnostics.push({ ...item, file: lint ? path.resolve(prepared.root, file) : file }),
    },
  );
  if (sourceFiles) {
    await checkForbiddenMessages(
      prepared.lint?.forbiddenMessages,
      messages,
      (item) => sourceFiles.get(item.id)!,
      (severity, code, file, message) => diagnostics.push({ severity, code, file, message }),
    );
  }
  if (!stats.files || !messages.length) {
    diagnostics.push({
      severity: 'warning',
      file: prepared.root,
      code: !stats.files ? 'no-files' : 'no-messages',
      message: !stats.files
        ? `No source files matched in ${
          JSON.stringify(displayPath(prepared.root))
        }. Check files.includes and files.excludes in your config.`
        : 'No translatable messages found. Check your source files and @fluentic/i18n imports.',
    });
  }
  const { errors, warnings } = reportDiagnostics(diagnostics, report);
  if (errors || (options.strict && warnings)) {
    const detail = report ? '' : diagnostics.map((d) => `\n${d.file} [${d.code}] ${d.message}`).join('');
    throw new Error(`Source lint failed with ${errors} errors and ${warnings} warnings.${detail}`);
  }
  await syncTranslationFiles(prepared, messages);
  report?.({
    type: 'phase:end',
    phase: 'extract',
    details: {
      Files: `${stats.files} matched · ${stats.cached} cached · ${stats.parsed} parsed`,
      Skipped: `${stats.skipped} ${
        stats.skipped === 1 ? 'file' : 'files'
      } with no translatable messages · ${stats.removed} removed`,
      Messages: `${messages.length} unique · ${prepared.languages.targets.length} target ${
        prepared.languages.targets.length === 1 ? 'language' : 'languages'
      }`,
    },
    summary: `${stats.files} files matched; ${stats.cached} cached, ${stats.parsed} parsed, ${stats.skipped} ${
      stats.skipped === 1 ? 'file' : 'files'
    } with no translatable messages, ${stats.removed} removed. ${messages.length} unique messages; ${prepared.languages.targets.length} target languages. ${
      Date.now() - started
    } ms.`,
  });
  return messages;
}

function getCatalogFormats(formats: I18nConfig['catalogFormat']) {
  const selected = formats === undefined ? ['jsonl'] : Array.isArray(formats) ? formats : [formats];
  const supported = ['jsonl', 'json', 'cjs', 'mjs'];

  if (selected.length === 0 || selected.some((format) => !supported.includes(format))) {
    throw new Error('[i18n] catalogFormat must contain at least one supported format');
  }

  return selected;
}

async function replaceRecords(file: string, records: TranslationRecord[]) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeRecords(temporary, records);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function moveTranslations(config: I18nConfig, to: 'auto' | 'manual', report?: Reporter) {
  if (to !== 'auto' && to !== 'manual') throw new Error('Choose auto or manual as the destination.');
  const prepared = prepareConfig(config);
  const from = to === 'auto' ? 'manual' : 'auto';
  report?.({ type: 'phase:start', phase: 'move' });
  const messages = (await readMessages(prepared)).sort(compareMessages);
  if (!messages.length) throw new Error('No source messages. Run extract first.');
  function checkUnique(records: MessageRecord[], file: string) {
    if (new Set(records.map((item) => item.id)).size !== records.length) {
      throw new Error(`Duplicate messages in ${displayPath(file)}. Resolve duplicates before moving translations.`);
    }
  }
  checkUnique(messages, getPaths(prepared).meta);
  const pending = [];
  let copied = 0;
  let matched = 0;
  let conflicts = 0;
  // Validate every target before clearing any translations.
  for (const language of prepared.languages.targets) {
    const paths = getPaths(prepared, language);
    const auto = await readRecords(paths.auto, messages);
    const manual = await readRecords(paths.manual, messages);
    checkUnique(auto, paths.auto!);
    checkUnique(manual, paths.manual!);
    const source = from === 'auto' ? auto : manual;
    const count = source.filter((item) => item.translation).length;
    const inOrder = (rows: TranslationRecord[]) =>
      rows.every((row, index) => index === 0 || compareMessages(rows[index - 1], row) <= 0);
    if (!count && inOrder(auto) && inOrder(manual)) continue;
    const destination = new Map((to === 'auto' ? auto : manual).map((row) => [row.id, row.translation]));
    for (const row of source) {
      if (!row.translation) continue;
      const existing = destination.get(row.id);
      if (!existing) copied++;
      else if (existing === row.translation) matched++;
      else conflicts++;
    }
    pending.push({ language, paths, count, records: selectRecords(messages, auto, manual) });
  }
  const blanks = mergeLayer(messages, [], from);
  const format = new Intl.NumberFormat('en-US').format;
  for (const { language, paths, count, records } of pending) {
    // A failed second rename leaves a complete destination and a retryable source.
    await replaceRecords(paths[to]!, records);
    await replaceRecords(paths[from]!, blanks);
    report?.({
      type: 'info',
      verbose: true,
      message: `${language}: ${count ? `cleared ${format(count)} entries in ${from}.jsonl` : 'sorted only'}`,
    });
  }
  const total = copied + matched + conflicts;
  const details: Record<string, string> = { Direction: `${from}.jsonl → ${to}.jsonl` };
  if (total) {
    const languages = pending.filter((item) => item.count).length;
    details.Copied = `${format(copied)} into empty entries`;
    if (matched) details.Unchanged = `${format(matched)} already matched`;
    if (conflicts) {
      details.Conflicts = `${format(conflicts)} · ${
        to === 'auto' ? 'replaced auto text with manual text' : 'kept existing manual text and discarded auto text'
      }`;
    }
    details.Cleared = `${format(total)} ${total === 1 ? 'entry' : 'entries'} in ${from}.jsonl across ${languages} ${
      languages === 1 ? 'language' : 'languages'
    }`;
  } else {
    details.Status = `No translations to move. ${from}.jsonl is already blank.`;
  }
  const sorted = pending.filter((item) => !item.count).map((item) => item.language);
  if (sorted.length) details['Sorted only'] = sorted.join(', ');
  report?.({ type: 'phase:end', phase: 'move', details });
}

export async function merge(config: I18nConfig, report?: Reporter): Promise<void> {
  const prepared = (await import('./config')).prepareConfig(config);
  const formats = getCatalogFormats(prepared.catalogFormat);
  report?.({ type: 'phase:start', phase: 'merge' });
  const hashes: Record<string, number> = {};
  const messages = await readMessages(prepared);
  if (!messages.length) {
    report?.({
      type: 'warning',
      message:
        'No source messages in the catalog. Run fluentic-i18n extract first, and check your file patterns if it finds none.',
    });
  }

  // Check every authoring layer before writing any output.
  for (const languageId of prepared.languages.targets) {
    const paths = getPaths(prepared, languageId);
    await readRecords(paths.auto, messages);
    await readRecords(paths.manual, messages);
  }

  for (const languageId of prepared.languages.targets) {
    const paths = getPaths(prepared, languageId);
    const merged = await readableMerged(prepared, languageId, messages);
    const ordered = [...merged].sort(compareMessages);
    const rows = prepared.compiled
      ? [
        { compiled: true },
        ...compileCatalog(ordered, {
          hashLength: typeof prepared.compiled === 'object' ? prepared.compiled.hashLength : undefined,
        }),
      ]
      : ordered.filter((item) => item.translation !== '').map((item) =>
        item.context ? [item.context, item.source, item.translation] : [item.source, item.translation]
      );
    const allFormats = ['jsonl', 'json', 'cjs', 'mjs'] as const;

    for (const format of allFormats) {
      const file = paths.merged!.replace(/\.jsonl$/, `.${format}`);

      if (!formats.includes(format)) {
        await rm(file, { force: true });
        continue;
      }

      const lines = rows.map((row) => JSON.stringify(row));
      const content = format === 'jsonl'
        ? lines.join('\n') + (lines.length ? '\n' : '')
        : format === 'json'
        ? `[\n${lines.map((line) => `  ${line},\n`).join('')}  null\n]\n`
        : `${format === 'cjs' ? 'module.exports = ' : 'export default '}[\n${
          lines.map((line) => `  ${line},\n`).join('')
        }];\n`;

      await writeFile(file, content);
    }
    await rm(paths.merged! + '.meta.json', { force: true });
    // Hash the runtime rows rather than the authoring records. Compiler options can
    // change the emitted catalog even when every translation remains unchanged.
    hashes[languageId] = hashText(rows.map((row) => JSON.stringify(row)).join('\n'));
    const translatedCount = merged.filter((item) => item.translation).length;
    report?.({
      type: 'info',
      details: {
        [languageId]: `${translatedCount}/${messages.length} translated · ${messages.length - translatedCount} missing`,
      },
      message: `${languageId}: ${translatedCount}/${messages.length} translated; ${
        messages.length - translatedCount
      } missing.`,
    });
  }
  if (prepared.hashes !== false) await writeJson(getPaths(prepared).hash, hashes);
  report?.({
    type: 'phase:end',
    phase: 'merge',
    details: {
      Files: `${prepared.languages.targets.length * formats.length} written`,
      Formats: formats.join(', '),
      Catalogs: displayPath(getPaths(prepared).translations),
    },
    summary: `${prepared.languages.targets.length * formats.length} catalog files (${formats.join(', ')}) in ${
      displayPath(getPaths(prepared).translations)
    }.`,
  });
}

/** Rebuild generated catalogs after authoring conflicts have been resolved. */
export async function conflict(config: I18nConfig, report?: Reporter): Promise<void> {
  report?.({ type: 'phase:start', phase: 'conflict' });
  report?.({
    type: 'info',
    message: 'Rebuilding catalogs from resolved authoring files. Unresolved conflict markers will stop the command.',
  });
  await merge(config, report);
  report?.({
    type: 'phase:end',
    phase: 'conflict',
    details: { Status: 'Catalogs rebuilt from resolved authoring files' },
  });
}

export async function translateAuto(config: I18nConfig, report?: Reporter, concurrency?: number): Promise<void> {
  await translate(config, report, true, concurrency);
}

async function translate(
  config: I18nConfig,
  report: Reporter | undefined,
  suggestMerge: boolean,
  concurrency?: number,
): Promise<void> {
  const prepared = (await import('./config')).prepareConfig(config);
  report?.({ type: 'phase:start', phase: 'translate' });
  const env = getConfigEnv(config);
  const configured = config.getTranslator ? config.getTranslator({ env }) : config.translator;
  if (config.getTranslator) validateTranslators(configured, 'getTranslator()');
  if (!configured || (Array.isArray(configured) && !configured.length)) {
    report?.({
      type: 'phase:end',
      phase: 'translate',
      summary: 'Skipped; no translator configured.',
      details: {
        Status: 'Skipped; no translator configured',
        Next: 'Set translator or getTranslator in your config, or continue with manual translations',
      },
    });
    return;
  }
  let index: Awaited<ReturnType<typeof indexSource>> | undefined;
  let totalTranslated = 0;
  let totalMissing = 0;
  const source = await readMessages(prepared);
  for (const languageId of prepared.languages.targets) {
    const paths = getPaths(prepared, languageId);
    const manual = await readRecords(paths.manual, source);
    const auto = await readRecords(paths.auto, source);
    const existing = new Set([...manual, ...auto].filter((item) => item.translation).map((item) => item.id));
    const items = source.filter((item) => !existing.has(item.id));
    if (!items.length) {
      report?.({
        type: 'info',
        message: `${languageId}: ${
          source.length ? 'up to date; no missing translations.' : 'no source messages. Run extract first.'
        }`,
      });
      continue;
    }
    const request = {
      sourceLanguageId: prepared.languages.source,
      targetLanguageId: languageId,
      items,
      env,
    };
    let translator: DefinedTranslator | null;
    try {
      translator = await selectTranslator(configured, request);
    } catch (error) {
      throw contextualError(`Translator support check failed for ${prepared.languages.source} -> ${languageId}`, error);
    }
    if (!translator) {
      report?.({
        type: 'warning',
        message:
          `No configured translator supports ${prepared.languages.source} -> ${languageId}. ${items.length} messages remain untranslated. Configure a fallback provider or translate them manually.`,
      });
      totalMissing += items.length;
      continue;
    }
    report?.({
      type: 'info',
      message: `${languageId}: translating ${items.length} ${
        items.length === 1 ? 'message' : 'messages'
      } (${prepared.languages.source} -> ${languageId})`,
    });
    let translated: TranslationRecord[];
    try {
      const settings = config.translation;
      const provider = resolveProvider(translator, env);
      const setting = provider.sourceContext;
      if (setting) {
        const needCode = needsCode(setting);
        if (!index || (needCode && !index.includesCode)) index = await indexSource(prepared, needCode);
        const usageIndex = index;
        request.items = items.map((item) => ({
          ...item,
          sourceContext: composeSourceContext(usageIndex, item, setting),
        }));
      }
      const effective = {
        ...provider,
        batch: settings?.batch ?? translator.batch,
        plural: settings?.plural ?? translator.plural,
      };
      translated = await translateLanguage(
        effective,
        request,
        paths.auto!,
        auto,
        report,
        concurrency ?? settings?.concurrency,
      );
    } catch (error) {
      throw contextualError(`Translation failed for ${prepared.languages.source} -> ${languageId}`, error, {
        Step: 'translate',
        Languages: `${prepared.languages.source} -> ${languageId}`,
      });
    }
    totalTranslated += translated.length;
    totalMissing += items.length - translated.length;
    report?.({
      type: 'info',
      details: { [languageId]: `${translated.length} translated · ${items.length - translated.length} missing` },
      message: `${languageId}: ${translated.length} translated; ${items.length - translated.length} still missing.`,
    });
    for (const item of translated) report?.({ type: 'message:translated', id: item.id, languageId });
  }
  report?.({
    type: 'phase:end',
    phase: 'translate',
    details: {
      Translated: String(totalTranslated),
      Missing: String(totalMissing),
      ...(totalTranslated && suggestMerge ? { Next: 'fluentic-i18n merge' } : {}),
    },
    summary: `${totalTranslated} messages translated; ${totalMissing} still missing.${
      totalTranslated && suggestMerge ? ' Run fluentic-i18n merge to rebuild runtime catalogs.' : ''
    }`,
  });
}

async function selectTranslator(
  configured: Translator | Translator[],
  request: Parameters<NonNullable<DefinedTranslator['support']>>[0],
): Promise<DefinedTranslator | null> {
  const translators = (Array.isArray(configured) ? configured : [configured]).map(normalizeTranslator);
  for (const translator of translators) {
    const supported = translator.support ? await translator.support(request) : true;
    if (typeof supported !== 'boolean') {
      throw new Error('Translator support must return a boolean. Check the support callback.');
    }
    if (supported) return translator;
  }
  return null;
}

function normalizeTranslator(translator: Translator): DefinedTranslator {
  return typeof translator === 'function'
    ? { translate: translator, batch: 50, xml: false }
    : { ...translator, batch: translator.batch ?? 50, xml: translator.xml ?? false };
}

async function translateLanguage(
  translator: DefinedTranslator & { sharedContext: boolean; },
  request: TranslationRequest,
  file: string,
  auto: TranslationRecord[],
  report?: Reporter,
  concurrency = translator.concurrency === undefined ? 1 : translator.concurrency,
) {
  const translated = new Map<string, TranslationRecord>();
  const groups = new Map<string | undefined, TranslationItem[]>();
  const xml = translator.xml;
  const enabled = typeof xml === 'boolean' ? xml : xml.enabled !== false;
  const collectors = new Map<string, (value: string) => void>();
  for (const original of request.items) {
    const { chunks, restore } = prepareMessage(
      original.source,
      request.targetLanguageId,
      xml,
      translator.plural,
      request.sourceLanguageId,
    );
    const values: string[] = [];
    let remaining = chunks.length;
    function finish() {
      try {
        const translation = restore(values);
        if (translation) {
          const { sourceContext: _usage, ...record } = original;
          translated.set(original.id, { ...record, translation, origin: 'auto' });
        }
      } catch (error) {
        throw contextualError(`Invalid automatic translation of ${JSON.stringify(original.source)}`, error);
      }
    }
    if (!remaining) {
      finish();
      continue;
    }
    const hint = typeof translator.context === 'function' ? translator.context(original) : translator.context;
    if (hint !== undefined && typeof hint !== 'string') {
      throw new Error('Translator context must return a string or undefined');
    }
    const generated = translator.sharedContext ? original.sourceContext?.text : undefined;
    const context = [...new Set([hint?.trim(), generated].filter(Boolean))].join('\n') || undefined;
    const items = groups.get(context) ?? [];
    groups.set(context, items);
    chunks.forEach((source, chunkIndex) => {
      const chunked = !enabled && (chunks.length > 1 || source !== original.source);
      const id = chunked ? original.id + '#chunk-' + chunkIndex : original.id;
      items.push({
        ...original,
        id,
        source,
        ...(chunked &&
          { originalSource: original.source, originalId: original.id, chunkIndex, chunkCount: chunks.length }),
      });
      collectors.set(id, (value) => {
        values[chunkIndex] = value;
        if (--remaining === 0) finish();
      });
    });
  }
  const batches = Array.from(groups).flatMap(([context, group]) =>
    chunk(group, translator.batch).map((items) => ({ items, ...(context && { context }) }))
  );
  const threshold = Math.min(10, Math.ceil(request.items.length / 100));
  let saved = 0;
  let lastSave = performance.now();
  let scheduledAt = Infinity;
  let timer: NodeJS.Timeout | undefined;
  let writes = Promise.resolve();
  let writeFailure: { error: unknown; } | undefined;

  // Serialize snapshots so a slower write can never replace a newer checkpoint.
  function checkpoint() {
    clearTimeout(timer);
    timer = undefined;
    scheduledAt = Infinity;
    writes = writes.then(async () => {
      if (writeFailure || translated.size === saved) return;
      const count = translated.size;
      const records = [
        ...auto.filter((item) => !translated.has(item.id)),
        ...request.items.flatMap((item) => translated.get(item.id) ?? []),
      ];
      await replaceRecords(file, records.sort(compareMessages));
      saved = count;
      lastSave = performance.now();
      progress();
    }).catch((error) => {
      writeFailure = { error };
    });
    return writes;
  }

  function collect(batch: TranslationItem[], results: TranslationResult[]) {
    const byId = new Map(results.map((item) => [item.id, item.translation]));
    for (const item of batch) {
      const value = byId.get(item.id);
      if (value?.trim()) collectors.get(item.id)!(value);
    }
  }

  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error('Translator concurrency must be a positive integer');
  }
  let next = 0;
  let active = 0;
  let failure: { error: unknown; } | undefined;
  const progress = () =>
    report?.({
      type: 'translation:progress',
      languageId: request.targetLanguageId,
      completed: translated.size,
      saved,
      active,
      total: request.items.length,
    });
  async function worker() {
    while (!failure && !writeFailure && next < batches.length) {
      const index = next++;
      active++;
      try {
        progress();
        const result = await translator.translate({ ...request, ...batches[index] });
        if (
          !Array.isArray(result) ||
          result.some((item) => !item || typeof item.id !== 'string' || typeof item.translation !== 'string')
        ) {
          throw new Error(
            'Invalid translator response. Return an array of { id, translation } objects with string values.',
          );
        }
        collect(batches[index].items, result);
      } catch (error) {
        failure ??= { error };
      } finally {
        active--;
        progress();
      }
      const pending = translated.size - saved;
      if (pending > 0) {
        const now = performance.now();
        // Coalesce fast responses, but flush immediately once ten messages are ready.
        const due = pending >= 10 ? now : pending >= threshold ? lastSave + 250 : now + 5000;
        if (due <= now) await checkpoint();
        else if (due < scheduledAt) {
          clearTimeout(timer);
          scheduledAt = due;
          timer = setTimeout(checkpoint, due - now);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, batches.length) }, worker));
  await checkpoint();
  if (writeFailure) throw writeFailure.error;
  if (failure) throw failure.error;
  return [...translated.values()];
}

function chunk<T>(items: T[], batch: number | false): T[][] {
  const size = batch === false ? 1 : batch;
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

export async function update(
  config: I18nConfig,
  report?: Reporter,
  concurrency?: number,
  options?: ExtractionOptions,
): Promise<void> {
  report?.({ type: 'phase:start', phase: 'update' });
  await extract(config, report, options);
  await translate(config, report, false, concurrency);
  await merge(config, report);
  report?.({
    type: 'phase:end',
    phase: 'update',
    details: { Status: 'Extraction, translation, and catalog merge completed' },
    summary: 'Extraction, automatic translation, and catalog merge completed. Review any warnings above.',
  });
}

function exchangeRoot(config: I18nConfig, name: string, options: ExchangeOptions, report?: Reporter): string {
  const root = path.resolve(options.directory ?? path.join(getPaths(prepareConfig(config)).exports, name));
  report?.({
    type: 'info',
    message: `Exchange folder: ${displayPath(root)}${options.directory === undefined ? ' (default)' : ''}`,
    details: { Exchange: `${displayPath(root)}${options.directory === undefined ? ' (default)' : ''}` },
  });
  return root;
}

function checkExchangeLanguages(languages: string[]): void {
  const seen = new Set<string>();
  for (const language of languages) {
    if (!/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/.test(language) || seen.has(language.toLowerCase())) {
      throw new Error(`Unsafe or duplicate target locale: ${JSON.stringify(language)}`);
    }
    seen.add(language.toLowerCase());
  }
}

export async function exportTranslations(
  config: I18nConfig,
  converterName: string,
  report?: Reporter,
  options: ExportOptions = {},
): Promise<void> {
  const prepared = prepareConfig(config);
  const handler = resolveConverter(config, converterName);
  checkExchangeLanguages(prepared.languages.targets);
  report?.({ type: 'phase:start', phase: 'export' });
  report?.({ type: 'info', message: `Converter: ${converterName}` });
  const root = exchangeRoot(config, converterName, options, report);
  await noSymlinks(root, root);
  const plural = exportPlural(config, handler.converter, options);
  if (handler.kind === 'folder') {
    await handler.export(config, { ...options, directory: root, plural }, report);
    report?.({
      type: 'phase:end',
      phase: 'export',
      details: { Status: 'Export complete' },
      summary: `${converterName} written to ${displayPath(root)}.`,
    });
    return;
  }
  const converter = handler.converter;
  if (!converter.export) {
    throw new Error(
      `Converter "${converterName}" does not provide an export function. Add export to this converter in config.converter, or choose another format.`,
    );
  }
  const { mkdir, writeFile } = await import('node:fs/promises');
  const selection = exportSelection(config, converter, options);
  const messages = await readMessages(prepared);
  const setting = exportContext(config, converter, options);
  const index = setting ? await indexSource(prepared, needsCode(setting)) : undefined;
  const pending: Array<{ target: string; content: string | Uint8Array; }> = [];
  const seen = new Set<string>();
  for (const languageId of prepared.languages.targets) {
    const paths = getPaths(prepared, languageId);
    const records = selectRecords(
      messages,
      selection.from === 'manual' ? [] : await readRecords(paths.auto, messages),
      selection.from === 'auto' ? [] : await readRecords(paths.manual, messages),
      selection,
    );
    const exportRoot = path.join(root, languageId);
    let result;
    try {
      const sourceLanguageId = prepared.languages.source;
      const items = records.map((item) => {
        const template = adaptIcuPlurals(item.source, { sourceLanguageId, targetLanguageId: languageId, plural });
        return {
          ...item,
          ...(template !== item.source && { template }),
          ...(setting && index && { sourceContext: composeSourceContext(index, item, setting) }),
        };
      });
      result = await converter.export({
        ...selection,
        sourceLanguageId,
        languageId,
        items,
        ...(setting && { sourceContextFormat: setting.format ?? 'text' }),
      });
      if (
        !result || !Array.isArray(result.files) || result.files.some((file) =>
          !file || typeof file.path !== 'string' ||
          !(typeof file.content === 'string' || file.content instanceof Uint8Array)
        )
      ) {
        throw new Error('Invalid converter response. Return { files: [{ path, content }] } with text or byte content.');
      }
    } catch (error) {
      throw contextualError(`Converter "${converterName}" export failed for ${languageId}`, error);
    }
    report?.({
      type: 'info',
      details: {
        [languageId]: `${records.length} ${records.length === 1 ? 'message' : 'messages'} · ${result.files.length} ${
          result.files.length === 1 ? 'file' : 'files'
        } prepared`,
      },
      message: `${languageId}: ${records.length} messages; ${result.files.length} export files.`,
    });
    for (const file of result.files) {
      const target = path.resolve(exportRoot, file.path);
      if (!target.startsWith(`${exportRoot}${path.sep}`) || seen.has(target)) {
        throw new Error(`Converter returned an invalid or duplicate path: ${file.path}`);
      }
      seen.add(target);
      await noSymlinks(target, root);
      pending.push({ target, content: file.content });
    }
  }
  for (const { target, content } of pending) {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
    report?.({ type: 'file:processed', file: target });
  }
  report?.({
    type: 'phase:end',
    phase: 'export',
    details: { Files: `${pending.length} written`, Languages: String(prepared.languages.targets.length) },
    summary: `${pending.length} files written to ${displayPath(root)} (${converterName}).`,
  });
}

export async function importTranslations(
  config: I18nConfig,
  converterName: string,
  report?: Reporter,
  options: ImportOptions = {},
): Promise<void> {
  const prepared = prepareConfig(config);
  const handler = resolveConverter(config, converterName);
  checkExchangeLanguages(prepared.languages.targets);
  const to = importDestination(config, options);
  report?.({ type: 'phase:start', phase: 'import' });
  report?.({ type: 'info', message: `Destination: ${to}.jsonl` });
  report?.({ type: 'info', message: `Converter: ${converterName}` });
  const root = exchangeRoot(config, converterName, options, report);
  await noSymlinks(root, root);
  if (handler.kind === 'folder') {
    let filesUpdated = 0;
    await handler.import(config, { directory: root, to }, (event) => {
      if (event.type === 'file:processed') filesUpdated++;
      report?.(event);
    });
    report?.({
      type: 'phase:end',
      phase: 'import',
      details: filesUpdated ? { Next: 'fluentic-i18n merge' } : {},
      summary: `${converterName} imported from ${displayPath(root)}.`,
    });
  } else {
    const converter = handler.converter;
    if (!converter.import) {
      throw new Error(
        `Converter "${converterName}" does not provide an import function. Add import to this converter in config.converter, or choose another format.`,
      );
    }
    const { readFile, readdir } = await import('node:fs/promises');
    const messages = await readMessages(prepared);
    const sourceById = new Map(messages.map((item) => [item.id, item]));
    let importedCount = 0;
    const pending: Array<{ file: string; records: TranslationRecord[]; }> = [];
    for (const languageId of prepared.languages.targets) {
      const exportRoot = path.join(root, languageId);
      const files = await collectFiles(exportRoot, readdir);
      if (!files.length && !handler.builtin) {
        report?.({
          type: 'warning',
          message: `${languageId}: no files found in ${
            displayPath(exportRoot)
          }; skipped. Check --input or run export first.`,
        });
        continue;
      }
      let imported: TranslationRecord[];
      try {
        imported = await converter.import({
          sourceLanguageId: prepared.languages.source,
          languageId,
          files: await Promise.all(
            files.map(async (file) => ({ path: path.relative(exportRoot, file), content: await readFile(file) })),
          ),
        });
        if (!Array.isArray(imported)) {
          throw new Error(
            'Invalid converter response. The import callback must return an array of translation records.',
          );
        }
      } catch (error) {
        throw new Error(
          `Converter "${converterName}" import failed for ${languageId} (${displayPath(exportRoot)}): ${
            errorMessage(error)
          }. No translations were changed.`,
        );
      }
      const destination = getPaths(prepared, languageId)[to]!;
      await noSymlinks(destination, getPaths(prepared).translations);
      const byId = new Map((await readRecords(destination, messages)).map((item) => [item.id, item]));
      const seen = new Set<string>();
      for (const item of imported) {
        if (
          !item || typeof item.source !== 'string' || typeof item.translation !== 'string' ||
          !(item.context === null || typeof item.context === 'string')
        ) {
          throw new Error(`${displayPath(exportRoot)}: invalid translation record. No translations were changed.`);
        }
        const id = recordId(item.context, item.source);
        const source = sourceById.get(id);
        if (!source || seen.has(id)) {
          throw new Error(
            `${displayPath(exportRoot)}: ${seen.has(id) ? 'duplicate' : 'unknown'} source/context: ${
              JSON.stringify([item.context, item.source])
            }. No translations were changed.`,
          );
        }
        seen.add(id);
        byId.set(id, { ...source, translation: item.translation, origin: 'imported' });
      }
      importedCount += imported.length;
      report?.({
        type: 'info',
        details: {
          [languageId]: `${imported.length} validated · ${files.length} ${files.length === 1 ? 'file' : 'files'}`,
        },
        message: `${languageId}: ${imported.length} translations validated from ${files.length} files.`,
      });
      pending.push({ file: destination, records: [...byId.values()].sort(compareMessages) });
    }
    // Parse and validate every locale before changing any authoring layer.
    for (const { file, records } of pending) {
      await writeRecords(file, records);
      report?.({ type: 'file:processed', file });
    }
    report?.({
      type: 'phase:end',
      phase: 'import',
      details: {
        Imported: String(importedCount),
        Files: `${pending.length} updated`,
        ...(pending.length ? { Next: 'fluentic-i18n merge' } : { Status: 'No files imported' }),
      },
      summary: `${importedCount} translations imported; ${pending.length} language files updated.`,
    });
  }
}

async function collectFiles(directory: string, readdir: typeof import('node:fs/promises').readdir): Promise<string[]> {
  await noSymlinks(directory, directory);
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed: ${displayPath(file)}`);
    if (entry.isDirectory()) files.push(...await collectFiles(file, readdir));
    else if (entry.isFile()) files.push(file);
    else throw new Error(`Unsupported exchange file: ${displayPath(file)}`);
  }
  return files;
}

function mergeLayer(
  source: MessageRecord[],
  old: TranslationRecord[],
  origin: TranslationRecord['origin'],
): TranslationRecord[] {
  const previousById = new Map(old.map((item) => [item.id, item]));
  return source.map((item) => {
    const previous = previousById.get(item.id);
    return { ...item, translation: previous?.translation ?? '', origin };
  });
}

async function readableMerged(
  config: ReturnType<typeof import('./config').prepareConfig>,
  languageId: string,
  messages?: MessageRecord[],
): Promise<TranslationRecord[]> {
  messages ??= await readMessages(config);
  const paths = getPaths(config, languageId);
  const autoRecords = await readRecords(paths.auto, messages);
  const manualRecords = await readRecords(paths.manual, messages);
  return selectRecords(messages, autoRecords, manualRecords);
}

async function syncTranslationFiles(
  config: ReturnType<typeof import('./config').prepareConfig>,
  source: MessageRecord[],
): Promise<void> {
  const previousMessages = await readMeta(getPaths(config).meta);
  const layers = await Promise.all(config.languages.targets.map(async (languageId) => {
    const paths = getPaths(config, languageId);
    return {
      paths,
      auto: await readRecords(paths.auto, previousMessages),
      manual: await readRecords(paths.manual, previousMessages),
    };
  }));

  for (const { paths, auto, manual } of layers) {
    await writeRecords(paths.auto!, mergeLayer(source, auto, 'auto'));
    await writeRecords(paths.manual!, mergeLayer(source, manual, 'manual'));
  }
  await writeMeta(getPaths(config).meta, source);
}

async function readMessages(
  config: ReturnType<typeof import('./config').prepareConfig>,
): Promise<MessageRecord[]> {
  return readMeta(getPaths(config).meta);
}
