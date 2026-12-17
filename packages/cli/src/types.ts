import type { TranslatorXmlConverter } from './translator-xml-types';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue; };
export type MessageRecord = { id: string; source: string; context: string | null; notes: string[]; meta?: JsonValue; };
export type TranslationRecord = MessageRecord & { translation: string; origin: 'auto' | 'manual' | 'imported'; };
export type MessageMetadata = { notes: string[]; meta?: JsonValue; };
export type MetaTuple =
  | [source: string, metadata: MessageMetadata]
  | [context: string, source: string, metadata: MessageMetadata];
export type TranslationTuple =
  | [source: string, translation: string]
  | [context: string, source: string, translation: string];
export type TranslationResult = { id: string; translation: string; error?: unknown; };
export type TranslationRequest = TranslationRequestBase & {
  env: (name: string) => string;
  /** Provider context shared by all items in this batch, distinct from catalog keys. */
  context?: string;
};
export type TranslationRequestBase = { sourceLanguageId: string; targetLanguageId: string; items: TranslationItem[]; };
export type TranslationItem = MessageRecord & {
  /** The complete source message when this item is a literal chunk from an ICU message. */
  originalSource?: string;
  originalId?: string;
  chunkIndex?: number;
  chunkCount?: number;
};
export type TranslateFn = (request: TranslationRequest) => Promise<TranslationResult[]> | TranslationResult[];
export type TranslatorSupportFn = (request: TranslationRequest) => boolean | Promise<boolean>;
export type TranslatorXmlOptions = {
  /** An options object enables XML by default. */
  enabled?: boolean;
  /** Fix displaced braces and inner whitespace around verified XML placeholder identifiers. Defaults to false. */
  fixPlaceholders?: boolean;
  tag?: TranslatorXmlConverter;
  icu?: TranslatorXmlConverter;
};

export type PluralOptions = {
  enabled?: boolean;
  /** Copy the other branch for missing target categories. Defaults to true. */
  expand?: boolean;
};

export type TranslationOptions = {
  batch?: number | false;
  concurrency?: number;
  plural?: boolean | PluralOptions;
};

export type TranslatorOptions = TranslationOptions & {
  translate: TranslateFn;
  support?: TranslatorSupportFn;
  /** Group messages by provider context before batching. Receives the original ICU message. */
  context?: string | ((item: Readonly<MessageRecord>) => string | undefined);
  /** Accept XML with protected ICU placeholders and rich-text tags instead of literal chunks. */
  xml?: boolean | TranslatorXmlOptions;
};
export type DefinedTranslator = Readonly<
  TranslatorOptions & {
    batch: number | false;
    xml: boolean | TranslatorXmlOptions;
  }
>;
export type Translator = TranslateFn | DefinedTranslator;
export type ConverterOptions = Pick<TranslationOptions, 'plural'>;
export type ExportRecord = TranslationRecord & { template?: string; };
export type ConverterInput = {
  sourceLanguageId?: string;
  languageId: string;
  items: ExportRecord[];
  filePath?: string;
};
export type ConverterOutput = { files: Array<{ path: string; content: string | Uint8Array; }>; };
export type ConverterImportInput = {
  sourceLanguageId?: string;
  languageId: string;
  files: Array<{ path: string; content: string | Uint8Array; }>;
};
export type Converter = ConverterOptions & {
  name: string;
  import?: (input: ConverterImportInput) => Promise<TranslationRecord[]> | TranslationRecord[];
  export?: (input: ConverterInput) => Promise<ConverterOutput> | ConverterOutput;
};

export type ExchangeOptions = { directory?: string; };
export type ImportOptions = ExchangeOptions & { to?: 'auto' | 'manual'; };
export type ExportOptions = ExchangeOptions & ConverterOptions;

export type ProviderTranslatorOptions = {
  apiKeyEnv?: string;
  endpoint?: string;
  apiKey?: string;
  /** Extra source and target language IDs accepted by this provider instance. */
  extraSupportedLanguages?: readonly string[];
};
export type DeepLTranslatorOptions = ProviderTranslatorOptions & {
  /** Accept beta languages included in this CLI version's DeepL snapshot. */
  enableBetaLanguages?: boolean;
  /** Fix displaced braces and inner whitespace around verified XML placeholder identifiers. Defaults to true. */
  fixPlaceholders?: boolean;
};
export type ProviderTranslatorOptionsFactory<T extends ProviderTranslatorOptions = ProviderTranslatorOptions> = (
  context: { env: (name: string) => string; },
) => T;
