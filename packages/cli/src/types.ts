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
export type TranslationResult = {
  id: string;
  translation: string;
  error?: unknown;
};
export type TranslationRequest = TranslationRequestBase & {
  env: (name: string) => string;
};
export type TranslationRequestBase = {
  sourceLanguageId: string;
  targetLanguageId: string;
  items: TranslationItem[];
};
export type TranslationItem = MessageRecord & {
  /** The complete source message when this item is a literal chunk from an ICU message. */
  originalSource?: string;
  originalId?: string;
  chunkIndex?: number;
  chunkCount?: number;
};
export type TranslateFn = (request: TranslationRequest) => Promise<TranslationResult[]> | TranslationResult[];
export type TranslatorSupportFn = (request: TranslationRequest) => boolean | Promise<boolean>;
/** A single protected element. IDs are local to one source message. */
export type XmlConverterNode =
  & {
    id: string;
  }
  & ({
    type: 'tag';
    name: string;
  } | {
    type: 'argument';
    name: string;
  } | {
    type: 'number' | 'date' | 'time';
    name: string;
    style?: string;
  } | {
    type: 'pound';
    key: string;
    offset: number;
  } | {
    type: 'select';
    name: string;
  } | {
    type: 'plural' | 'selectordinal';
    name: string;
    offset: number;
  } | {
    type: 'option';
    key: string;
  });
export type XmlElementOptions = {
  /** Element name, optionally containing <id>. */
  tag?: string;
  /** One attribute template, e.g. 'ref=<id>'. Static names default to 'id=<id>'. */
  attr?: string;
};
export type XmlConverterContext = {
  /** Original source during encoding, translated XML during decoding. */
  text: string;
  node: Readonly<XmlConverterNode>;
  /** Already encoded child XML, undefined on leaf placeholders. */
  children?: string;
  /** Wrap the encoded children or supply example text for a leaf. */
  wrap: (
    options?: XmlElementOptions & {
      example?: string;
    },
  ) => string;
};
export type XmlTransform = (args: XmlConverterContext) => string;
export type XmlCodec = {
  /** Receive the original source fragment and return one XML element. */
  encode: XmlTransform;
  /** Optionally normalize the returned element before automatic restoration. */
  decode?: XmlTransform;
  /** Include a shared phrase in each leading plural branch. */
  expandPluralPhrases?: boolean;
};
export type TranslatorXmlConverter = XmlTransform | XmlCodec;
export type XmlConverterOptions = XmlElementOptions & {
  /** Override templates by node type, e.g. { option: { tag: 'option' } }. */
  mappings?: Partial<Record<XmlConverterNode['type'], XmlElementOptions>>;
  /** Optional per-node overrides, applied after mappings. */
  map?: (args: {
    node: Readonly<XmlConverterNode>;
  }) => XmlElementOptions | undefined;
};
export type ContextualXmlConverterOptions = XmlConverterOptions & {
  /** Temporary text shown to the provider in a leaf placeholder. Return undefined for the default or '' to omit it. */
  example?: (args: {
    node: Readonly<XmlConverterNode>;
    fallback: string;
  }) => string | undefined;
  expandPluralPhrases?: boolean;
};
export type TranslatorXmlOptions = {
  /** An options object enables XML by default. */
  enabled?: boolean;
  tag?: TranslatorXmlConverter;
  icu?: TranslatorXmlConverter;
};
export type TranslatorOptions = {
  translate: TranslateFn;
  support?: TranslatorSupportFn;
  batch?: number | false;
  /** Accept XML with protected ICU placeholders and rich-text tags instead of literal chunks. */
  xml?: boolean | TranslatorXmlOptions;
  concurrency?: number;
};
export type DefinedTranslator = Readonly<{
  translate: TranslateFn;
  support?: TranslatorSupportFn;
  batch: number | false;
  xml: boolean | TranslatorXmlOptions;
  concurrency?: number;
}>;
export type Translator = TranslateFn | DefinedTranslator;
export type ConverterInput = {
  sourceLanguageId?: string;
  languageId: string;
  items: TranslationRecord[];
  filePath?: string;
};
export type ConverterOutput = {
  files: Array<{
    path: string;
    content: string | Uint8Array;
  }>;
};
export type ConverterImportInput = {
  sourceLanguageId?: string;
  languageId: string;
  files: Array<{
    path: string;
    content: string | Uint8Array;
  }>;
};
export type Converter = {
  name: string;
  import?: (input: ConverterImportInput) => Promise<TranslationRecord[]> | TranslationRecord[];
  export?: (input: ConverterInput) => Promise<ConverterOutput> | ConverterOutput;
};
export type ExchangeOptions = {
  directory?: string;
};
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
  context: {
    env: (name: string) => string;
  },
) => T;
