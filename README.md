# RouteScope

Discover, document and audit **Express** API routes from your terminal.

RouteScope statically analyses a JavaScript Express codebase, resolves nested router
mounts into their real, fully-qualified paths, and reports duplicate routes,
potentially unprotected endpoints, and routers it could not link to an app entry
point. Output is available as a terminal table, JSON, Markdown, or a Mermaid
diagram.

```text
$ routescope scan ./my-express-app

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

## Why

Finding `app.get(...)` is easy. Understanding that

```js
// src/app.js
app.use('/api/users', usersRouter);

// src/routes/users.js
router.get('/:id', requireAuth, getUser);
```

exposes `GET /api/users/:id` — not `GET /:id` — is the hard part. RouteScope
builds a small mount graph, joins prefixes, and propagates authentication
middleware down the graph.

## Install

```bash
npm install --save-dev routescope
# or run it without installing
npx routescope scan .
```

Requires Node.js 20 or newer.

## Usage

```bash
routescope scan [dir] [options]
```

| Option                  | Description                                                           |
| ----------------------- | --------------------------------------------------------------------- |
| `-f, --format <format>` | `table` (default), `json`, `markdown` / `md`, `mermaid`               |
| `-o, --output <file>`   | Write the report to a file instead of stdout                          |
| `--include <glob>`      | Additional glob of files to scan (repeatable)                         |
| `--ignore <glob>`       | Glob of files to ignore (repeatable)                                  |
| `--entry <file>`        | Scan a single entry file                                              |
| `-c, --config <file>`   | Path to a config file                                                 |
| `--fail-on <level>`     | Exit with code 1 on `warning` or `error` findings (`none` by default) |
| `--no-color`            | Disable coloured output                                               |
| `--verbose`             | Show file and line for every route                                    |
| `--quiet`               | Suppress the spinner                                                  |

Examples:

```bash
# A shareable route table in a Markdown doc
routescope scan --format markdown --output docs/API.md

# A diagram GitHub renders natively
routescope scan --format mermaid --output docs/api-architecture.mmd

# Machine-readable output
routescope scan --format json --output routes.json

# Use findings in CI
routescope scan --fail-on warning
```

Reports go to **stdout**; the spinner and errors go to **stderr**, so
`routescope scan --format json > routes.json` always produces valid JSON.

### Exit codes

| Code | Meaning                                                          |
| ---- | ---------------------------------------------------------------- |
| `0`  | Scan completed, no findings at or above the `--fail-on` level    |
| `1`  | Findings at or above the `--fail-on` level                       |
| `2`  | The tool itself failed (parse error, bad config, unknown format) |

## Configuration

Create `routescope.config.js` (or `.mjs` in a CommonJS project) at the project
root. Every field is optional.

```js
export default {
  include: ['src/**/*.{js,mjs,cjs}'],
  ignore: ['**/node_modules/**', '**/*.test.js'],
  entry: null,
  authPatterns: ['^ensureTenant$'],
  publicRoutes: ['/health', '/auth/login', '/webhooks/*'],
  warnOnGet: false,
};
```

| Field          | Default                                              | Purpose                                                 |
| -------------- | ---------------------------------------------------- | ------------------------------------------------------- |
| `include`      | `['**/*.{js,mjs,cjs}']`                              | Glob(s) of files to parse                               |
| `ignore`       | node_modules, dist, build, coverage, tests, fixtures | Globs to skip                                           |
| `entry`        | `null`                                               | Analyse only one entry file                             |
| `authPatterns` | `[]`                                                 | Extra regular expressions that identify auth middleware |
| `publicRoutes` | `/health`, `/auth/login`, …                          | Intentionally public paths (`*` suffix supported)       |
| `warnOnGet`    | `false`                                              | Also flag unprotected GET routes                        |

## What gets reported

- **Fully-qualified paths** — nested mounts are composed (`/api` + `/users` + `/:id`).
- **Duplicate routes** — `DUPLICATE_ROUTE` (error) for the same method + path
  registered twice, and `DUPLICATE_ROUTE_SHAPE` (warning) for collisions such as
  `/:id` vs `/:userId`, where Express keeps only the first handler.
- **Unprotected endpoints** — write methods and sensitive paths (`/admin`,
  `/internal`, `/private`, `/manage`) without recognised auth middleware.
- **Unreachable routes** — info-level findings for routers that no entry point
  mounts.
- **Parse errors** — one unparsable file does not abort the scan.

## Library usage

```js
import { scanProject, renderReport } from 'routescope';

const result = await scanProject({ cwd: './my-app' });
console.log(result.summary.totalRoutes);
console.log(renderReport(result, { format: 'markdown' }));
```

`result` contains `routes`, `warnings`, `duplicates`, `parseErrors`, and a
`summary` with per-method counts.

## How it works

```text
discover → parse → resolve → analyse → render
fast-glob  acorn   mount graph  warnings  reporters
```

| Module             | Responsibility                                          |
| ------------------ | ------------------------------------------------------- |
| `src/config.js`    | Defaults, config loading, auth-name matcher             |
| `src/parser.js`    | One file → routes, `use()` calls, imports, router names |
| `src/resolver.js`  | Mount graph → fully-qualified routes + inherited auth   |
| `src/analyzer.js`  | Duplicates, unprotected routes, summary                 |
| `src/reporters.js` | Result → table / JSON / Markdown / Mermaid              |
| `src/scanner.js`   | Orchestrates the pipeline                               |
| `src/cli.js`       | Commander + Ora + file output                           |

## Heuristics and limitations

- Authentication detection is **heuristic**. It recognises names like
  `requireAuth`, `ensureLoggedIn`, `verifyJwt`, `passport.authenticate`, and
  `apiKey`, and can be extended with `authPatterns`. Always review findings.
- Only static string paths are reported. Computed paths such as
  `'/users/' + id` are ignored rather than guessed.
- Dynamic mounts (`app.use('/api', buildRouter())`) and router factories are not
  resolved. Assign the router to a variable and export it for best results.
- Files with several routers use the declared router (or the single route owner)
  as the entry router. Unusual factory patterns are reported as unreachable.
- Route arrays and `app.use('/x', router1, router2)` chains are not expanded.
- TypeScript is not parsed out of the box; point `include` at compiled JavaScript.

## Development

```bash
npm install
npm test              # Vitest
npm run coverage      # V8 coverage
npm run lint          # ESLint flat config
npm run format        # Prettier write
npm run format:check  # Prettier check (CI)
npm run scan          # Run the CLI against the bundled fixtures
```

Inspection helpers:

```bash
node scripts/inspect-parser.js test/fixtures/basic-app/src/routes/users.js
node scripts/inspect-routes.js test/fixtures/basic-app
```

The GitHub Actions workflows run lint, format check, and coverage on Node 20, 22,
and 24, and publish tagged releases with npm provenance.

## License

MIT
