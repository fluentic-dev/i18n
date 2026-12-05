import { collectMessages, type ExtractionWarning } from '@fluentic/i18n-compiler';
import { recordId } from './store';
import type { MessageRecord } from './types';
export type ExtractOptions = { imports?: string[]; onWarning?: (warning: ExtractionWarning) => void; };
export function extractMessages(code: string, fileName: string, options: ExtractOptions = {}): MessageRecord[] {
  return collectMessages(code, fileName, options.imports, options.onWarning).map((item) => ({
    ...item,
    id: recordId(item.context, item.source),
  })) as MessageRecord[];
}
