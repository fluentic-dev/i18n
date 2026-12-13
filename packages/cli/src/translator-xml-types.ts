/** A single protected element. IDs are local to one source message. */
export type XmlConverterNode =
  & { id: string; }
  & (
    | { type: 'tag'; name: string; }
    | { type: 'argument'; name: string; }
    | { type: 'number' | 'date' | 'time'; name: string; style?: string; }
    | { type: 'pound'; key: string; offset: number; sample?: number; }
    | { type: 'select'; name: string; }
    | { type: 'plural' | 'selectordinal'; name: string; offset: number; }
    | { type: 'option'; key: string; }
  );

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
  /** Render the encoded children or supply example text for a leaf. */
  render: (options?: XmlElementOptions & { example?: string; }) => string;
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
  map?: (args: { node: Readonly<XmlConverterNode>; }) => XmlElementOptions | undefined;
};
export type ContextualXmlConverterOptions = XmlConverterOptions & {
  /** Temporary text shown to the provider in a leaf placeholder. Return undefined for the default or '' to omit it. */
  example?: (args: { node: Readonly<XmlConverterNode>; defaultValue: string; }) => string | undefined;
  expandPluralPhrases?: boolean;
};
