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
