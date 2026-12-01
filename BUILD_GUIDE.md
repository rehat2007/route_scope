# Building RouteScope — a complete, step-by-step guide

This guide builds **RouteScope** from an empty folder to a published npm package: a CLI that statically analyses an Express codebase, resolves nested router prefixes, flags duplicates and potentially unprotected endpoints, and exports table / JSON / Markdown / Mermaid reports.

Every code block below was run and tested with:

| Tool | Version |
| --- | --- |
| Node.js | 24 (works on 20+) |
| Acorn | 8.19 |
| Commander.js | 13.1 |
| Chalk | 5.6 |
| Ora | 8.2 |
| Fast-glob | 3.3 |
| Vitest | 3.2 |
| ESLint | 10.16 |
| Prettier | 3.10 |

A finished `README.md` already sits at the repository root. This guide is the build path.

If a concept feels unfamiliar, [learn.md](../learn.md) maps every prerequisite to the exact file and feature where it is used, with a 7-session study plan and self-check questions.

**Time estimate:** 3–5 hours if you type everything yourself, 60–90 minutes if you copy the blocks and read the explanations.

---

## Table of contents

1. [What you are building](#1-what-you-are-building)
2. [Scaffold the project](#2-scaffold-the-project)
3. [Config and auth heuristics](#3-config-and-auth-heuristics)
4. [Parse JavaScript with Acorn](#4-parse-javascript-with-acorn)
5. [Add fixtures and inspect the AST](#5-add-fixtures-and-inspect-the-ast)
6. [Resolve router mounts into full paths](#6-resolve-router-mounts-into-full-paths)
7. [Analyse duplicates and security hints](#7-analyse-duplicates-and-security-hints)
8. [Render table, JSON, Markdown, Mermaid](#8-render-table-json-markdown-mermaid)
9. [Wire the pipeline together](#9-wire-the-pipeline-together)
10. [Build the CLI](#10-build-the-cli)
11. [Write the test suite](#11-write-the-test-suite)
12. [Lint, format, and scripts](#12-lint-format-and-scripts)
13. [Continuous integration](#13-continuous-integration)
14. [Release and publish](#14-release-and-publish)
15. [Optional extensions](#15-optional-extensions)
16. [Troubleshooting](#16-troubleshooting)
17. [Pre-publish checklist](#17-pre-publish-checklist)

---

## 1. What you are building

RouteScope answers one question: **what routes does this Express app actually expose?**

The hard part is not finding `app.get(...)`. It is understanding that:

```js
// src/app.js
app.use('/api/users', usersRouter);

// src/routes/users.js
router.get('/:id', requireAuth, getUser);
```

…produces `GET /api/users/:id`, not `GET /:id`.

So the tool is a small compiler pipeline:

```text
┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌───────────┐
│ discover │ → │  parse   │ → │ resolve  │ → │ analyse  │ → │  render   │
│ fast-glob│   │  acorn   │   │  mounts  │   │ warnings │   │ reporters │
└──────────┘   └──────────┘   └──────────┘   └──────────┘   └───────────┘
```

Each stage is a pure-ish module that is easy to test in isolation:

| Module | Responsibility |
| --- | --- |
| `src/config.js` | Defaults, config file loading, auth-name matcher |
| `src/parser.js` | One file → routes, `use()` calls, imports, router names |
| `src/resolver.js` | Mount graph → fully-qualified routes + inherited auth |
| `src/analyzer.js` | Duplicates, unprotected routes, summary |
| `src/reporters.js` | Result → terminal / JSON / Markdown / Mermaid |
| `src/scanner.js` | Orchestrates the pipeline |
| `src/cli.js` | Commander + Ora + file output |

---

## 2. Scaffold the project

### 2.1 Create the folder and initialise git

PowerShell (Windows) and bash/macOS/Linux both work:

```bash
mkdir routescope
cd routescope
git init
```

Create the directory layout:

```bash
mkdir src bin scripts test
```

Your editor will create nested folders as you add files, but the final tree will be:

```text
routescope/
├─ .github/
│  └─ workflows/
│     ├─ ci.yml
│     └─ release.yml
├─ bin/
│  └─ routescope.js
├─ docs/
│  └─ BUILD_GUIDE.md
├─ scripts/
│  ├─ inspect-parser.js
│  └─ inspect-routes.js
├─ src/
│  ├─ analyzer.js
│  ├─ cli.js
│  ├─ config.js
│  ├─ index.js
│  ├─ parser.js
│  ├─ reporters.js
│  ├─ resolver.js
│  └─ scanner.js
├─ test/
│  ├─ fixtures/
│  │  ├─ basic-app/
│  │  └─ nested-app/
│  └─ scan.test.js
├─ .gitignore
├─ .prettierignore
├─ .prettierrc.json
├─ eslint.config.js
├─ LICENSE
├─ package.json
├─ README.md
└─ vitest.config.js
```

### 2.2 Create `package.json`

Create the file and paste this. Then run `npm install` (the dependencies are already declared).

```json
{
  "name": "routescope",
  "version": "0.1.0",
  "description": "Discover, document and audit Express API routes from your terminal.",
  "type": "module",
  "bin": {
    "routescope": "bin/routescope.js"
  },
  "main": "./src/index.js",
  "exports": {
    ".": "./src/index.js"
  },
  "files": ["bin", "src", "README.md", "LICENSE"],
  "engines": {
    "node": ">=20"
  },
  "scripts": {
    "scan": "node bin/routescope.js scan test/fixtures/basic-app",
    "test": "vitest run",
    "test:watch": "vitest",
    "coverage": "vitest run --coverage",
    "lint": "eslint .",
    "lint:fix": "eslint . --fix",
    "format": "prettier --write .",
    "format:check": "prettier --check ."
  },
  "keywords": [
    "express",
    "routes",
    "api",
    "cli",
    "documentation",
    "ast",
    "acorn"
  ],
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/your-username/routescope.git"
  },
  "homepage": "https://github.com/your-username/routescope#readme",
  "bugs": {
    "url": "https://github.com/your-username/routescope/issues"
  },
  "dependencies": {
    "acorn": "^8.19.0",
    "chalk": "^5.6.2",
    "commander": "^13.1.0",
    "fast-glob": "^3.3.3",
    "ora": "^8.2.0"
  },
  "devDependencies": {
    "@eslint/js": "^10.0.1",
    "@vitest/coverage-v8": "^3.2.7",
    "eslint": "^10.16.0",
    "globals": "^17.14.0",
    "prettier": "^3.10.1",
    "vitest": "^3.2.7"
  }
}
```

Why each important field exists:

- `"type": "module"` — the whole package uses `import` / `export`. Mixing ESM and CJS is the most common source of pain here, so commit to ESM.
- `"bin"` — npm generates the `routescope` executable from `bin/routescope.js`. The file needs a shebang.
- `"exports"` — the public entry point for `import { scanProject } from 'routescope'`.
- `"files"` — what actually ships in the tarball. Tests, fixtures, and configs are excluded automatically.
- `"engines"` — Commander 13, Ora 8, and Vitest 3 all target modern Node.

Update the `repository`, `homepage`, and `bugs` URLs after you create the GitHub repo. npm's provenance attestation in [section 14](#144-automate-releases) requires `repository` to point at the real source.

Install:

```bash
npm install
```

If you prefer installing manually instead of pasting versions:

```bash
npm install acorn chalk commander fast-glob ora
npm install -D vitest @vitest/coverage-v8 eslint @eslint/js globals prettier
```

### 2.3 Add the ignore and formatting files

`.gitignore`:

```gitignore
node_modules/
coverage/
tmp/
dist/
*.log
.DS_Store
.env
```

`.prettierrc.json`:

```json
{
  "singleQuote": true,
  "printWidth": 100,
  "trailingComma": "all",
  "semi": true
}
```

`.prettierignore` (generated reports and the long-form build guide should never fail `format:check`):

```gitignore
coverage/
tmp/
test/fixtures/
docs/BUILD_GUIDE.md
docs/API.md
docs/api-architecture.mmd
```

### 2.4 Add the test and lint configs

`vitest.config.js`:

```js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
    },
  },
});
```

`eslint.config.js` — ESLint 9+ uses the flat config format:

```js
import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: ['node_modules/**', 'coverage/**', 'test/fixtures/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': 'off',
    },
  },
];
```

`LICENSE` (MIT):

```text
MIT License

Copyright (c) 2026 Your Name

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 3. Config and auth heuristics

Create `src/config.js`.

This file has three jobs: hold sensible defaults, load `routescope.config.js`, and decide whether a middleware name *looks* like authentication.

```js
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
```

Notes:

- **Why a regex instead of an allow-list?** Middleware names are project-specific. The regex catches `requireAuth`, `ensureLoggedIn`, `passport.authenticate`, `verifyJwt`, `authMiddleware`, and similar names, while `authPatterns` lets users add exact names.
- **Why dynamic `import()`?** It lets the config be real JavaScript, not JSON, and works the same on every OS.
- **CJS projects:** a `.js` config inside a project without `"type": "module"` is treated as CommonJS and `export default` will fail. Tell users to name it `routescope.config.mjs`. The loader already checks for both.
- This is a heuristic. The README says so loudly, and the report wording says "recognized authentication middleware".

**Checkpoint:** `node -e "import('./src/config.js').then(m => console.log(m.buildAuthMatcher([])('requireAuth')))"` prints `true`.

---

## 4. Parse JavaScript with Acorn

Create `src/parser.js`. This is the heart of the tool.

### 4.1 What the AST looks like

`app.get('/users', requireAuth, listUsers)` parses to roughly:

```text
CallExpression
├─ callee: MemberExpression
│  ├─ object: Identifier "app"
│  └─ property: Identifier "get"
└─ arguments:
   ├─ Literal "/users"
   ├─ Identifier "requireAuth"
   └─ Identifier "listUsers"
```

That shape is all we need: a `CallExpression` whose callee is a `MemberExpression`, plus a string first argument.

### 4.2 The parser

```js
import { readFile } from 'node:fs/promises';
import { relative, sep } from 'node:path';
import { parse } from 'acorn';

export const HTTP_METHODS = new Set([
  'get',
  'post',
  'put',
  'patch',
  'delete',
  'options',
  'head',
  'all',
]);

/**
 * Minimal AST walker. Avoids an extra dependency and works with any Acorn AST.
 */
export function walk(node, visit) {
  if (!node || typeof node.type !== 'string') return;
  visit(node);
  for (const key of Object.keys(node)) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) {
        if (child && typeof child.type === 'string') walk(child, visit);
      }
    } else if (value && typeof value.type === 'string') {
      walk(value, visit);
    }
  }
}

function memberName(member) {
  if (!member || member.type !== 'MemberExpression') return null;
  if (!member.computed && member.property.type === 'Identifier') return member.property.name;
  if (member.property.type === 'Literal' && typeof member.property.value === 'string') {
    return member.property.value;
  }
  return null;
}

function stringValue(node) {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0) {
    return node.quasis[0].value.cooked ?? '';
  }
  return null;
}

function isExpressCall(node) {
  if (node?.type !== 'CallExpression') return false;
  if (node.callee.type === 'Identifier' && node.callee.name === 'express') return true;
  if (
    node.callee.type === 'CallExpression' &&
    node.callee.callee.type === 'Identifier' &&
    node.callee.callee.name === 'require'
  ) {
    return stringValue(node.callee.arguments[0]) === 'express';
  }
  return false;
}

function isRouterCall(node) {
  if (node?.type !== 'CallExpression') return false;
  if (node.callee.type === 'Identifier' && node.callee.name === 'Router') return true;
  return memberName(node.callee) === 'Router';
}

function parseSource(source, file) {
  const base = { ecmaVersion: 'latest', locations: true, allowHashBang: true };
  try {
    return parse(source, { ...base, sourceType: 'module' });
  } catch (moduleError) {
    try {
      return parse(source, {
        ...base,
        sourceType: 'script',
        allowReturnOutsideFunction: true,
      });
    } catch {
      throw new Error(`Could not parse ${file}: ${moduleError.message}`);
    }
  }
}

function snippet(source, node) {
  return source.slice(node.start, node.end).replace(/\s+/g, ' ').trim();
}

function findRouteChain(node) {
  let current = node;
  while (current?.type === 'CallExpression' && current.callee.type === 'MemberExpression') {
    if (memberName(current.callee) === 'route') return current;
    current = current.callee.object;
  }
  return null;
}

function recordRoute(node, method, result, source) {
  const owner = node.callee.object;
  let routerName = owner.type === 'Identifier' ? owner.name : null;
  let path = stringValue(node.arguments[0]);
  let handlers = node.arguments.slice(1);

  // app.route('/users').get(handler).post(handler)
  if (path === null) {
    const chain = findRouteChain(owner);
    if (chain) {
      path = stringValue(chain.arguments[0]);
      const base = chain.callee.object;
      if (base.type === 'Identifier') routerName = base.name;
      handlers = node.arguments;
    }
  }

  if (path === null || !routerName) return;

  result.routes.push({
    method: method.toUpperCase(),
    path,
    router: routerName,
    middlewares: handlers.map((handler) => snippet(source, handler)),
    line: node.loc.start.line,
  });
}

function recordUse(node, result, source) {
  const owner = node.callee.object;
  if (owner.type !== 'Identifier') return;

  const args = [...node.arguments];
  let prefix = '';
  if (args.length && stringValue(args[0]) !== null) {
    prefix = stringValue(args[0]);
    args.shift();
  }

  // The last identifier is normally the router; earlier ones are middleware.
  const targetNode = [...args].reverse().find((arg) => arg.type === 'Identifier');

  result.uses.push({
    router: owner.name,
    prefix,
    target: targetNode?.name ?? null,
    middleware: args.filter((arg) => arg !== targetNode).map((arg) => snippet(source, arg)),
    line: node.loc.start.line,
  });
}

export async function parseFile(file, { cwd } = {}) {
  const source = await readFile(file, 'utf8');
  const ast = parseSource(source, file);
  const display = cwd ? relative(cwd, file).split(sep).join('/') : file;

  const result = {
    file,
    display,
    isApp: false,
    appName: null,
    imports: {},
    routerNames: [],
    routes: [],
    uses: [],
  };

  walk(ast, (node) => {
    if (node.type === 'ImportDeclaration') {
      for (const specifier of node.specifiers) {
        if (specifier.local?.type === 'Identifier' && node.source.type === 'Literal') {
          result.imports[specifier.local.name] = node.source.value;
        }
      }
      return;
    }

    if (node.type === 'VariableDeclarator') {
      if (node.id.type !== 'Identifier' || node.init?.type !== 'CallExpression') return;
      const name = node.id.name;
      if (isExpressCall(node.init)) {
        result.isApp = true;
        result.appName ??= name;
      } else if (isRouterCall(node.init) && !result.routerNames.includes(name)) {
        result.routerNames.push(name);
      }
      return;
    }

    if (node.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return;

    const name = memberName(node.callee);
    if (!name) return;
    const method = name.toLowerCase();

    if (name === 'use') {
      recordUse(node, result, source);
      return;
    }

    if (name !== method || !HTTP_METHODS.has(method)) return;
    recordRoute(node, method, result, source);
  });

  return result;
}
```

### 4.3 Design decisions worth understanding

- **Custom walker instead of `acorn-walk`.** It is ~15 lines, handles every node type generically, and removes a dependency from the public bundle.
- **Static strings only.** Dynamic paths (`'/users/' + id`) are ignored on purpose. Reporting a guessed path would be worse than reporting nothing.
- **`app.route('/x').get(a).post(b)`.** `findRouteChain` walks down the chain until it finds the `route()` call that owns the path. The outer `.post` therefore gets the same path as the inner `.get`.
- **Imports.** Only relative specifiers are stored for later resolution. Package imports (`express`, `helmet`) are irrelevant.
- **`recordUse` stores *candidates*.** It does not decide whether `app.use('/admin', requireAuth, adminRouter)` is a mount yet. That decision needs knowledge of other files, so it happens in the resolver.
- **The last identifier wins as the router candidate.** In `app.use('/admin', requireAuth, adminRouter)` that is `adminRouter`; `requireAuth` stays in `middleware`.
- **ESM first, CJS fallback.** `sourceType: 'module'` accepts most CommonJS files too, but top-level `return` and some legacy patterns need the script fallback.

At this point nothing runs end to end. Next: fixtures, then a quick inspection.

---

## 5. Add fixtures and inspect the AST

Fixtures are the fastest way to develop a parser. Create a small but realistic app.

`test/fixtures/basic-app/src/app.js`:

```js
import express from 'express';
import usersRouter from './routes/users.js';
import healthRouter from './routes/health.js';

const app = express();

app.use(express.json());
app.use('/health', healthRouter);
app.use('/api/users', usersRouter);

app.get('/', (req, res) => res.send('ok'));

export default app;
```

`test/fixtures/basic-app/src/routes/users.js`:

```js
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', listUsers);
router.post('/', requireAuth, createUser);
router.get('/:id', requireAuth, getUser);
router.patch('/:id', requireAuth, updateUser);
router.delete('/:id', deleteUser);
router.get('/:userId', getUser);

export default router;
```

`test/fixtures/basic-app/src/routes/health.js`:

```js
import { Router } from 'express';

const router = Router();

router.get('/', healthCheck);

export default router;
```

`test/fixtures/basic-app/src/middleware/auth.js`:

```js
export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  next();
}
```

The `listUsers`, `createUser`, etc. identifiers are never executed, so leaving them undefined is fine — Acorn only parses.

Create `scripts/inspect-parser.js`:

```js
import { parseFile } from '../src/parser.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/inspect-parser.js <file>');
  process.exit(1);
}

const parsed = await parseFile(file, { cwd: process.cwd() });
console.log(JSON.stringify(parsed, null, 2));
```

Run it:

```bash
node scripts/inspect-parser.js test/fixtures/basic-app/src/routes/users.js
```

Expected (abridged — first route only):

```json
{
  "file": "test/fixtures/basic-app/src/routes/users.js",
  "display": "test/fixtures/basic-app/src/routes/users.js",
  "isApp": false,
  "appName": null,
  "imports": {
    "Router": "express",
    "requireAuth": "../middleware/auth.js"
  },
  "routerNames": ["router"],
  "routes": [
    { "method": "GET", "path": "/", "router": "router", "middlewares": ["listUsers"], "line": 6 }
  ],
  "uses": []
}
```

**Checkpoint:** six routes are listed, and the second one has `requireAuth` in `middlewares`.

---

## 6. Resolve router mounts into full paths

Create `src/resolver.js`.

### 6.1 The model

Instead of treating a file as one unit, track a **node = `(file, routerName)`**. Why: one file can hold an app and several routers, and one router can be mounted at multiple prefixes.

Resolution is a depth-first walk:

```text
(app.js, app)  ── use('/api/users') ──▶  (users.js, router)
                     prefix /api/users        routes: GET /:id
                                              full:  GET /api/users/:id
```

Auth is inherited down the same walk: if a mount is wrapped in `requireAuth`, everything below it is marked protected.

### 6.2 The resolver

```js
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
```

### 6.3 Why the tricky parts exist

- **Path normalisation is not optional on Windows.** `fast-glob` returns `C:/project/src/app.js`, while `path.resolve()` returns `C:\project\src\app.js`. If Map keys use different forms, every mount silently resolves to nothing. Normalising to forward slashes fixes it everywhere and keeps display paths consistent.
- **`looksLikeRouter`** prevents `app.use(requireAuth)` from being mistaken for a mount of a file called `requireAuth`. Unresolvable `use()` calls are treated as middleware on that router.
- **`chain` guard.** `a.use(b); b.use(a);` is a valid-looking cycle. The visited chain stops infinite recursion, and mounting the same router at two different prefixes still works because the guard is per path, not global.
- **`entryRouter`** handles files with several routers by picking the declared one (or the single route owner). This is a heuristic; unusual factories that return routers are listed as a limitation.
- **Fallback roots** mean a project without a detectable `const app = express()` still produces output instead of an empty report.

### 6.4 Inspect the resolved routes

Create `scripts/inspect-routes.js`:

```js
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
```

Run:

```bash
node scripts/inspect-routes.js test/fixtures/basic-app
```

Expected:

```text
GET     /  open
GET     /health  open
GET     /api/users  open
POST    /api/users  auth
GET     /api/users/:id  auth
PATCH   /api/users/:id  auth
DELETE  /api/users/:id  open
GET     /api/users/:userId  open
```

The prefixes are resolved. `requireAuth` on the route protects the right methods. `DELETE` is correctly open. This is the moment the project starts to feel real.

Add a second fixture to exercise nested mounts, mount-level auth, and route chains.

`test/fixtures/nested-app/src/app.js`:

```js
import express from 'express';
import { requireAuth } from './middleware/auth.js';
import adminRouter from './admin.js';

const app = express();

app.use(express.json());
app.use('/admin', requireAuth, adminRouter);

app.get('/api/orders', requireAuth, listOrders);
app.post('/api/orders', createOrder);
app.route('/api/orders/:id').get(requireAuth, getOrder).delete(requireAuth, deleteOrder);

export default app;
```

`test/fixtures/nested-app/src/admin.js`:

```js
import { Router } from 'express';

const router = Router();

router.get('/stats', stats);

export default router;
```

`test/fixtures/nested-app/src/middleware/auth.js` is the same file as in `basic-app`.

**Checkpoint:** `node scripts/inspect-routes.js test/fixtures/nested-app` includes `GET /admin/stats` marked `auth`.

---

## 7. Analyse duplicates and security hints

Create `src/analyzer.js`. The resolver produces paths; the analyser turns them into findings.

```js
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
```

Why the rules are shaped this way:

- **Shape collisions matter more than exact duplicates.** `/:id` and `/:userId` are different strings but the same Express route. The first registration wins and the second is dead code — exactly the kind of bug this tool should catch.
- **Only sensitive endpoints warn by default.** Warning on every unprotected `GET /` would bury the signal. `warnOnGet: true` is available for strict audits.
- **`publicRoutes` is an allow-list, not a suppression list.** It is reported in the output (🌐) so the decision is visible.
- **Severity is part of the contract.** `--fail-on error` only breaks on real duplicates; `--fail-on warning` also breaks on unprotected routes.
- **`UNREACHABLE_ROUTE` is `info`.** Static analysis cannot see every dynamic mounting style, so it should not fail a build.

---

## 8. Render table, JSON, Markdown, Mermaid

Create `src/reporters.js`. All rendering is pure: result in, string out. That makes snapshot testing trivial and keeps the CLI thin.

```js
import { Chalk } from 'chalk';

const METHOD_COLORS = {
  GET: 'cyan',
  POST: 'green',
  PUT: 'yellow',
  PATCH: 'magenta',
  DELETE: 'red',
  HEAD: 'gray',
  OPTIONS: 'gray',
  ALL: 'white',
};

const SEVERITY_ICON = { error: '✖', warning: '⚠', info: 'ℹ' };

function methodLabel(chalk, method) {
  return chalk[METHOD_COLORS[method] ?? 'white'](method.padEnd(7));
}

function routeTarget(warning) {
  return warning.route ? `${warning.route.method} ${warning.route.path}` : warning.code;
}

export function renderTable(result, { color = true, verbose = false } = {}) {
  const chalk = new Chalk({ level: color ? 1 : 0 });
  const lines = [chalk.bold('ROUTESCOPE ANALYSIS'), ''];

  for (const route of result.routes) {
    let line = `${methodLabel(chalk, route.method)} ${route.path}`;
    if (verbose) line += chalk.dim(`  ${route.file}:${route.line}`);
    if (!route.protected && !route.public) line += chalk.yellow('  [unprotected]');
    lines.push(line);
  }
  if (!result.routes.length) lines.push(chalk.dim('No routes found.'));

  if (result.parseErrors.length) {
    lines.push('', chalk.bold('Parse errors:'));
    for (const error of result.parseErrors) {
      lines.push(`${chalk.red('✖')} ${error.file}`, `  ${error.message}`);
    }
  }

  lines.push(
    '',
    chalk.bold(`Total Routes: ${result.summary.totalRoutes}`),
    chalk.dim(
      `Files: ${result.summary.files} · Protected: ${result.summary.protectedRoutes} · ` +
        `Unprotected: ${result.summary.unprotectedRoutes} · Duplicates: ${result.summary.duplicates}`,
    ),
  );

  if (result.warnings.length) {
    lines.push('', chalk.bold('Warnings:'));
    for (const warning of result.warnings) {
      const color =
        warning.severity === 'error' ? 'red' : warning.severity === 'info' ? 'blue' : 'yellow';
      lines.push(`${chalk[color](SEVERITY_ICON[warning.severity])} ${routeTarget(warning)}`);
      lines.push(`  ${warning.message}`);
      const locations = warning.locations ?? (warning.route ? [warning.route] : []);
      for (const location of locations) {
        lines.push(chalk.dim(`  at ${location.file}:${location.line}`));
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|');
}

export function renderMarkdown(result) {
  const lines = [
    '# API Routes',
    '',
    `> Generated by [RouteScope](https://github.com/your-username/routescope) on ${new Date(result.generatedAt).toUTCString()}`,
    '',
    `**${result.summary.totalRoutes} routes** across **${result.summary.files} files** — ` +
      `${result.summary.protectedRoutes} protected, ${result.summary.unprotectedRoutes} unprotected.`,
    '',
    '| Method | Path | Auth | Source |',
    '| --- | --- | --- | --- |',
  ];

  for (const route of result.routes) {
    const auth = route.protected ? '🔒' : route.public ? '🌐' : '⚠️';
    lines.push(
      `| ${route.method} | \`${escapeCell(route.path)}\` | ${auth} | \`${route.file}:${route.line}\` |`,
    );
  }

  lines.push('', '## Summary', '');
  for (const [method, count] of Object.entries(result.summary.byMethod)) {
    lines.push(`- **${method}**: ${count}`);
  }

  if (result.warnings.length) {
    lines.push('', '## Warnings', '');
    for (const warning of result.warnings) {
      const icon = warning.severity === 'error' ? '❌' : warning.severity === 'info' ? 'ℹ️' : '⚠️';
      lines.push(`- ${icon} **${routeTarget(warning)}** — ${warning.message}`);
      const locations = warning.locations ?? (warning.route ? [warning.route] : []);
      for (const location of locations) {
        lines.push(`  - \`${location.file}:${location.line}\``);
      }
    }
  }

  if (result.parseErrors.length) {
    lines.push('', '## Parse errors', '');
    for (const error of result.parseErrors) {
      lines.push(`- **${error.file}** — ${error.message}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

export function renderMermaid(result) {
  const lines = ['flowchart LR'];
  const fileIds = new Map();

  const fileId = (file) => {
    if (!fileIds.has(file)) {
      const id = `f_${fileIds.size}`;
      fileIds.set(file, id);
      lines.push(`  ${id}["${file}"]`);
    }
    return fileIds.get(file);
  };

  result.routes.forEach((route, index) => {
    const id = `r${index}`;
    const label = `${route.method} ${route.path}`.replace(/"/g, "'");
    lines.push(`  ${id}["${label}"]`);
    lines.push(`  ${fileId(route.file)} --> ${id}`);
  });

  return `${lines.join('\n')}\n`;
}

export function renderJson(result) {
  return `${JSON.stringify(result, null, 2)}\n`;
}

const FORMATS = {
  table: renderTable,
  markdown: renderMarkdown,
  md: renderMarkdown,
  json: renderJson,
  mermaid: renderMermaid,
};

export function renderReport(result, { format = 'table', color = true, verbose = false } = {}) {
  const renderer = FORMATS[format];
  if (!renderer) {
    throw new Error(`Unknown format "${format}". Use one of: ${Object.keys(FORMATS).join(', ')}`);
  }
  return renderer(result, { color, verbose });
}
```

Implementation notes:

- **`new Chalk({ level })`** is how `--no-color` works without mutating global state. Level 1 forces basic colors; level 0 disables them.
- **JSON is the raw result object.** No custom serialiser needed because the pipeline never leaks `Map`/`Set` instances into the result.
- **Mermaid** emits `file --> route` edges, which GitHub renders as a graph of where routes live. It is intentionally simple; subgraphs per folder are a nice upgrade.
- **Markdown escapes `|`** in paths so a path containing a pipe cannot break the table.

---

## 9. Wire the pipeline together

### 9.1 `src/scanner.js`

```js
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
```

Why `Promise.allSettled` instead of `Promise.all`: one experimental-syntax file should not kill the entire report. The failure is collected and shown under "Parse errors".

### 9.2 `src/index.js`

```js
export { scanProject } from './scanner.js';
export { loadConfig, defaultConfig, buildAuthMatcher } from './config.js';
export { parseFile, walk } from './parser.js';
export { resolveRoutes } from './resolver.js';
export { analyze } from './analyzer.js';
export { renderReport } from './reporters.js';
```

**Checkpoint:**

```bash
node -e "import('./src/index.js').then(async ({ scanProject }) => { const r = await scanProject({ cwd: 'test/fixtures/basic-app' }); console.log(r.summary); })"
```

Expected summary:

```text
{
  files: 4,
  totalRoutes: 8,
  uniqueRoutes: 8,
  protectedRoutes: 3,
  unprotectedRoutes: 4,
  byMethod: { GET: 5, POST: 1, PATCH: 1, DELETE: 1 },
  duplicates: 1,
  warnings: { error: 0, warning: 2, info: 0 }
}
```

---

## 10. Build the CLI

### 10.1 The executable

`bin/routescope.js`:

```js
#!/usr/bin/env node
import { run } from '../src/cli.js';

run().catch((error) => {
  console.error(error);
  process.exitCode = 2;
});
```

The shebang must be the first line, with no leading whitespace. On macOS/Linux, make it executable once:

```bash
chmod +x bin/routescope.js
```

Git records the executable bit, so contributors and npm users get it automatically.

### 10.2 The command layer

`src/cli.js`:

```js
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
```

Details that matter in real usage:

- **`options.color` is `false` when `--no-color` is passed.** Commander turns negated flags into the boolean `color`, which is exactly what the reporter expects.
- **Reports go to stdout; the spinner and errors go to stderr.** `routescope scan --format json > routes.json` therefore produces valid JSON even while the spinner is running.
- **`isSilent: options.quiet`** is required because Ora's fallback for non-interactive terminals prints a `- text` line even when `isEnabled` is false. `--quiet` should be genuinely silent in scripts.
- **Exit code 2** distinguishes "the tool failed" from "the tool found problems" (1). CI can treat those differently.
- **`spinner.stop()` before printing** keeps the report from being overwritten by spinner frames.

### 10.3 Link and run

```bash
npm link
routescope scan test/fixtures/basic-app
```

If you would rather not use a global link:

```bash
node bin/routescope.js scan test/fixtures/basic-app
```

Expected output (colors removed):

```text
ROUTESCOPE ANALYSIS

GET     /  [unprotected]
GET     /api/users  [unprotected]
POST    /api/users
GET     /api/users/:id
PATCH   /api/users/:id
DELETE  /api/users/:id  [unprotected]
GET     /api/users/:userId  [unprotected]
GET     /health

Total Routes: 8
Files: 4 · Protected: 3 · Unprotected: 4 · Duplicates: 1

Warnings:
⚠ GET /api/users/:id
  GET /api/users/:id collides with 1 other route(s) of the same shape
  at src/routes/users.js:8
  at src/routes/users.js:11
⚠ DELETE /api/users/:id
  No recognized authentication middleware
  at src/routes/users.js:10
```

Try the other modes:

```bash
routescope scan --format markdown --output docs/API.md
routescope scan --format json > routes.json
routescope scan --format mermaid --output docs/api-architecture.mmd
routescope scan --verbose
routescope scan --fail-on warning; echo $?   # bash: 1
```

> On PowerShell, avoid `>` for JSON output: Windows PowerShell writes UTF-16 by default. Use `--output routes.json` or `| Out-File -Encoding utf8 routes.json`.

The generated Mermaid file starts like this and renders directly on GitHub:

```mermaid
flowchart LR
  r0["GET /"]
  f_0["src/app.js"]
  f_0 --> r0
```

---

## 11. Write the test suite

Create `test/scan.test.js`:

```js
import { describe, expect, it } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFile, scanProject } from '../src/index.js';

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
});
```

Run:

```bash
npm test
```

```text
 ✓ test/scan.test.js (6 tests) 45ms

 Test Files  1 passed (1)
      Tests  6 passed (6)
```

Why these tests:

| Test | Regression it prevents |
| --- | --- |
| `parseFile` router/routes | A walker change silently dropping call expressions |
| route chains | `app.route()` parsing breaking while normal routes still pass |
| full path resolution | The exact failure that makes the tool useless — losing mount prefixes |
| duplicate shapes | The analyzer accidentally deduplicating or over-grouping |
| mount-level auth | Auth inheritance being lost for nested routers |
| public routes | The allow-list silently becoming a no-op |

Add coverage:

```bash
npm run coverage
```

You will see `cli.js` at 0% because it is only exercised through the binary. That is expected; add a CLI integration test later with `execFile` if you want it covered (inside a test file that already imports `test`/`expect`):

```js
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const { stdout } = await exec(
  process.execPath,
  ['bin/routescope.js', 'scan', 'test/fixtures/basic-app', '--quiet'],
  { cwd: process.cwd() },
);
expect(stdout).toContain('ROUTESCOPE ANALYSIS');
```

A snapshot test is also a good fit for the Markdown reporter:

```js
import { renderReport, scanProject } from '../src/index.js';

it('renders stable markdown', async () => {
  const result = await scanProject({ cwd: fixture('basic-app') });
  result.generatedAt = '2026-01-01T00:00:00.000Z';
  expect(renderReport(result, { format: 'markdown' })).toMatchSnapshot();
});
```

> Snapshots include `generatedAt`, which changes on every run, so normalise it before rendering.

---

## 12. Lint, format, and scripts

```bash
npm run lint
npm run format:check
npm test
```

If lint fails, the most likely cause in this codebase is an unused variable. ESLint's `no-unused-vars` caught one during development (a destructured loop variable that was never read). Fix by using the value or iterating `.values()`.

To auto-fix and format:

```bash
npm run lint:fix
npm run format
```

Useful scripts summary:

| Script | Purpose |
| --- | --- |
| `npm run scan` | Run the CLI against the bundled fixtures |
| `npm test` | Unit + integration tests (Vitest) |
| `npm run coverage` | Coverage report in `coverage/` |
| `npm run lint` | ESLint flat config |
| `npm run format` | Prettier write |
| `npm run format:check` | Prettier check (CI) |

**Checkpoint:** all three commands pass and `git status` shows no unexpected changes.

---

## 13. Continuous integration

Create `.github/workflows/ci.yml`:

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  test:
    name: Node ${{ matrix.node }}
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        node: [20, 22, 24]

    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: ${{ matrix.node }}
          cache: npm

      - run: npm ci

      - run: npm run lint

      - run: npm run format:check

      - run: npm run coverage

      - name: Upload coverage
        if: matrix.node == 22
        uses: actions/upload-artifact@v4
        with:
          name: coverage
          path: coverage/
          retention-days: 7
```

Commit `package-lock.json`; `npm ci` requires it.

The matrix is not decoration: Commander and Ora both depend on Node APIs that have changed across majors. Testing 20/22/24 catches an accidental Node-22-only feature before users do.

Optionally add a smoke job that runs the built CLI against a fixture:

```yaml
      - name: Smoke test the CLI
        run: node bin/routescope.js scan test/fixtures/basic-app --quiet --no-color
```

---

## 14. Release and publish

### 14.1 Check the name

`routescope` was unclaimed on npm when this guide was written, but verify:

```bash
npm view routescope version
```

A `404` means the name is free. If it is taken, publish under a scope:

```bash
npm pkg set name=@your-username/routescope
npm pkg set publishConfig.access=public
```

### 14.2 Inspect the tarball

```bash
npm pack --dry-run
```

Confirm the output only contains `bin/`, `src/`, `README.md`, `LICENSE`, and `package.json`. If tests or fixtures appear, fix the `files` array. This step is the difference between a professional package and a 4 MB accidental upload.

### 14.3 Publish manually once

```bash
npm login
npm publish --access public
```

Then verify from a different directory:

```bash
npx routescope@latest scan ./some-express-app
```

### 14.4 Automate releases

Create `.github/workflows/release.yml`:

```yaml
name: Release

on:
  push:
    tags:
      - 'v*'

permissions:
  contents: read
  id-token: write

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          registry-url: https://registry.npmjs.org
          cache: npm

      - run: npm ci
      - run: npm test
      - run: npm publish --provenance --access public
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

Setup:

1. Create a granular **Automation** token on npmjs.com (read + publish, scoped to the package).
2. Add it to the repository as the `NPM_TOKEN` secret.
3. Bump and tag:

```bash
npm version patch        # or minor / major
git push --follow-tags
```

`--provenance` attaches a signed build attestation linking the published tarball to the GitHub Actions run. It requires `id-token: write` (already set) and a public repository.

Never commit the token. Never put it in `package.json`.

---

## 15. Optional extensions

These are deliberately outside the core build, in rough order of value.

### 15.1 `routescope init`

Generates a config file so users do not have to memorise the schema.

```js
program
  .command('init')
  .description('Create a routescope.config.js file')
  .action(async () => {
    const target = resolve('routescope.config.js');
    if (existsSync(target)) {
      console.error('routescope.config.js already exists');
      process.exitCode = 1;
      return;
    }
    await writeFile(
      target,
      "export default {\n  include: ['src/**/*.{js,mjs,cjs}'],\n  publicRoutes: ['/health'],\n};\n",
      'utf8',
    );
    console.log('Created routescope.config.js');
  });
```

Add `existsSync` to the `node:fs` import. If the target project is CommonJS, write `routescope.config.mjs` instead.

### 15.2 TypeScript support

Acorn parses JavaScript only. The cleanest upgrade is the `acorn-typescript` plugin (check its README for the current API):

```bash
npm install acorn-typescript
```

```js
import { Parser } from 'acorn';
import { tsPlugin } from 'acorn-typescript';

const TsParser = Parser.extend(tsPlugin());

TsParser.parse(source, {
  ecmaVersion: 'latest',
  sourceType: 'module',
  locations: true,
});
```

Keep it optional: detect `.ts`/`.tsx` extensions, load the plugin lazily, and emit a friendly parse error if it is not installed. Do not add it to `dependencies` unless TypeScript is a first-class supported target.

### 15.3 Snapshot the Markdown output

Documentation drift is a real bug. A committed snapshot of `docs/API.md` for a fixture makes changes visible in pull requests.

### 15.4 `routescope diff`

Scan two git refs and compare `(method, path)` sets. This is the most requested feature for API reviews:

```text
+ POST /api/invoices
- DELETE /api/users/:id   (removed — breaking)
```

Implementation outline: `git worktree add` each ref to a temp directory, run `scanProject` on both, diff the key sets.

### 15.5 SARIF for GitHub code scanning

Map `UNPROTECTED_ROUTE` / `DUPLICATE_ROUTE` warnings to SARIF results with `file` and `line`. Upload with `github/codeql-action/upload-sarif`. This puts findings directly on the PR diff.

### 15.6 OpenAPI skeleton

Generate paths and methods with empty `responses` blocks, then let the team fill in schemas. RouteScope already knows the hard part: the real mounted paths.

---

## 16. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Total Routes: 0` | Include glob does not match your source, or routes are not in `src/` | Set `include` in the config or pass `--include "app/**/*.js"` |
| Every path is `/` or `/:id` | Mounts are not resolving | Check that the router is imported with a relative specifier and that the file exports a router; run `scripts/inspect-routes.js` |
| Routes appear twice | Two app entry points both mount the same router | Expected: RouteScope reports every reachable registration. Use `--entry` to scan one app |
| Wrong prefix (`/users` instead of `/api/users`) | Mount uses a computed target or a factory (`app.use('/api', buildRouter())`) | Use an explicit router variable; dynamic mounts are a documented limitation |
| Extra `[unprotected]` warnings | Custom middleware names do not match the heuristic | Add names to `authPatterns`, or add the path to `publicRoutes` |
| `Cannot find module .../routescope.config.js` | Config is CommonJS syntax in a non-module project | Rename it to `routescope.config.mjs` |
| Colors leak into a piped file | ANSI is enabled | Pass `--no-color` or set `NO_COLOR=1` |
| Spinner text in logs | Ora's non-TTY fallback | Pass `--quiet` |
| `EACCES` when linking | Restricted npm prefix | Use `npx .` / `node bin/routescope.js`, or fix the npm prefix |
| `npm publish` 403 | Name taken, not logged in, or scoped package without `--access public` | Rename/scoped name, `npm login`, add `publishConfig.access` |
| Published tarball is huge | Missing `files` allow-list | `npm pack --dry-run`, then fix `files` |

Windows-specific note: if you remove `normalizePath` from the resolver to "simplify" it, mounts silently stop resolving. `fast-glob` and `path.resolve` disagree about separators. Keep the normalisation.

---

## 17. Pre-publish checklist

- [ ] `npm test` passes
- [ ] `npm run lint` passes
- [ ] `npm run format:check` passes
- [ ] `node bin/routescope.js scan test/fixtures/basic-app` produces the expected 8 routes
- [ ] `npm pack --dry-run` contains only `bin/`, `src/`, `README.md`, `LICENSE`, `package.json`
- [ ] README examples match real output
- [ ] `engines.node` matches reality
- [ ] `files` excludes tests and fixtures
- [ ] `bin/routescope.js` has a shebang and executable bit
- [ ] Version bumped (`npm version patch`)
- [ ] Git tag pushed
- [ ] `NPM_TOKEN` is a repository secret, never committed
- [ ] `npx routescope@latest scan .` works from a clean directory

---

## What to say about this project

If you use RouteScope in a portfolio or interview, lead with the hard part, not the CLI:

> "It's a static analyser for Express apps. The interesting problem is resolving the router mount graph: `app.use('/api/users', usersRouter)` means routes defined in another file need their prefixes composed. I built a small compiler pipeline with Acorn, a mount resolver with cycle protection, and heuristic auth propagation. It has four output formats and runs as both a CLI and a library."

Then show the before/after: a route table with real nested paths, one duplicate-shape warning, and one unprotected DELETE. That demonstrates parsing, graph resolution, and product thinking in under a minute.

---

Built with Acorn, Commander, Chalk, Ora, and Fast-glob. MIT licensed.

