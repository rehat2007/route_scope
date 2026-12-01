import fg from 'fast-glob';
import { relative, resolve, sep } from 'node:path';
import { loadConfig } from './config.js';
import { parseFile } from './parser.js';
import { resolveRoutes } from './resolver.js';
import { analyze } from './analyzer.js';

async function discoverFiles(config) {
  if (config.entry) return [resolve(config.cwd, config.entry).split(sep).join('/')];

  return fg(config.include, {
    cwd: config.cwd,
    ignore: config.ignore,
    absolute: true,
    onlyFiles: true,
    followSymbolicLinks: false,
    suppressErrors: true,
  });
}

export async function scanProject(options = {}) {
  const config = await loadConfig(options);

  if (options.include?.length) config.include = options.include;
  if (options.ignore?.length) config.ignore = [...config.ignore, ...options.ignore];
  if (options.entry) config.entry = options.entry;

  const files = await discoverFiles(config);

  const settled = await Promise.allSettled(
    files.map((file) => parseFile(file, { cwd: config.cwd })),
  );

  const parsed = [];
  const parseErrors = [];
  settled.forEach((outcome, index) => {
    if (outcome.status === 'fulfilled') {
      parsed.push(outcome.value);
    } else {
      const file = files[index];
      const relativePath = relative(config.cwd, file).split(sep).join('/');
      parseErrors.push({
        file: relativePath,
        message: outcome.reason?.message ?? String(outcome.reason),
      });
    }
  });

  const routes = resolveRoutes(parsed, config);

  return analyze({
    routes,
    files: parsed,
    config,
    parseErrors,
  });
}
