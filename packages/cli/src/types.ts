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
export type TranslationRequest = TranslationRequestBase & { env: (name: string) => string; };
export type TranslationRequestBase = { sourceLanguageId: string; targetLanguageId: string; items: TranslationItem[]; };
export type TranslationItem = MessageRecord & {
  /** The complete source message when this item is a text chunk from a tagged message. */
  originalSource?: string;
  originalId?: string;
  chunkIndex?: number;
  chunkCount?: number;
};
export type TranslateFn = (request: TranslationRequest) => Promise<TranslationResult[]> | TranslationResult[];
export type TranslatorSupportFn = (request: TranslationRequest) => boolean | Promise<boolean>;
export type TranslatorOptions = {
  translate: TranslateFn;
  support?: TranslatorSupportFn;
  batch?: number | false;
  tag?: boolean;
  concurrency?: number;
};
export type DefinedTranslator = Readonly<{
  translate: TranslateFn;
  support?: TranslatorSupportFn;
  batch: number | false;
  tag: boolean;
  concurrency?: number;
}>;
export type Translator = TranslateFn | DefinedTranslator;
export type ConverterInput = {
  sourceLanguageId?: string;
  languageId: string;
  items: TranslationRecord[];
  filePath?: string;
};
export type ConverterOutput = { files: Array<{ path: string; content: string | Uint8Array; }>; };
export type ConverterImportInput = {
  sourceLanguageId?: string;
  languageId: string;
  files: Array<{ path: string; content: string | Uint8Array; }>;
};
export type Converter = {
  name: string;
  import?: (input: ConverterImportInput) => Promise<TranslationRecord[]> | TranslationRecord[];
  export?: (input: ConverterInput) => Promise<ConverterOutput> | ConverterOutput;
};

export type ExchangeOptions = { directory?: string; };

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
};
export type ProviderTranslatorOptionsFactory<T extends ProviderTranslatorOptions = ProviderTranslatorOptions> = (
  context: { env: (name: string) => string; },
) => T;
