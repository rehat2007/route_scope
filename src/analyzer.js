import { buildAuthMatcher } from './config.js';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const METHOD_ORDER = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'ALL'];
const SENSITIVE_PATH = /^\/(admin|internal|private|manage)\b/i;

function shape(path) {
  return path
    .split('/')
    .map((segment) => (segment.startsWith(':') ? ':param' : segment))
    .join('/');
}

function isPublicRoute(path, publicRoutes) {
  return publicRoutes.some((entry) =>
    entry.endsWith('*') ? path.startsWith(entry.slice(0, -1)) : path === entry,
  );
}

function pick(route) {
  return {
    method: route.method,
    path: route.path,
    file: route.file,
    line: route.line,
    protected: route.protected,
    mounted: route.mounted,
  };
}

export function analyze({ routes, files, config, parseErrors = [] }) {
  const isAuth = buildAuthMatcher(config.authPatterns);
  const publicRoutes = config.publicRoutes ?? [];

  const enriched = routes.map((route) => ({
    ...route,
    protected: route.protected || route.middlewares.some(isAuth),
    public: isPublicRoute(route.path, publicRoutes),
  }));

  const warnings = [];

  // 1. Exact duplicates and same-shape collisions (e.g. /:id vs /:userId).
  const groups = new Map();
  for (const route of enriched) {
    const key = `${route.method} ${shape(route.path)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(route);
  }

  const duplicates = [];
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    duplicates.push({ key, routes: group.map(pick) });
    const identical = new Set(group.map((route) => route.path)).size === 1;
    warnings.push({
      code: identical ? 'DUPLICATE_ROUTE' : 'DUPLICATE_ROUTE_SHAPE',
      severity: identical ? 'error' : 'warning',
      message: identical
        ? `${group[0].method} ${group[0].path} is registered ${group.length} times`
        : `${group[0].method} ${group[0].path} collides with ${group.length - 1} other route(s) of the same shape`,
      route: pick(group[0]),
      locations: group.map(pick),
    });
  }

  // 2. Unprotected sensitive endpoints (heuristic).
  for (const route of enriched) {
    if (route.protected || route.public) continue;
    const sensitive = WRITE_METHODS.has(route.method) || SENSITIVE_PATH.test(route.path);
    if (!sensitive && !config.warnOnGet) continue;
    warnings.push({
      code: 'UNPROTECTED_ROUTE',
      severity: 'warning',
      message: 'No recognized authentication middleware',
      route: pick(route),
    });
  }

  // 3. Routes we could not attach to an app entry point.
  const unreachable = enriched.filter((route) => !route.mounted);
  if (unreachable.length) {
    const byFile = new Map();
    for (const route of unreachable) {
      if (!byFile.has(route.file)) byFile.set(route.file, []);
      byFile.get(route.file).push(route);
    }
    for (const fileRoutes of byFile.values()) {
      warnings.push({
        code: 'UNREACHABLE_ROUTE',
        severity: 'info',
        message: `${fileRoutes.length} route(s) could not be linked to an app entry point`,
        locations: fileRoutes.map(pick),
      });
    }
  }

  enriched.sort(
    (a, b) =>
      a.path.localeCompare(b.path) ||
      METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method) ||
      a.file.localeCompare(b.file),
  );

  const severityOrder = { error: 0, warning: 1, info: 2 };
  warnings.sort(
    (a, b) =>
      severityOrder[a.severity] - severityOrder[b.severity] ||
      (a.route?.path ?? '').localeCompare(b.route?.path ?? ''),
  );

  const byMethod = {};
  for (const route of enriched) {
    byMethod[route.method] = (byMethod[route.method] ?? 0) + 1;
  }

  const warningCounts = { error: 0, warning: 0, info: 0 };
  for (const warning of warnings) warningCounts[warning.severity] += 1;

  return {
    generatedAt: new Date().toISOString(),
    root: config.cwd,
    routes: enriched,
    warnings,
    duplicates,
    parseErrors,
    summary: {
      files: files.length,
      totalRoutes: enriched.length,
      uniqueRoutes: new Set(enriched.map((route) => `${route.method} ${route.path}`)).size,
      protectedRoutes: enriched.filter((route) => route.protected).length,
      unprotectedRoutes: enriched.filter((route) => !route.protected && !route.public).length,
      byMethod,
      duplicates: duplicates.length,
      warnings: warningCounts,
    },
  };
}
