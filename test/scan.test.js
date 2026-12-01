import { describe, expect, it } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseFile, renderReport, scanProject } from '../src/index.js';

const exec = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => join(here, 'fixtures', name);

describe('parseFile', () => {
  it('finds a router and its routes', async () => {
    const parsed = await parseFile(join(fixture('basic-app'), 'src/routes/users.js'), {
      cwd: fixture('basic-app'),
    });

    expect(parsed.routerNames).toEqual(['router']);
    expect(parsed.routes).toHaveLength(6);
    expect(parsed.routes[0]).toMatchObject({ method: 'GET', path: '/' });
    expect(parsed.routes[1].middlewares).toContain('requireAuth');
  });

  it('handles app.route().get().post() chains', async () => {
    const parsed = await parseFile(join(fixture('nested-app'), 'src/app.js'), {
      cwd: fixture('nested-app'),
    });

    const chainRoutes = parsed.routes.filter((route) => route.path === '/api/orders/:id');
    expect(chainRoutes.map((route) => route.method).sort()).toEqual(['DELETE', 'GET']);
  });
});

describe('scanProject', () => {
  it('resolves router mounts into full paths', async () => {
    const result = await scanProject({ cwd: fixture('basic-app') });
    const paths = result.routes.map((route) => `${route.method} ${route.path}`);

    expect(paths).toContain('GET /api/users/:id');
    expect(paths).toContain('GET /health');
    expect(paths).not.toContain('GET /:id');
  });

  it('flags duplicate route shapes', async () => {
    const result = await scanProject({ cwd: fixture('basic-app') });
    const codes = result.warnings.map((warning) => warning.code);

    expect(codes).toContain('DUPLICATE_ROUTE_SHAPE');
    expect(result.duplicates.length).toBe(1);
  });

  it('propagates auth middleware from a mount', async () => {
    const result = await scanProject({ cwd: fixture('nested-app') });
    const stats = result.routes.find((route) => route.path === '/admin/stats');

    expect(stats?.protected).toBe(true);
  });

  it('treats configured public routes as intentional', async () => {
    const result = await scanProject({ cwd: fixture('basic-app') });
    const health = result.routes.find((route) => route.path === '/health');

    expect(health?.public).toBe(true);
  });

  it('reports a stable summary for the basic fixture', async () => {
    const result = await scanProject({ cwd: fixture('basic-app') });

    expect(result.summary).toMatchObject({
      files: 4,
      totalRoutes: 8,
      uniqueRoutes: 8,
      protectedRoutes: 3,
      unprotectedRoutes: 4,
      duplicates: 1,
      warnings: { error: 0, warning: 2, info: 0 },
    });
  });

  it('renders stable markdown', async () => {
    const result = await scanProject({ cwd: fixture('basic-app') });
    result.generatedAt = '2026-01-01T00:00:00.000Z';

    expect(renderReport(result, { format: 'markdown' })).toMatchSnapshot();
  });

  it('rejects unknown report formats', async () => {
    const result = await scanProject({ cwd: fixture('basic-app') });

    expect(() => renderReport(result, { format: 'xml' })).toThrow(/Unknown format/);
  });
});

describe('CLI', () => {
  it('prints a table report and exits cleanly', async () => {
    const { stdout } = await exec(
      process.execPath,
      ['bin/routescope.js', 'scan', 'test/fixtures/basic-app', '--quiet', '--no-color'],
      { cwd: process.cwd() },
    );

    expect(stdout).toContain('ROUTESCOPE ANALYSIS');
    expect(stdout).toContain('GET     /api/users/:id');
  });
});
