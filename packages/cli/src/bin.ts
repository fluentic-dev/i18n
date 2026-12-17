#!/usr/bin/env node

import { Command, CommanderError, InvalidArgumentError, Option } from 'commander';
import { createJiti } from 'jiti';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { inspect } from 'node:util';
import { isConfig, loadConfigEnv, registerConfigEnv, validateConfig } from './config';
import { displayPath } from './display-path';
import { contextualError } from './errors';
import { createConsoleReporter, type Reporter } from './events';
import { lint } from './lint';
import {
  conflict,
  exportTranslations,
  extract,
  importTranslations,
  merge,
  moveTranslations,
  translateAuto,
  update,
} from './run';
import { withTranslationProgress } from './translation-progress';
import type { ExportSelection } from './types';

const program = new Command();
program.name('fluentic-i18n').description('Fluentic i18n extraction and catalog tooling.').option(
  '-c, --config <file>',
  'Config file',
).option('--debug', 'Show technical error details')
  .option('-v, --verbose', 'Show individual files, translated message IDs, and move counts by language')
  .option('--no-color', 'Disable colored output')
  .exitOverride();
let commandName = 'command';
program.hook('preAction', (_parent, command) => {
  commandName = command.name();
});
let lastOutput: { error: boolean; text: string; } | undefined;
function writeOutput(text: string, error = false): void {
  (error ? process.stderr : process.stdout).write(text);
  lastOutput = { error, text: ((lastOutput?.text ?? '') + text).slice(-2) };
}
let activeReporter: Reporter | undefined;
const reporter = () =>
  activeReporter ??= withTranslationProgress(createConsoleReporter(
    (line) => writeOutput(line + '\n'),
    (line) => writeOutput(line + '\n', true),
    {
      verbose: program.opts().verbose,
      color: program.opts().color === false ? false : undefined,
    },
  ));

async function loadConfig() {
  const requested = program.opts().config as string | undefined;
  const configPath = requested ? path.resolve(requested) : await findDefaultConfig();
  try {
    await access(configPath);
    const config = await createJiti(import.meta.url).import(configPath, { default: true });
    if (!isConfig(config)) throw new Error('Export a default config using defineConfig(...).');
    validateConfig(config);
    registerConfigEnv(config, await loadConfigEnv(configPath, config));
    reporter()({ type: 'info', message: `Config: ${displayPath(configPath)}` });
    return config;
  } catch (error) {
    throw contextualError(`Could not load config ${displayPath(configPath)}`, error);
  }
}

async function findDefaultConfig(): Promise<string> {
  for (const name of ['i18n.config.ts', 'i18n.config.js']) {
    const candidate = path.resolve(name);
    try {
      await access(candidate);
      return candidate;
    } catch { /* try the next supported extension */ }
  }
  throw new Error('No i18n.config.ts or i18n.config.js found. Pass --config <file>.');
}

const descriptions = {
  extract: 'Scan source files and synchronize message catalogs (uses the extraction cache)',
  merge: 'Build runtime catalogs from manual and automatic translations',
  conflict: 'Rebuild catalogs after resolving authoring-file conflicts',
  translate: 'Translate missing messages using the configured providers',
  update: 'Extract messages, translate missing entries, and rebuild catalogs',
};

function parseConcurrency(value: string): number | true {
  if (value === 'true') return true;
  if (value === 'false') return 1;
  const limit = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(limit) || limit < 1) {
    throw new InvalidArgumentError('Expected a positive integer, true, or false.');
  }
  return limit;
}

function extractionFlags(command: Command) {
  return command
    .option('--no-lint', 'Skip configured source lint checks')
    .addOption(new Option('--strict', 'Run source lint and fail on warnings').conflicts('lint'));
}

function extractionOptions(options: { lint?: boolean; strict?: boolean; }) {
  return { lint: options.lint === false ? false : undefined, strict: options.strict };
}

extractionFlags(program.command('extract').description(descriptions.extract)).action(async (options) => {
  await extract(await loadConfig(), reporter(), extractionOptions(options));
});

for (const [name, action] of [['merge', merge], ['conflict', conflict]] as const) {
  program.command(name).description(descriptions[name]).action(async () => {
    await action(await loadConfig(), reporter());
  });
}

program.command('move')
  .description(
    'Move all translations to the selected file and clear the other. If the texts differ, keep the manual text.',
  )
  .addOption(new Option('--to <layer>', 'Destination layer').choices(['auto', 'manual']).makeOptionMandatory())
  .action(async ({ to }: { to: 'auto' | 'manual'; }) => {
    await moveTranslations(await loadConfig(), to, reporter());
  });

