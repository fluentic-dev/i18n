import type { I18nConfig } from './config';
import type { Converter, ExportOptions, ImportOptions } from './types';
import { validateTranslationOptions } from './validate-translators';

export function exportPlural(config: I18nConfig, converter: Converter | undefined, options: ExportOptions) {
  return options.plural ?? converter?.plural ?? config.export?.plural ?? config.translation?.plural ?? true;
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
