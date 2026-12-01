import { existsSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { buildAuthMatcher } from './config.js';

const EXTENSIONS = ['.js', '.mjs', '.cjs', '.jsx'];
const INDEX_FILES = ['index.js', 'index.mjs', 'index.cjs'];

// fast-glob returns forward slashes, path.resolve returns native separators.
// Use one canonical form so file keys always match.
export function normalizePath(file) {
  return file.split(sep).join('/');
}

/**
 * Turn a relative import specifier into an absolute file path, trying the
 * usual extension and directory-index fallbacks.
 */
export function resolveSpecifier(fromFile, specifier) {
  if (typeof specifier !== 'string' || !specifier.startsWith('.')) return null;

  const base = resolve(dirname(fromFile), specifier);
  const candidates = [];
  if (extname(base)) candidates.push(base);
  for (const extension of EXTENSIONS) candidates.push(base + extension);
  for (const index of INDEX_FILES) candidates.push(join(base, index));

  for (const candidate of candidates) {
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) return normalizePath(candidate);
    } catch {
      // Ignore unreadable paths and keep looking.
    }
  }
  return null;
}

export function joinPaths(prefix, path) {
  const joined = `${prefix ?? ''}/${path ?? ''}`.replace(/\/+/g, '/');
  if (joined.length > 1 && joined.endsWith('/')) return joined.slice(0, -1);
  return joined || '/';
}

function entryRouter(parsed) {
  if (parsed.appName) return parsed.appName;
  if (parsed.routerNames.length) return parsed.routerNames[0];
  const owners = [...new Set(parsed.routes.map((route) => route.router))];
  return owners.length === 1 ? owners[0] : null;
}

export function resolveRoutes(parsedFiles, { authPatterns = [] } = {}) {
  const isAuth = buildAuthMatcher(authPatterns);
  for (const parsed of parsedFiles) parsed.file = normalizePath(parsed.file);
  const byFile = new Map(parsedFiles.map((parsed) => [parsed.file, parsed]));

  for (const parsed of parsedFiles) {
    parsed.importFiles = {};
    for (const [local, specifier] of Object.entries(parsed.imports)) {
      const target = resolveSpecifier(parsed.file, specifier);
      if (target && byFile.has(target)) parsed.importFiles[local] = target;
    }
  }

  const looksLikeRouter = (file) => {
    const parsed = byFile.get(file);
    if (!parsed) return false;
    return parsed.routes.length > 0 || parsed.routerNames.length > 0;
  };

  const mountTarget = (parsed, use) => {
    if (!use.target) return null;
    if (parsed.routerNames.includes(use.target)) return parsed.file;
    const imported = parsed.importFiles[use.target];
    if (imported && looksLikeRouter(imported)) return imported;
    return null;
  };

  // Decide which `use()` calls are real mounts and which are plain middleware.
  for (const parsed of parsedFiles) {
    parsed.mounts = [];
    parsed.middleware = {};
    for (const use of parsed.uses) {
      const targetFile = mountTarget(parsed, use);
      if (targetFile) {
        parsed.mounts.push({ ...use, targetFile });
      } else {
        (parsed.middleware[use.router] ??= []).push(
          ...use.middleware,
          ...(use.target ? [use.target] : []),
        );
      }
    }
  }

  const routes = [];
  const visited = new Set();

  const visit = (file, router, prefix, inheritedAuth, chain) => {
    const parsed = byFile.get(file);
    if (!parsed || !router) return;

    const stateKey = `${file}|${router}`;
    if (chain.has(stateKey)) return;
    const nextChain = new Set(chain).add(stateKey);
    visited.add(stateKey);

    const protectedByUse = (parsed.middleware[router] ?? []).some(isAuth);
    const auth = inheritedAuth || protectedByUse;

    for (const route of parsed.routes) {
      if (route.router !== router) continue;
      routes.push({
        method: route.method,
        path: joinPaths(prefix, route.path),
        file: parsed.display,
        line: route.line,
        middlewares: route.middlewares,
        protected: auth || route.middlewares.some(isAuth),
        mounted: true,
      });
    }

    for (const mount of parsed.mounts) {
      if (mount.router !== router) continue;
      const child = byFile.get(mount.targetFile);
      if (!child) continue;
      const childRouter = entryRouter(child);
      if (!childRouter) continue;
      visit(
        mount.targetFile,
        childRouter,
        joinPaths(prefix, mount.prefix),
        auth || mount.middleware.some(isAuth),
        nextChain,
      );
    }
  };

  const mountedFiles = new Set();
  for (const parsed of parsedFiles) {
    for (const mount of parsed.mounts) {
      if (mount.targetFile !== parsed.file) mountedFiles.add(mount.targetFile);
    }
  }

  let roots = parsedFiles.filter((parsed) => parsed.isApp && !mountedFiles.has(parsed.file));
  if (roots.length === 0) {
    roots = parsedFiles.filter(
      (parsed) => parsed.routes.length > 0 && !mountedFiles.has(parsed.file),
    );
  }
  for (const root of roots) {
    const router = entryRouter(root);
    if (router) visit(root.file, router, '', false, new Set());
  }

  // Routers that never got reached: report them instead of silently dropping them.
  for (const parsed of parsedFiles) {
    if (!parsed.routes.length) continue;
    for (const route of parsed.routes) {
      if (visited.has(`${parsed.file}|${route.router}`)) continue;
      const auth = (parsed.middleware[route.router] ?? []).some(isAuth);
      routes.push({
        method: route.method,
        path: joinPaths('', route.path),
        file: parsed.display,
        line: route.line,
        middlewares: route.middlewares,
        protected: auth || route.middlewares.some(isAuth),
        mounted: false,
      });
    }
  }

  return routes;
}
