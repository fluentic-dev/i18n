import type { I18nConfig } from './config';
import type {
  Converter,
  ExportOptions,
  ExportSelection,
  ImportOptions,
  MessageRecord,
  TranslationRecord,
} from './types';
import { validateSourceContext, validateTranslationOptions } from './validate-translators';

export function validateSelection(value: Partial<ExportSelection>, field: string) {
  if (value.from !== undefined && !['merged', 'manual', 'auto'].includes(value.from)) {
    throw new Error(field + '.from must be merged, manual or auto');
  }
  if (value.include !== undefined && !['all', 'missing', 'translated'].includes(value.include)) {
    throw new Error(field + '.include must be all, missing or translated');
  }
}

export function exportSelection(
  config: I18nConfig,
  converter: Converter | undefined,
  options: ExportOptions,
  fallback: ExportSelection['include'] = 'all',
): ExportSelection {
  validateSelection(options, 'export');
  return {
    from: options.from ?? converter?.from ?? config.export?.from ?? 'merged',
    include: options.include ?? converter?.include ?? config.export?.include ?? fallback,
  };
}

// Start with the source catalog so absent layer rows are still selectable as missing.
export function selectRecords(
  messages: MessageRecord[],
  autoRecords: TranslationRecord[],
  manualRecords: TranslationRecord[],
  { from, include }: ExportSelection = { from: 'merged', include: 'all' },
): TranslationRecord[] {
  const auto = new Map(autoRecords.map((item) => [item.id, item.translation]));
  const manual = new Map(manualRecords.map((item) => [item.id, item.translation]));
  const result: TranslationRecord[] = [];
  for (const item of messages) {
    const origin = from === 'manual' || (from === 'merged' && manual.get(item.id)) ? 'manual' : 'auto';
    const translation = (origin === 'manual' ? manual : auto).get(item.id) ?? '';
    if (include === 'missing' && translation || include === 'translated' && !translation) continue;
    result.push({ ...item, translation, origin });
  }
  return result;
}

export function exportPlural(config: I18nConfig, converter: Converter | undefined, options: ExportOptions) {
  return options.plural ?? converter?.plural ?? config.export?.plural ?? config.translation?.plural ?? true;
}

export function validateExportContext(value: ExportOptions['sourceContext'], field: string) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const { format, ...options } = value;
    if (format !== undefined && format !== 'structured' && format !== 'text') {
      throw new Error(field + '.sourceContext.format must be text or structured');
    }
    validateSourceContext(options, field);
  } else validateSourceContext(value, field);
}

export function exportContext(config: I18nConfig, converter: Converter | undefined, options: ExportOptions) {
  const value = options.sourceContext ?? converter?.sourceContext ?? config.export?.sourceContext;
  validateExportContext(value, 'export');
  return value === true ? {} : value || undefined;
}

export function importDestination(config: I18nConfig, options: ImportOptions) {
  const to = options.to ?? config.import?.to ?? 'auto';
  if (to !== 'auto' && to !== 'manual') throw new Error('Import destination must be "auto" or "manual".');
  return to;
}

export function validateConverter(value: Converter, field: string) {
  if (
    !value || typeof value !== 'object' || Array.isArray(value) || typeof value.name !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value.name)
  ) {
    throw new Error(field + '.name must be a converter name such as "json"');
  }
  validateTranslationOptions({ plural: value.plural }, field);
  validateExportContext(value.sourceContext, field);
  validateSelection(value, field);
  for (const method of ['import', 'export'] as const) {
    if (value[method] !== undefined && typeof value[method] !== 'function') {
      throw new Error(field + '.' + method + ' must be a function');
    }
  }
}

export function defineConverter<const T extends Converter>(options: T): Readonly<T> {
  validateConverter(options, 'converter');
  return Object.freeze({ ...options });
}

export function configuredConverter(value: Converter | Converter[] | undefined, name: string) {
  return Array.isArray(value) ? value.find((item) => item.name === name) : value?.name === name ? value : undefined;
}
