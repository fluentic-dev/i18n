import type { MessageMatchRule, ParameterChecks } from '@fluentic/i18n-compiler';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { validateConverter, validateExportContext, validateSelection } from './converter';
import { displayPath } from './display-path';
import { contextualError } from './errors';
import type {
  Converter,
  ConverterOptions,
  ImportOptions,
  JsonValue,
  TranslationOptions,
  TranslationRequest,
  Translator,
} from './types';
import { validateTranslationOptions, validateTranslators } from './validate-translators';

export type { MessageMatchRule, ParameterCheck, ParameterChecks, ParameterSkipRule } from '@fluentic/i18n-compiler';

export type CatalogFormat = 'jsonl' | 'json' | 'cjs' | 'mjs';
export type CompiledOptions = { hashLength?: number; };

export type ForbiddenMessageCheck = (
  icuMessage: string,
) => string | string[] | undefined | Promise<string | string[] | undefined>;
export type ForbiddenMessageRule =
  | string
  | ForbiddenMessageCheck
  | (
    & {
      id?: string;
      severity?: 'warning' | 'error';
    }
    & (
      | (MessageMatchRule & {
        message?: string;
        check?: never;
      })
      | { check: ForbiddenMessageCheck; match?: never; terms?: never; caseSensitive?: never; message?: never; }
    )
  );

export type I18nConfig = {
  /** Emit [hash, compact AST] merged rows and enable build transforms. */
  compiled?: true | CompiledOptions;
  /** Formats written for each merged runtime catalog. Defaults to jsonl. */
  catalogFormat?: CatalogFormat | CatalogFormat[];
  /** Environment file relative to this config file. Defaults to i18n.env and i18n.env.local. */
  env?: string | false;
  root?: string;
  output?: string;
  languages: { source: string; targets: string[]; };
  /** Project overrides for automatic translation. Each supplied field replaces the provider setting. */
  translation?: TranslationOptions;
  /** Ordered translation providers. The first provider supporting a language pair is used. */
  translator?: Translator | Translator[];
  /** Resolve providers once per automatic translation run. Takes precedence over translator. */
  getTranslator?: (context: Pick<TranslationRequest, 'env'>) => I18nConfig['translator'];
  /** Default selection, plural templates and source context for exports. Individual converters can override this. */
  export?: ConverterOptions;
  /** Destination for all imports. Defaults to auto. */
  import?: Pick<ImportOptions, 'to'>;
  /** Named exchange converters. A matching name replaces the built-in converter entirely. */
  converter?: Converter | Converter[];
  hashes?: boolean;
  dirs?: { cache?: string; exports?: string; translations?: string; };
  files?: { includes?: string[]; excludes?: string[]; };
  /** Optional project-specific source wording checks. */
  /** Enables source checks during extract and update. Pass --no-lint to skip them for one run. */
  lint?: {
    /** A string is a case-sensitive exact match against the entire ICU source. */
    forbiddenMessages?: ForbiddenMessageRule | ForbiddenMessageRule[];
    /** Enable parameter/schema and translation structure checks globally or individually. Defaults to true, including omitted methods. */
    parameterChecks?: ParameterChecks;
  };
  /** Optional JSON for project tools. The CLI ignores this field and stores message metadata separately. */
  meta?: JsonValue;
};

const configSymbol = Symbol.for('@fluentic/i18n-cli/config');
const configEnv = new WeakMap<object, (name: string) => string>();

export function defineConfig<const Config extends I18nConfig>(
  config: Config & { translate?: never; plural?: never; convert?: never; },
): Config {
  return Object.freeze({ ...config, [configSymbol]: true }) as Config;
}

export function isConfig(value: unknown): value is I18nConfig {
  return value !== null && typeof value === 'object' && configSymbol in value;
}

export function registerConfigEnv(config: I18nConfig, env: (name: string) => string): void {
  configEnv.set(config, env);
}

export function getConfigEnv(config: I18nConfig): (name: string) => string {
  return configEnv.get(config) ?? ((name) => {
    const value = process.env[name];
    if (value === undefined) {
      throw new Error(`Environment variable "${name}" is not set. Add it to your environment or i18n.env.local.`);
    }
    return value;
  });
}