for (const [name, action] of [['translate', translateAuto], ['update', update]] as const) {
  const command = program.command(name).description(descriptions[name]);
  if (name === 'update') extractionFlags(command);
  command.option(
    '--concurrency [value]',
    'Maximum simultaneous translator calls (true: project or provider setting, default 1, false: 1)',
    parseConcurrency,
  )
    .action(async (options: { concurrency?: number | true; lint?: boolean; strict?: boolean; }) => {
      const limit = typeof options.concurrency === 'number' ? options.concurrency : undefined;
      await action(await loadConfig(), reporter(), limit, extractionOptions(options));
    });
}

program.command('lint').alias('hint')
  .description('Check source messages, parameters, extraction drift, and translation catalogs without writing files')
  .option('--strict', 'Exit with a failure when warnings are reported')
  .action(async (options: { strict?: boolean; }) => {
    const result = await lint(await loadConfig(), reporter());
    if (result.errors || (options.strict && result.warnings)) process.exitCode = 1;
  });

for (const [name, action] of [['export', exportTranslations], ['import', importTranslations]] as const) {
  const exchange = program.command(`${name} <converter>`)
    .description(
      `${
        name === 'export' ? 'Export' : 'Import'
      } translations: json, csv, xliff, handoff, po, or a configured converter`,
    )
    .option(
      name === 'export' ? '--output <folder>' : '--input <folder>',
      'Exchange folder (default: <output>/<dirs.exports>/<converter>)',
    );
  if (name === 'export') {
    exchange.addOption(
      new Option('--from <layer>', 'Translation layer (default: merged)').choices(['merged', 'auto', 'manual']),
    );
    exchange.addOption(
      new Option('--include <selection>', 'Messages in the selected layer (default: all, handoff: missing)').choices([
        'all',
        'missing',
        'translated',
      ]),
    );
    exchange.option('--source-context', 'Include source context hints').option(
      '--no-source-context',
      'Omit source context hints',
    );
    exchange.option('--plural', 'Adapt plural templates for each target locale').option(
      '--no-plural',
      'Omit plural templates',
    );
  } else {
    exchange.addOption(
      new Option('--to <layer>', 'Import destination (default: import.to or auto)').choices(['auto', 'manual']),
    );
  }
  exchange.action(
    async (
      converter: string,
      options: Partial<ExportSelection> & {
        output?: string;
        input?: string;
        sourceContext?: boolean;
        plural?: boolean;
        to?: 'auto' | 'manual';
      },
    ) => {
      await action(await loadConfig(), converter, reporter(), {
        directory: options.output ?? options.input,
        ...(options.from && { from: options.from }),
        ...(options.include && { include: options.include }),
        ...(options.to && { to: options.to }),
        ...(options.sourceContext === undefined ? {} : { sourceContext: options.sourceContext }),
        ...(options.plural === undefined ? {} : { plural: options.plural }),
      });
    },
  );
}

for (const command of [program, ...program.commands]) {
  command.configureOutput({
    writeOut: (text) => writeOutput(text),
    writeErr: (text) => writeOutput(text, true),
    outputError: (message) => {
      const name = command.name();
      const invocation = command === program ? program.name() : `${program.name()} ${name}`;
      const exchange = name === 'import' || name === 'export';
      const explanation = exchange && /^error: too many arguments/.test(message)
        ? `${name} accepts one converter. Run import and export as separate commands.`
        : message.replace(/^error:\s*/, '').trim().replace(/^./, (character) => character.toUpperCase());
      reporter()({
        type: 'error',
        error: explanation,
        details: {
          Usage: `${invocation} ${command.usage()}`,
          ...(exchange ? { Example: `${invocation} handoff` } : {}),
          Help: `${invocation} --help`,
        },
      });
    },
  });
}

try {
  await program.parseAsync();
} catch (error) {
  if (error instanceof CommanderError) {
    process.exitCode = error.exitCode;
  } else {
    reporter()({ type: 'error', error, context: `${commandName} failed` });
    if (program.opts().debug) writeOutput(inspect(error) + '\n', true);
    process.exitCode = 1;
  }
} finally {
  // Finish the entire invocation, including help and debug output, exactly once.
  // Nested phase completion never owns this final separator.
  if (lastOutput && !lastOutput.text.endsWith('\n\n')) {
    writeOutput(lastOutput.text.endsWith('\n') ? '\n' : '\n\n', lastOutput.error);
  }
}
