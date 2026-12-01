import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Command, Option } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { scanProject } from './scanner.js';
import { renderReport } from './reporters.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function collect(value, previous) {
  return [...previous, value];
}

export async function run(argv = process.argv) {
  const program = new Command();

  program
    .name('routescope')
    .description('Discover, document and audit Express API routes.')
    .version(pkg.version);

  program
    .command('scan')
    .description('Scan a project for Express routes')
    .argument('[dir]', 'project directory to scan', '.')
    .option('-f, --format <format>', 'output format: table, json, markdown, mermaid', 'table')
    .option('-o, --output <file>', 'write the report to a file instead of stdout')
    .option('--include <glob>', 'additional glob of files to scan (repeatable)', collect, [])
    .option('--ignore <glob>', 'glob of files to ignore (repeatable)', collect, [])
    .option('--entry <file>', 'scan a single entry file')
    .option('-c, --config <file>', 'path to a config file')
    .addOption(
      new Option('--fail-on <level>', 'exit with code 1 when this severity is found')
        .choices(['none', 'warning', 'error'])
        .default('none'),
    )
    .option('--no-color', 'disable colored output')
    .option('--verbose', 'show file and line for every route')
    .option('--quiet', 'suppress the spinner')
    .action(async (dir, options) => {
      const spinner = ora({
        text: chalk.dim('Scanning for Express routes…'),
        isEnabled: !options.quiet && Boolean(process.stdout.isTTY),
        isSilent: options.quiet,
      }).start();

      try {
        const result = await scanProject({
          cwd: resolve(dir),
          configPath: options.config,
          include: options.include,
          ignore: options.ignore,
          entry: options.entry,
        });

        spinner.stop();

        const report = renderReport(result, {
          format: options.format,
          color: options.color,
          verbose: options.verbose,
        });

        if (options.output) {
          const outputPath = resolve(options.output);
          await mkdir(dirname(outputPath), { recursive: true });
          await writeFile(outputPath, report, 'utf8');
          console.log(`Report written to ${outputPath}`);
        } else {
          process.stdout.write(report);
        }

        const { error, warning } = result.summary.warnings;
        if (options.failOn === 'error' && error > 0) process.exitCode = 1;
        if (options.failOn === 'warning' && error + warning > 0) process.exitCode = 1;
      } catch (error) {
        spinner.fail('Scan failed');
        console.error(error.stack ?? error.message);
        process.exitCode = 2;
      }
    });

  await program.parseAsync(argv);
}
