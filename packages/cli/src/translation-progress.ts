import type { Reporter } from './events';

export function withTranslationProgress(report: Reporter): Reporter {
  const stream = process.stdout;
  const interactive = stream.isTTY && process.env.TERM !== 'dumb';
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let timer: NodeJS.Timeout | undefined;
  let status = '';
  let started = 0;
  let frame = 0;

  const render = () => {
    const elapsed = Math.floor((performance.now() - started) / 1000);
    const text = `    ${status} · ${elapsed}s elapsed`;
    if (interactive) {
      const line = `${frames[frame++ % frames.length]}${text}`;
      stream.write('\r\x1b[2K' + line.slice(0, Math.max(0, (stream.columns || 80) - 1)));
    } else stream.write(text + '\n');
  };

  return (event) => {
    if (event.type === 'translation:progress') {
      status =
        `${event.languageId} · ${event.completed}/${event.total} messages translated · ${event.saved} saved · ${event.active} req in flight`;
      if (!timer) {
        started = performance.now();
        if (interactive) render();
        timer = setInterval(render, interactive ? 100 : 10_000).unref();
      }
      return;
    }
    if (timer) {
      clearInterval(timer);
      timer = undefined;
      if (interactive) stream.write('\r\x1b[2K');
    }
    report(event);
  };
}
