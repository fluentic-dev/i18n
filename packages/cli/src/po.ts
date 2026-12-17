import { contextField } from './source-context';
import type { ConverterInput } from './types';

// Keep ICU plurals inside a single gettext entry. Let the exchange layer
// validate source identities and duplicate records just like JSON and CSV.
export function writePo({ items, languageId, sourceContextFormat }: ConverterInput) {
  const entries = [
    'msgid ""\nmsgstr ""\n"Content-Type: text/plain; charset=UTF-8\\n"\n' +
    JSON.stringify('Language: ' + languageId + '\n'),
  ];
  for (const item of items) {
    if (!item.source) throw new Error('PO reserves an empty msgid for the header');
    const comments = [...item.notes];
    if (item.template) comments.push('Template: ' + item.template);
    if (item.sourceContext) comments.push(contextField(item.sourceContext, sourceContextFormat));
    entries.push([
      ...comments.flatMap((note) => note.split(/\r\n?|\n/).map((line) => '#. ' + line)),
      ...(item.context === null ? [] : ['msgctxt ' + JSON.stringify(item.context)]),
      'msgid ' + JSON.stringify(item.source),
      'msgstr ' + JSON.stringify(item.translation),
    ].join('\n'));
  }
  return entries.join('\n\n') + '\n';
}

type Entry = Partial<Record<'msgctxt' | 'msgid' | 'msgstr', string>>;

export function readPo(text: string, languageId: string) {
  const rows: { source: string; translation: string; context: string | null; }[] = [];
  let entry: Entry = {};
  let field: keyof Entry | undefined;
  let header = false;
  function finish() {
    if (!field) return;
    const { msgctxt, msgid, msgstr } = entry;
    if (msgid === undefined || msgstr === undefined) throw new Error('Incomplete PO entry');
    if (msgid === '') {
      if (header || rows.length || msgctxt !== undefined) throw new Error('Unexpected PO header');
      header = true;
      const language = /^Language:[ \t]*(.+)$/im.exec(msgstr)?.[1].trim();
      if (language && language.replaceAll('_', '-').toLowerCase() !== languageId.replaceAll('_', '-').toLowerCase()) {
        throw new Error('PO language does not match configuration');
      }
    } else rows.push({ source: msgid, translation: msgstr, context: msgctxt ?? null });
    field = undefined;
    entry = {};
  }
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line) {
      finish();
      continue;
    }
    if (line.startsWith('#')) {
      if (/^#,.*\bfuzzy\b/.test(line)) throw new Error('Review fuzzy PO translations before importing');
      continue;
    }
    const match = /^(?:(msgctxt|msgid|msgstr)\s+)?(".*")$/.exec(line);
    if (!match) throw new Error('Expected a PO string. Keep ICU plurals inside msgid and msgstr.');
    const key = match[1] as keyof Entry | undefined;
    if (key) {
      if (field === 'msgstr' && key !== 'msgstr') finish();
      if (entry[key] !== undefined || (key === 'msgstr' && field !== 'msgid') || (key === 'msgctxt' && field)) {
        throw new Error('Invalid or duplicate PO field');
      }
      field = key;
      entry[key] = '';
    }
    if (!field) throw new Error('Unexpected PO continuation');
    entry[field] += JSON.parse(match[2]);
  }
  finish();
  return rows;
}
