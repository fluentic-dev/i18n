import type { File } from '@babel/types';
import type { SourceDiagnostic } from './lint';

type Ignore = {
  line: number;
  column: number;
  target: number | 'file';
  code: string;
  used: boolean;
};

/** Only parsed comments count. Message collection stays independent of suppression. */
export function applyLintComments(ast: File, diagnostics: SourceDiagnostic[]) {
  const first = ast.program.directives[0] ?? ast.program.body[0];
  const ignores: Ignore[] = [];
  const warnings: SourceDiagnostic[] = [];
  for (const comment of ast.comments ?? []) {
    if (!comment.loc) continue;
    const text = comment.value.trim().replace(/\n\s*\*\s?/g, ' ');
    const match = /^i18n-ignore-(next-line|line|file)(?=\s|$)/.exec(text);
    if (!match) continue;
    const { start, end } = comment.loc;
    const location = { line: start.line, column: start.column + 1 };
    const scope = match[1];
    const list = text.slice(match[0].length).split(/\s+--(?:\s|$)/, 1)[0].trim();
    const codes = list ? list.split(',').map((code) => code.trim()) : [''];
    const misplaced = scope === 'file' && (comment.start ?? 0) > (first?.start ?? Infinity);
    if (misplaced || (list && codes.some((code) => !/^[a-z][a-z0-9-]*$/.test(code)))) {
      warnings.push({
        ...location,
        severity: 'warning',
        code: 'invalid-ignore',
        message: misplaced
          ? 'Place i18n-ignore-file before the first statement.'
          : 'Use comma-separated diagnostic codes.',
      });
      continue;
    }
    const target = scope === 'file' ? 'file' : scope === 'next-line' ? end.line + 1 : start.line;
    for (const code of new Set(codes)) ignores.push({ ...location, target, code, used: false });
  }
  if (!ignores.length && !warnings.length) return diagnostics;
  const visible = diagnostics.filter((item) => {
    if (item.code === 'extraction' || item.code === 'parameter-check-error') return true;
    let suppressed = false;
    for (const ignore of ignores) {
      if (ignore.target !== 'file' && ignore.target !== item.line) continue;
      if (ignore.code && ignore.code !== item.code) continue;
      ignore.used = true;
      suppressed = true;
    }
    return !suppressed;
  });
  for (const { used, line, column, code } of ignores) {
    if (!used) {
      warnings.push({
        severity: 'warning',
        code: 'unused-ignore',
        message: code ? 'No matching diagnostic for "' + code + '".' : 'This ignore comment suppressed no diagnostics.',
        line,
        column,
      });
    }
  }
  return [...visible, ...warnings];
}