export async function loadConfigEnv(configPath: string, config: I18nConfig): Promise<(name: string) => string> {
  if (config.env === false) return getConfigEnv(config);
  const envPaths = config.env
    ? [path.resolve(path.dirname(configPath), config.env)]
    : ['i18n.env', 'i18n.env.local'].map((name) => path.resolve(path.dirname(configPath), name));
  const fileValues: Record<string, string> = {};
  let loaded = false;
  for (const envPath of envPaths) {
    try {
      Object.assign(fileValues, parseEnv(await readFile(envPath, 'utf8')));
      loaded = true;
    } catch (error) {
      if (config.env || (error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw contextualError(`Unable to read env file ${displayPath(envPath)}`, error);
      }
    }
  }
  if (config.env && !loaded) return getConfigEnv(config);
  return (name) => {
    const processValue = process.env[name];
    if (processValue !== undefined) return processValue;
    const fileValue = fileValues[name];
    if (fileValue !== undefined) return fileValue;
    throw new Error(`Environment variable "${name}" is not set. Add it to your environment or i18n.env.local.`);
  };
}

function parseEnv(contents: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    values[match[1]] = value;
  }
  return values;
}

export function prepareConfig(config: I18nConfig) {
  validateConfig(config);
  return {
    ...config,
    root: config.root ?? '.',
    output: config.output ?? 'i18n/data',
    dirs: {
      cache: config.dirs?.cache ?? 'cache.local',
      exports: config.dirs?.exports ?? 'exports',
      translations: config.dirs?.translations ?? 'translations',
    },
  };
}

