import type { AnyMessageDescriptor, MessageDescriptor, MessageParams, MessageSchema } from './core/types';
import { bindMessage, getMessageData, isMessageDescriptor } from './shared/message';
import { compileMatcherPattern } from './shared/pattern';

type Pattern = string | RegExp;
export type MatcherPattern = Pattern | readonly Pattern[];
export type MatchedMessage = MessageDescriptor<string, MessageSchema | undefined, true>;
export type MatcherItem =
  | AnyMessageDescriptor
  | readonly [message: AnyMessageDescriptor, ...patterns: Pattern[]];
type Captures = Record<string, string>;
type Input = string | null | undefined;

function compile(pattern: Pattern) {
  if (typeof pattern === 'string') return compileMatcherPattern(pattern);
  // Own the RegExp state, including for global and sticky patterns.
  return { regex: new RegExp(pattern.source, pattern.flags), names: null };
}

function capture(rule: ReturnType<typeof compile>, input: string): Captures | null {
  if (!rule.regex) return input === rule.literal ? {} : null;
  rule.regex.lastIndex = 0;
  const match = rule.regex.exec(input);
  if (!match) return null;
  if (rule.names) return Object.fromEntries(rule.names.map((key, i) => [key, match[i + 1]]));
  return Object.fromEntries(Object.entries(match.groups ?? {}).filter(([, value]) => value !== undefined));
}

function extract(pattern: MatcherPattern, input: Input): Captures | null {
  if (input == null) return null;
  for (const part of Array.isArray(pattern) ? pattern : [pattern]) {
    const result = capture(compile(part), input);
    if (result) return result;
  }
  return null;
}

function sourceOf(message: AnyMessageDescriptor) {
  const { text, compiled } = getMessageData(message);
  const fallback = compiled?.[1] ?? text;
  const unsupported = () => {
    throw new TypeError('[i18n] Use an explicit [message, pattern] for complex ICU messages');
  };
  if (typeof fallback === 'string') {
    if (!compiled && (/\{[^{}]*,/.test(text) || /<[\w-]+>/.test(text))) unsupported();
    return fallback;
  }
  return fallback.map((part) => {
    if (typeof part === 'string') return part;
    if (part[0] === 0) return '{' + part[1] + '}';
    return unsupported();
  }).join('');
}

function bind(message: AnyMessageDescriptor, captures: Captures): MatchedMessage | null {
  const { schema, boundParams } = getMessageData(message);
  const params: MessageParams = { ...captures };
  for (const [name, type] of Object.entries(schema)) {
    if (!Object.hasOwn(captures, name)) {
      if (name === 'break' || boundParams?.[name] !== undefined) continue;
      return null;
    }
    const raw = captures[name];
    if (type === Number) {
      if (!raw.trim() || !Number.isFinite(Number(raw))) return null;
      params[name] = Number(raw);
    } else if (type === Boolean) {
      if (raw !== 'true' && raw !== 'false') return null;
      params[name] = raw === 'true';
    } else if (type === Date) {
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) return null;
      params[name] = date;
    } else if (type !== String) return null;
  }
  return bindMessage(message, params);
}

function items<const T extends readonly MatcherItem[]>(rules: T): T {
  return rules;
}

function create(rules: readonly MatcherItem[]) {
  const exact = new Map<string, AnyMessageDescriptor>();
  const patterns: [AnyMessageDescriptor, ReturnType<typeof compile>][] = [];
  for (const rule of rules) {
    const [message, ...sources] = isMessageDescriptor(rule) ? [rule] as const : rule;
    if (!isMessageDescriptor(message)) {
      throw new TypeError('[i18n] Expected [message, ...patterns]');
    }
    for (const part of sources.length ? sources : [sourceOf(message)]) {
      if (typeof part !== 'string' && !(part instanceof RegExp)) {
        throw new TypeError('[i18n] List matcher patterns individually after the message');
      }
      const pattern = compile(part);
      if (pattern.regex) patterns.push([message, pattern]);
      else if (!exact.has(pattern.literal)) exact.set(pattern.literal, message);
    }
  }
  return (input: Input): MatchedMessage | null => {
    if (input == null) return null;
    const direct = exact.get(input);
    if (direct) {
      const result = bind(direct, {});
      if (result) return result;
    }
    for (const [message, pattern] of patterns) {
      const captures = capture(pattern, input);
      if (captures) {
        const result = bind(message, captures);
        if (result) return result;
      }
    }
    return null;
  };
}

/** Declare reusable rules, resolve external strings, or extract captures without rendering. */
export const Matcher = { items, create, extract };
