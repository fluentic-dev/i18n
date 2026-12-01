import type { CompactMessage } from '../shared/compact';
import type { I18nJsxConfig } from '../types';

export {
  isMessageDescriptor,
  isMessageDescriptorSchema,
  isMessageJsxSchema,
  isMessageSchemaValue,
} from '../shared/message';
export type { I18nJsxConfig } from '../types';

export type I18nJsxOutput = I18nJsxConfig extends { JSX: infer Output; } ? NonNullable<Output> : unknown;
export type I18nTagElement = I18nJsxConfig extends { Element: infer Element; } ? Element : never;
export type I18nTagValue = I18nJsxConfig extends { Value: infer Value; } ? Value : unknown;
export type PrimitiveType = string | number | boolean | null | undefined;

export type LanguageId = string;
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue; };
export type MessageMeta = JsonValue;
export type MessageContext = string;

declare const FACTORY: unique symbol;
declare const JSX: unique symbol;
declare const MSG: unique symbol;
declare const PARAMS: unique symbol;

export type MessageDescriptorSchema = { readonly [FACTORY]: true; };
export type MessageJsxSchema = { readonly [JSX]: true; };
export type MessageSchemaValue =
  | StringConstructor
  | NumberConstructor
  | BooleanConstructor
  | DateConstructor
  | MessageDescriptorSchema
  | MessageJsxSchema;
export type MessageSchema = Partial<Record<string, MessageSchemaValue>>;

export type InferMessageSchema<Schema extends MessageSchema, Jsx extends boolean = false> = {
  [Key in keyof Schema]: Schema[Key] extends StringConstructor ? string
    : Schema[Key] extends NumberConstructor ? number
    : Schema[Key] extends BooleanConstructor ? boolean
    : Schema[Key] extends DateConstructor ? Date
    : Schema[Key] extends MessageDescriptorSchema ? NestedMessageDescriptor
    : Schema[Key] extends MessageJsxSchema ? string | number | (Jsx extends true ? I18nTagElement : never)
    : never;
};

export type MessageDescriptor<
  Text extends string = string,
  Schema extends MessageSchema | undefined = MessageSchema,
  Bound extends boolean = false,
> = {
  readonly [MSG]: Text;
  readonly [PARAMS]?: readonly [schema: Schema, bound: Bound];
};

export type AnyMessageDescriptor = MessageDescriptor<string, MessageSchema | undefined, boolean>;

// Nested messages receive no additional params: required values must already be bound.
type NestedMessageDescriptor =
  | MessageDescriptor<string, undefined>
  | MessageDescriptor<string, Record<string, never>>
  | MessageDescriptor<string, MessageSchema | undefined, true>;

export type MessageValueContext = { languageId: LanguageId; };
export type MessageValueFactory<T = unknown> = (context: MessageValueContext) => T;

export type MessageTagHandler<T = unknown, R = unknown> = ((chunks: Array<string | T>) => R) & {
  readonly __fluenticTagHandler: true;
};

export type MessageRuntimeValue =
  | PrimitiveType
  | Date
  | AnyMessageDescriptor
  | ((context: MessageValueContext) => MessageRuntimeValue)
  | Pick<MessageTagHandler, '__fluenticTagHandler'>;

export type MessageParam = MessageRuntimeValue;
export type MessageParams = Record<string, MessageParam>;
export type JsxMessageParam = MessageParam | I18nTagElement | ((context: MessageValueContext) => JsxMessageParam);
export type JsxMessageParams = Record<string, JsxMessageParam>;
export type MessageInput = string | AnyMessageDescriptor;

export type InferRuntimeParams<Schema extends MessageSchema, Jsx extends boolean = false> = {
  [Key in keyof InferMessageSchema<Schema, Jsx>]:
    | InferMessageSchema<Schema, Jsx>[Key]
    | MessageValueFactory<InferMessageSchema<Schema, Jsx>[Key]>;
};

type RenderParams<Jsx extends boolean> = Jsx extends true ? JsxMessageParams : MessageParams;

export type DescriptorRenderArgs<
  Schema extends MessageSchema | undefined,
  Bound extends boolean = false,
  Jsx extends boolean = false,
> = Bound extends true
  ? [params?: Schema extends MessageSchema ? Partial<InferRuntimeParams<Schema, Jsx>> : RenderParams<Jsx>]
  : Schema extends undefined ? [params?: RenderParams<Jsx>]
  : keyof Schema extends never ? []
  : Schema extends MessageSchema ? [params: InferRuntimeParams<Schema, Jsx>]
  : never;

export type TryRenderArgs<Value, Jsx extends boolean = false> = Value extends
  MessageDescriptor<string, infer Schema, infer Bound> ? DescriptorRenderArgs<Schema, Bound, Jsx>
  : [params?: RenderParams<Jsx>];

// Keep descriptor overloads before broad inputs so incomplete parameter objects get schema completions.
export type TextRenderer = {
  <Text extends string, Schema extends MessageSchema | undefined, Bound extends boolean = boolean>(
    message: MessageDescriptor<Text, Schema, Bound>,
    ...args: DescriptorRenderArgs<Schema, Bound>
  ): string;
  <Text extends string>(message: Text, params?: MessageParams): string;
};

export type JsxRenderer<Output = unknown> = {
  <Text extends string, Schema extends MessageSchema | undefined, Bound extends boolean = boolean>(
    message: MessageDescriptor<Text, Schema, Bound>,
    ...args: DescriptorRenderArgs<Schema, Bound, true>
  ): Output;
  (render: () => I18nTagElement): Output;
  <Text extends string>(message: Text, params?: JsxMessageParams): Output;
};

export type MessageFormatOptions = {
  msg: MessageInput;
  params?: JsxMessageParams;
  languageId?: LanguageId;
};

export type GetJsxHandler<Output = unknown> = (options: MessageFormatOptions) => Output;

export type CompiledTranslation = { compiled: CompactMessage; };

export type TranslationGetter = (args: {
  languageId: LanguageId;
  context: MessageContext | null;
  message: string;
  getCompiledId?: () => string;
}) => CompactMessage | CompiledTranslation | null;

export function isMessageTagHandler(value: unknown): value is MessageTagHandler {
  return typeof value === 'function' && '__fluenticTagHandler' in value && value.__fluenticTagHandler === true;
}
