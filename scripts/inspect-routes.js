import fg from 'fast-glob';
import { resolve } from 'node:path';
import { parseFile } from '../src/parser.js';
import { resolveRoutes } from '../src/resolver.js';

const cwd = resolve(process.argv[2] ?? '.');

const files = await fg('**/*.js', {
  cwd,
  absolute: true,
  ignore: ['**/node_modules/**'],
});

const parsed = await Promise.all(files.map((file) => parseFile(file, { cwd })));
const routes = resolveRoutes(parsed, { authPatterns: [] });

for (const route of routes) {
  console.log(`${route.method.padEnd(7)} ${route.path}  ${route.protected ? 'auth' : 'open'}`);
}