/** Validate runtime config loaded from JavaScript or external tools. */
export function validateConfig(config: I18nConfig): void {
  const fail = (field: string, expected: string): never => {
    throw new Error(`Invalid i18n config: ${field} ${expected}. Check your config file.`);
  };
  const object = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
  if (!object(config)) fail('configuration', 'must be an object');
  if (!object(config.languages)) fail('languages', 'must contain source and targets');
  const locale = (value: unknown) => text(value) && /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/.test(value);
  if (!locale(config.languages.source)) fail('languages.source', 'must be a language ID such as "en"');
  if (!Array.isArray(config.languages.targets)) {
    fail('languages.targets', 'must be an array of language IDs, such as ["fr", "de"]');
  }
  for (const id of config.languages.targets) {
    if (!locale(id)) {
      throw new Error(
        `Unsafe target locale in languages.targets: ${JSON.stringify(id)}. Use language IDs such as "fr" or "pt-BR".`,
      );
    }
  }
  if (new Set(config.languages.targets.map((id) => id.toLowerCase())).size !== config.languages.targets.length) {
    fail('languages.targets', 'must not contain duplicate language IDs');
  }
  for (const field of ['root', 'output'] as const) {
    if (config[field] !== undefined && !text(config[field])) fail(field, 'must be a non-empty path');
  }
  if (config.env !== undefined && config.env !== false && !text(config.env)) fail('env', 'must be a path or false');
  if (config.lint !== undefined) {
    if (!object(config.lint)) fail('lint', 'must be an object');
    if ('forbiddenTerms' in config.lint) {
      fail('lint.forbiddenTerms', 'was replaced by lint.forbiddenMessages; use { match: "contains", terms: [...] }');
    }
    const validateMatch = (rule: Record<string, unknown>, field: string) => {
      if (rule.match !== undefined && rule.match !== 'exact' && rule.match !== 'contains') {
        fail(`${field}.match`, 'must be exact or contains');
      }
      const terms = Array.isArray(rule.terms) ? rule.terms : [rule.terms];
      if (!terms.length || !terms.every(text)) {
        fail(`${field}.terms`, 'must be a non-empty string or array of non-empty strings');
      }
      if (rule.caseSensitive !== undefined && typeof rule.caseSensitive !== 'boolean') {
        fail(`${field}.caseSensitive`, 'must be a boolean');
      }
    };
    const parameterChecks = config.lint.parameterChecks;
    if (parameterChecks !== undefined && typeof parameterChecks !== 'boolean') {
      if (!object(parameterChecks)) {
        fail('lint.parameterChecks', 'must be a boolean or an object with msg, jsx, text, and translation checks');
      }
      for (const [method, check] of Object.entries(parameterChecks)) {
        const field = `lint.parameterChecks.${method}`;
        if (!['msg', 'jsx', 'text', 'translation'].includes(method)) {
          fail(field, 'is not a supported check; use msg, jsx, text, or translation');
        }
        if (check === undefined || typeof check === 'boolean') continue;
        if (!object(check)) fail(field, 'must be a boolean or an object with enabled and skip options');
        for (const key of Object.keys(check)) {
          if (!['enabled', 'skip'].includes(key)) fail(`${field}.${key}`, 'is not supported; use enabled or skip');
        }
        if (check.enabled !== undefined && typeof check.enabled !== 'boolean') {
          fail(`${field}.enabled`, 'must be a boolean');
        }
        const skipRules = check.skip === undefined ? [] : Array.isArray(check.skip) ? check.skip : [check.skip];
        for (const [index, rule] of skipRules.entries()) {
          const ruleField = `${field}.skip[${index}]`;
          if (typeof rule === 'function') continue;
          if (!object(rule)) fail(ruleField, 'must be a matching rule or check callback');
          const keys = 'check' in rule ? ['check'] : ['match', 'terms', 'caseSensitive'];
          for (const key of Object.keys(rule)) {
            if (!keys.includes(key)) fail(`${ruleField}.${key}`, `is not supported; use ${keys.join(', ')}`);
          }
          if ('check' in rule) {
            if (typeof rule.check !== 'function') fail(`${ruleField}.check`, 'must be a callback');
          } else validateMatch(rule, ruleField);
        }
      }
    }

    const configured = config.lint.forbiddenMessages;
    const rules = configured === undefined ? [] : Array.isArray(configured) ? configured : [configured];
    for (const [index, rule] of rules.entries()) {
      const field = `lint.forbiddenMessages[${index}]`;
      if (typeof rule === 'function' || text(rule)) continue;
      if (!object(rule)) fail(field, 'must be a non-empty string, matching rule, or check callback');
      if (rule.id !== undefined && !text(rule.id)) fail(`${field}.id`, 'must be a non-empty string');
      if (rule.severity !== undefined && !['warning', 'error'].includes(rule.severity)) {
        fail(`${field}.severity`, 'must be warning or error');
      }
      if ('check' in rule) {
        if (typeof rule.check !== 'function') fail(`${field}.check`, 'must be a callback');
        if (['match', 'terms', 'caseSensitive', 'message'].some((key) => key in rule)) {
          fail(field, 'must not combine a callback with matching options');
        }
      } else {
        validateMatch(rule, field);
        if (rule.message !== undefined && !text(rule.message)) fail(`${field}.message`, 'must be a non-empty string');
      }
    }
  }

  if (config.files !== undefined) {
    if (!object(config.files)) fail('files', 'must be an object');
    for (const key of ['includes', 'excludes'] as const) {
      const values = config.files[key];
      if (values !== undefined && (!Array.isArray(values) || !values.every(text))) {
        fail(`files.${key}`, 'must be an array of glob patterns');
      }
    }
  }
  if (config.dirs !== undefined) {
    if (!object(config.dirs)) fail('dirs', 'must be an object');
    for (const [key, value] of Object.entries(config.dirs)) {
      if (!text(value)) fail(`dirs.${key}`, 'must be a non-empty path');
    }
  }
  if (config.catalogFormat !== undefined) {
    const formats = Array.isArray(config.catalogFormat) ? config.catalogFormat : [config.catalogFormat];
    if (!formats.length || formats.some((format) => !['jsonl', 'json', 'cjs', 'mjs'].includes(format))) {
      fail('catalogFormat', 'must contain jsonl, json, cjs, or mjs');
    }
  }
  if ('translate' in config) fail('translate', 'is not supported; use translator');
  if ('plural' in config) fail('plural', 'is not supported; use translation.plural');
  if (config.export !== undefined) {
    if (!object(config.export)) fail('export', 'must be an object');
    for (const key of Object.keys(config.export)) {
      if (!['plural', 'sourceContext', 'from', 'include'].includes(key)) fail('export.' + key, 'is not supported');
    }
    validateTranslationOptions({ plural: config.export.plural }, 'export');
    validateExportContext(config.export.sourceContext, 'export');
    validateSelection(config.export, 'export');
  }
  if (config.import !== undefined) {
    if (!object(config.import)) fail('import', 'must be an object');
    for (const key of Object.keys(config.import)) {
      if (key !== 'to') fail('import.' + key, 'is not supported');
    }
    const { to } = config.import;
    if (to !== undefined && to !== 'auto' && to !== 'manual') fail('import.to', 'must be "auto" or "manual"');
  }
  if (config.translation !== undefined) {
    if (!object(config.translation)) fail('translation', 'must be an object');
    for (const key of Object.keys(config.translation)) {
      if (!['batch', 'concurrency', 'plural'].includes(key)) fail('translation.' + key, 'is not supported');
    }
    validateTranslationOptions(config.translation, 'translation');
  }
  if (config.getTranslator !== undefined && typeof config.getTranslator !== 'function') {
    fail('getTranslator', 'must be a function');
  }
  validateTranslators(config.translator, 'translator');
  if ('convert' in config) fail('convert', 'was removed. Use converter');
  if (config.converter !== undefined) {
    const names = new Set<string>();
    const converters = Array.isArray(config.converter) ? config.converter : [config.converter];
    for (const [index, converter] of converters.entries()) {
      validateConverter(converter, 'converter[' + index + ']');
      if (names.has(converter.name)) fail('converter[' + index + '].name', 'duplicates "' + converter.name + '"');
      names.add(converter.name);
    }
  }
}
