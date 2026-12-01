import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_AUTH_HINT =
  /(^|[^a-z0-9_])(require|ensure|verify|check|is|has|with)?_?(auth[a-z]*|loggedin|login|jwt|token|session|passport|api[_-]?key|permission|roles?|guard|protect)/i;

export const defaultConfig = {
  include: ['**/*.{js,mjs,cjs}'],
  ignore: [
    '**/node_modules/**',
    '**/dist/**',
    '**/build/**',
    '**/coverage/**',
    '**/.git/**',
    '**/*.{test,spec}.{js,mjs,cjs}',
    '**/{test,tests,__tests__,fixtures}/**',
  ],
  entry: null,
  authPatterns: [],
  publicRoutes: [
    '/health',
    '/healthz',
    '/status',
    '/auth/login',
    '/auth/register',
    '/auth/refresh',
  ],
  warnOnGet: false,
  output: { format: 'table', file: null },
};

export function buildAuthMatcher(extraPatterns = []) {
  const extra = extraPatterns.map((pattern) => new RegExp(pattern, 'i'));
  return (text) => {
    if (!text || text.startsWith('<inline')) return false;
    if (DEFAULT_AUTH_HINT.test(text)) return true;
    return extra.some((regex) => regex.test(text));
  };
}

export async function loadConfig({ cwd = process.cwd(), configPath = null } = {}) {
  const root = resolve(cwd);
  let configFile = configPath ? resolve(root, configPath) : null;

  if (!configFile) {
    for (const name of ['routescope.config.js', 'routescope.config.mjs']) {
      const candidate = join(root, name);
      if (existsSync(candidate)) {
        configFile = candidate;
        break;
      }
    }
  }

  let userConfig = {};
  if (configFile) {
    const module = await import(pathToFileURL(configFile).href);
    userConfig = module.default ?? module;
    if (typeof userConfig !== 'object' || userConfig === null) {
      throw new TypeError('routescope.config.js must default-export an object');
    }
  }

  return {
    ...defaultConfig,
    ...userConfig,
    cwd: root,
    configFile,
  };
}
