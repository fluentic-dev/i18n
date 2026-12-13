import type { Converter } from './types';
import { validateTranslationOptions } from './validate-translators';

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
