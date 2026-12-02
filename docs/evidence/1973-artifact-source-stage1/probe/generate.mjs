// #1973 段1：既存ツールで事実を取り出し、薄い投影でMarkdownの表とMermaidへ出す。
// 使い方: node generate.mjs <workdir> <outdir>
// workdirは書き戻したfixture（node_modulesを含む）。技術を検出し、選ばれた生成器だけを動かす。
// 生成物は一時directoryへ書き、全て成功したときだけoutdirを置き換える（失敗時はoutdirを変えない）。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { discover } from './discover.mjs';

const TERRAFORM = process.env.TERRAFORM_BIN ?? 'terraform';
const SQLITE = process.env.SQLITE_BIN ?? 'sqlite3';

function run(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

const cell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
function table(headers, rows) {
  return [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`)].join('\n');
}
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byColumns = (a, b) => {
  for (let i = 0; i < a.length; i += 1) {
    const order = compare(String(a[i]), String(b[i]));
    if (order !== 0) return order;
  }
  return 0;
};
const header = (title, source) => `# ${title}\n\nこのfileは生成物。手で編集しない。生成元：${source}。\n`;

// ---------- F1：画面と遷移 ----------

function normalizePath(raw) {
  let value = raw.replace(/\$([A-Za-z0-9_]+)/g, ':$1');
  if (value.length > 1) value = value.replace(/\/+$/, '');
  return value === '' ? '/' : value;
}

function tanstackRoutes(workdir, ts) {
  const file = path.join(workdir, 'src/routeTree.gen.ts');
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const imports = new Map();
  const constToImport = new Map();
  const entries = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
      for (const element of node.importClause.namedBindings.elements) {
        imports.set(element.name.text, node.moduleSpecifier.text);
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer)) {
      const callee = node.initializer.expression;
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'update' && ts.isIdentifier(callee.expression)) {
        constToImport.set(node.name.text, callee.expression.text);
      }
    }
    if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name) && node.name.text === '@tanstack/react-router') {
      node.body?.forEachChild((statement) => {
        if (!ts.isInterfaceDeclaration(statement) || statement.name.text !== 'FileRoutesByPath') return;
        for (const member of statement.members) {
          if (!ts.isPropertySignature(member) || !member.type || !ts.isTypeLiteralNode(member.type)) continue;
          const fields = {};
          for (const field of member.type.members) {
            if (!ts.isPropertySignature(field) || !field.type) continue;
            const name = field.name.getText(source);
            if (ts.isLiteralTypeNode(field.type) && ts.isStringLiteral(field.type.literal)) fields[name] = field.type.literal.text;
            else if (ts.isTypeQueryNode(field.type)) fields[name] = field.type.exprName.getText(source);
          }
          entries.push(fields);
        }
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  const fileOf = (importName) => {
    const specifier = imports.get(importName);
    if (!specifier) throw new Error(`routeTree.gen.tsのimportが無い: ${importName}`);
    const base = path.join('src', specifier.replace(/^\.\//, ''));
    for (const extension of ['.tsx', '.ts', '.jsx', '.js']) {
      if (fs.existsSync(path.join(workdir, base + extension))) return base + extension;
    }
    throw new Error(`route fileが無い: ${base}`);
  };
  const routes = [{ id: '__root__', file: fileOf('rootRouteImport'), path: null, parent: null }];
  const idByImport = new Map([['rootRouteImport', '__root__']]);
  for (const entry of entries) idByImport.set(entry.preLoaderRoute, entry.id);
  for (const entry of entries) {
    const parentImport = entry.parentRoute === 'rootRouteImport' ? 'rootRouteImport' : constToImport.get(entry.parentRoute);
    routes.push({ id: entry.id, file: fileOf(entry.preLoaderRoute), path: normalizePath(entry.fullPath), parent: idByImport.get(parentImport) ?? null });
  }
  return finishRoutes(routes);
}

function reactRouterRoutes(workdir) {
  const json = run(path.join(workdir, 'node_modules/.bin/react-router'), ['routes', '--json'], workdir);
  const tree = JSON.parse(json);
  const routes = [];
  const walk = (node, parent, parentPath) => {
    const own = node.path ?? '';
    const joined = own === '' ? parentPath : `${parentPath.replace(/\/$/, '')}/${own}`;
    routes.push({ id: node.id, file: path.join('app', node.file), path: normalizePath(joined || '/'), parent });
    for (const child of node.children ?? []) walk(child, node.id, joined || '/');
  };
  for (const node of tree) walk(node, null, '/');
  return { ...finishRoutes(routes), toolOutput: json };
}

function finishRoutes(routes) {
  const parents = new Set(routes.map((route) => route.parent).filter(Boolean));
  for (const route of routes) route.screen = !parents.has(route.id) && route.path !== null;
  return { routes };
}

function matchPattern(target, patterns) {
  // targetの各segmentは文字列か、実行時の値（null）。nullはparameterのsegmentにだけ一致させる。
  const candidates = patterns.filter((pattern) => {
    const segments = pattern === '/' ? [] : pattern.slice(1).split('/');
    if (segments.length !== target.length) return false;
    return segments.every((segment, i) => (segment.startsWith(':') ? true : target[i] !== null && target[i] === segment));
  });
  if (candidates.length <= 1) return candidates[0] ?? null;
  const exact = candidates.filter((pattern) => {
    const segments = pattern === '/' ? [] : pattern.slice(1).split('/');
    return segments.every((segment, i) => target[i] === null || !segment.startsWith(':'));
  });
  return exact.length === 1 ? exact[0] : null;
}

function resolveTarget(raw, patterns) {
  if (/^(https?:)?\/\//.test(raw) || /^[a-z]+:/.test(raw)) return { kind: 'external', target: raw };
  const cleaned = normalizePath(raw.replace(/[?#].*$/, ''));
  if (patterns.includes(cleaned)) return { kind: 'static', target: cleaned };
  const segments = cleaned === '/' ? [] : cleaned.slice(1).split('/');
  const matched = matchPattern(segments, patterns);
  return matched ? { kind: 'static', target: matched } : { kind: 'unresolved', reason: 'routeに一致しない' };
}

function extractTransitions(workdir, routes, ts) {
  const patterns = routes.filter((route) => route.screen).map((route) => route.path);
  const result = { static: [], unresolved: [], external: [] };
  for (const route of routes) {
    const from = route.screen ? route.path : `layout:${route.file}`;
    const text = fs.readFileSync(path.join(workdir, route.file), 'utf8');
    const source = ts.createSourceFile(route.file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const navigators = new Set();
    const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const record = (kind, expression, anchor) => {
      const evidence = `${route.file}:${lineOf(anchor)}`;
      const value = staticValue(expression);
      if (value === null) {
        result.unresolved.push({ from, kind, expression: expression ? expression.getText(source) : '(引数なし)', evidence });
        return;
      }
      const resolved = resolveTarget(value.text, patterns, value.segments);
      if (value.segments) {
        const matched = matchPattern(value.segments, patterns);
        if (matched) result.static.push({ from, to: matched, kind, evidence });
        else result.unresolved.push({ from, kind, expression: expression.getText(source), evidence });
        return;
      }
      if (resolved.kind === 'static') result.static.push({ from, to: resolved.target, kind, evidence });
      else if (resolved.kind === 'external') result.external.push({ from, to: resolved.target, evidence });
      else result.unresolved.push({ from, kind, expression: expression.getText(source), evidence });
    };
    // 文字列の定数・href('<pattern>')・parameterだけを埋めるtemplate literalを静的な値とする。それ以外はnull。
    const staticValue = (expression) => {
      if (!expression) return null;
      let node = expression;
      while (ts.isParenthesizedExpression(node) || ts.isJsxExpression(node)) {
        node = node.expression;
        if (!node) return null;
      }
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { text: node.text };
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'href' && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        return { text: node.arguments[0].text };
      }
      if (ts.isTemplateExpression(node)) {
        let raw = node.head.text;
        const placeholders = [];
        for (const span of node.templateSpans) {
          placeholders.push(raw.length);
          raw += '\u0000' + span.literal.text;
        }
        if (!raw.startsWith('/')) return null;
        const segments = raw.slice(1).split('/').map((segment) => (segment === '\u0000' ? null : segment.includes('\u0000') ? undefined : segment));
        if (segments.includes(undefined)) return null;
        return { text: raw, segments };
      }
      if (ts.isObjectLiteralExpression(node)) {
        const to = node.properties.find((property) => ts.isPropertyAssignment(property) && property.name.getText(source) === 'to');
        return to ? staticValue(to.initializer) : null;
      }
      return null;
    };
    const visit = (node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression) && node.initializer.expression.text === 'useNavigate') {
        navigators.add(node.name.text);
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(source);
        const attribute = (name) => node.attributes.properties.find((property) => ts.isJsxAttribute(property) && property.name.getText(source) === name);
        if (tag === 'Link' || tag === 'NavLink' || tag === 'Navigate') {
          const to = attribute('to');
          if (to) record('link', to.initializer, to);
        } else if (tag === 'a') {
          const href = attribute('href');
          if (href) record('anchor', href.initializer, href);
        }
      }
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if (ts.isIdentifier(callee) && navigators.has(callee.text)) {
          const argument = node.arguments[0];
          if (argument && ts.isPrefixUnaryExpression(argument)) result.unresolved.push({ from, kind: 'navigate', expression: node.getText(source), evidence: `${route.file}:${lineOf(node)}` });
          else record('navigate', argument, node);
        } else if (ts.isIdentifier(callee) && callee.text === 'redirect') {
          record('redirect', node.arguments[0], node);
        } else if (ts.isPropertyAccessExpression(callee)) {
          const chain = callee.getText(source);
          if (/\.history\.(push|replace)$/.test(chain)) record('history', node.arguments[0], node);
          else if (/\.history\.(back|forward|go)$/.test(chain)) result.unresolved.push({ from, kind: 'history', expression: node.getText(source), evidence: `${route.file}:${lineOf(node)}` });
          else if (/(^|\.)location\.(assign|replace)$/.test(chain)) record('location', node.arguments[0], node);
        }
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && /(^|\.)location(\.href)?$/.test(node.left.getText(source))) {
        record('location', node.right, node);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return result;
}

function renderF1(routes, transitions, toolName) {
  const screens = routes.filter((route) => route.screen).map((route) => [route.path, route.id, route.file]).sort(byColumns);
  const others = routes.filter((route) => !route.screen).map((route) => [route.id, route.file]).sort(byColumns);
  const screensMd = `${header('画面一覧', `${toolName}のroute tree（葉のrouteを画面とする）`)}\n${table(['パス', 'route ID', '定義file'], screens)}\n\n## 画面でないroute（root・layout）\n\n${table(['route ID', '定義file'], others)}\n`;
  const staticRows = transitions.static.map((t) => [t.from, t.to, t.kind, t.evidence]).sort(byColumns);
  const unresolvedRows = transitions.unresolved.map((t) => [t.from, t.kind, t.expression, t.evidence]).sort(byColumns);
  const externalRows = transitions.external.map((t) => [t.from, t.to, t.evidence]).sort(byColumns);
  const nodes = [...new Set(transitions.static.flatMap((t) => [t.from, t.to]))].sort(compare);
  const idOf = new Map(nodes.map((node, i) => [node, `n${i}`]));
  const edges = [...new Set(transitions.static.map((t) => `${idOf.get(t.from)} --> ${idOf.get(t.to)}`))].sort(compare);
  const mermaid = ['```mermaid', 'flowchart LR', ...nodes.map((node) => `  ${idOf.get(node)}["${node.replace(/"/g, '#quot;')}"]`), ...edges.map((edge) => `  ${edge}`), '```'].join('\n');
  const transitionsMd = `${header('画面遷移', `route fileのTypeScript AST（${toolName}のroute treeと照合）`)}\n遷移元の\`layout:<file>\`は画面でないroute。静的に確定できない遷移は「未解決」に示し、存在しないとはみなさない。実行時の観測はしていない。\n\n## 静的に確定した遷移\n\n${table(['遷移元', '遷移先', '種類', '根拠'], staticRows)}\n\n## 未解決（遷移先が実行時に決まる）\n\n${table(['遷移元', '種類', '式', '根拠'], unresolvedRows)}\n\n## 外部への遷移\n\n${table(['遷移元', '遷移先', '根拠'], externalRows)}\n\n## 図（静的に確定した遷移）\n\n${mermaid}\n`;
  return { 'screens.md': screensMd, 'transitions.md': transitionsMd };
}

function generateTanstack(workdir) {
  run(path.join(workdir, 'node_modules/.bin/tsr'), ['generate'], workdir);
  const ts = createRequire(path.join(workdir, 'package.json'))('typescript');
  const { routes } = tanstackRoutes(workdir, ts);
  const transitions = extractTransitions(workdir, routes, ts);
  return { files: renderF1(routes, transitions, 'TanStack Router（tsr generate）'), tool: { 'routeTree.gen.ts': fs.readFileSync(path.join(workdir, 'src/routeTree.gen.ts'), 'utf8') } };
}

function generateReactRouter(workdir) {
  const ts = createRequire(path.join(workdir, 'package.json'))('typescript');
  const { routes, toolOutput } = reactRouterRoutes(workdir);
  const transitions = extractTransitions(workdir, routes, ts);
  return { files: renderF1(routes, transitions, 'React Router（react-router routes --json）'), tool: { 'routes.json': toolOutput } };
}

// ---------- F2：OpenAPI ----------

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

function generateOpenapi(workdir, specFile) {
  const require = createRequire(path.join(workdir, 'package.json'));
  const yaml = require('yaml');
  const document = yaml.parse(fs.readFileSync(path.join(workdir, specFile), 'utf8'));
  const rows = [];
  for (const [route, item] of Object.entries(document.paths ?? {})) {
    for (const method of METHODS) {
      const operation = item[method];
      if (!operation) continue;
      const security = operation.security ?? document.security ?? [];
      const auth = security.length === 0 ? 'なし' : security.map((requirement) => Object.keys(requirement).join('+') || 'なし').join(' または ');
      const success = Object.keys(operation.responses ?? {}).filter((code) => /^2/.test(code)).sort(compare).join(',');
      rows.push([method.toUpperCase(), route, operation.operationId ?? '', auth, success, operation.deprecated ? 'はい' : 'いいえ']);
    }
  }
  rows.sort((a, b) => compare(a[1], b[1]) || METHODS.indexOf(a[0].toLowerCase()) - METHODS.indexOf(b[0].toLowerCase()));
  const md = `${header('API操作一覧', `${specFile}の\`paths\`（\`webhooks\`は含めない）`)}\n${table(['メソッド', 'パス', 'operationId', '認証', '成功status', '非推奨'], rows)}\n`;
  run(path.join(workdir, 'node_modules/.bin/openapi-typescript'), [specFile, '-o', '.generated-api.d.ts'], workdir);
  const types = fs.readFileSync(path.join(workdir, '.generated-api.d.ts'), 'utf8');
  fs.rmSync(path.join(workdir, '.generated-api.d.ts'));
  return { files: { 'operations.md': md }, tool: { 'api.d.ts': types } };
}

// ---------- F3：SQLite ----------

function catalog(database) {
  const query = (sql) => {
    const text = run(SQLITE, ['-json', database, sql]).trim();
    return text ? JSON.parse(text) : [];
  };
  const columns = query("SELECT m.name AS tbl, p.cid, p.name, p.type, p.\"notnull\" AS not_null, p.dflt_value, p.pk FROM sqlite_schema m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY m.name, p.cid");
  const keys = query("SELECT m.name AS tbl, f.\"from\" AS col, f.\"table\" AS ref, f.\"to\" AS refcol, f.on_delete FROM sqlite_schema m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY m.name, f.id, f.seq");
  const views = query("SELECT name FROM sqlite_schema WHERE type = 'view' ORDER BY name");
  return { columns, keys, views };
}

function generateSqlite(workdir, options) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1973-sqlite-'));
  try {
    let database = options.database;
    // drift検査（実DBを読む）でも見出しを同じにし、表の中身だけを比べる
    const source = 'migrations/*.sqlを名前順に適用した隔離DB（drift検査では実DB）のcatalog（pragma）';
    if (!database) {
      database = path.join(scratch, 'rebuilt.db');
      const migrations = fs.readdirSync(path.join(workdir, 'migrations')).filter((name) => name.endsWith('.sql')).sort(compare);
      for (const name of migrations) {
        execFileSync(SQLITE, ['-bail', database], { input: fs.readFileSync(path.join(workdir, 'migrations', name)), stdio: ['pipe', 'pipe', 'pipe'] });
      }
    }
    const { columns, keys, views } = catalog(database);
    const columnRows = columns.map((c) => [c.tbl, c.name, c.type, c.not_null ? 'はい' : 'いいえ', c.dflt_value ?? '', c.pk]);
    const keyRows = keys.map((k) => [k.tbl, k.col, k.ref, k.refcol ?? '', k.on_delete]);
    const tablesMd = `${header('表と列', source)}\n行のデータは読まない。主キー順位の0は主キーでない。NOT NULLは宣言の有無（INTEGER PRIMARY KEYの暗黙の制約は含めない）。\n\n## 列\n\n${table(['表', '列', '型', 'NOT NULL', '既定値', '主キー順位'], columnRows)}\n\n## 外部キー\n\n${table(['表', '列', '参照先の表', '参照先の列', 'ON DELETE'], keyRows)}\n\n## ビュー（表ではない）\n\n${table(['ビュー'], views.map((v) => [v.name]))}\n`;
    const tables = [...new Set(columns.map((c) => c.tbl))];
    const entity = (name) => [`  ${name} {`, ...columns.filter((c) => c.tbl === name).map((c) => `    ${(c.type || 'ANY').replace(/[^A-Za-z0-9_]/g, '_')} ${c.name}${[c.pk ? 'PK' : '', keys.some((k) => k.tbl === name && k.col === c.name) ? 'FK' : ''].filter(Boolean).join(', ').replace(/^(.)/, ' $1')}`), '  }'];
    const relations = keys.map((k) => `  ${k.tbl} }o--|| ${k.ref} : "${k.col}"`);
    const erMd = `${header('ER図', source)}\n\`\`\`mermaid\nerDiagram\n${[...tables.flatMap(entity), ...relations].join('\n')}\n\`\`\`\n`;
    return { files: { 'tables.md': tablesMd, 'er.md': erMd }, tool: {} };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

// ---------- F4：Terraform ----------

function unknownKeys(value, prefix = '') {
  if (value === true) return [prefix];
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => unknownKeys(child, prefix ? `${prefix}.${key}` : key));
  }
  return [];
}

function generateTerraform(workdir) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'asc1973-tf-'));
  try {
    run(TERRAFORM, ['init', '-input=false', '-no-color', '-lockfile=readonly'], workdir);
    const planFile = path.join(scratch, 'plan.bin');
    run(TERRAFORM, ['plan', '-input=false', '-no-color', '-lock=false', `-out=${planFile}`], workdir);
    const plan = JSON.parse(run(TERRAFORM, ['show', '-json', '-no-color', planFile], workdir));
    const graph = run(TERRAFORM, ['graph', '-no-color'], workdir);
    const resourceRows = (plan.resource_changes ?? [])
      .filter((change) => change.mode === 'managed')
      .map((change) => [change.address, change.type, change.module_address ?? '(root)', unknownKeys(change.change?.after_unknown ?? {}).sort(compare).join(', ')])
      .sort(byColumns);
    const edges = [...graph.matchAll(/^\s*"([^"]+)"\s*->\s*"([^"]+)"/gm)].map((m) => [m[1], m[2]]).sort(byColumns);
    const resourcesMd = `${header('IaCのresource', 'terraform planの`terraform show -json`（`resource_changes`、data sourceを除く）')}\n属性の値は出さない（sensitiveな値・環境の値を含み得るため）。「計画時に未確定の属性」はapplyの後まで値が決まらない属性の名前。applyはしていない。\n\n${table(['アドレス', '種類', 'module', '計画時に未確定の属性'], resourceRows)}\n`;
    const nodes = [...new Set(edges.flat())].sort(compare);
    const idOf = new Map(nodes.map((node, i) => [node, `r${i}`]));
    const mermaid = ['```mermaid', 'flowchart LR', ...nodes.map((node) => `  ${idOf.get(node)}["${node}"]`), ...edges.map(([from, to]) => `  ${idOf.get(from)} --> ${idOf.get(to)}`), '```'].join('\n');
    const depsMd = `${header('IaCの依存', '`terraform graph`（resource単位）')}\nIaCの依存graphであり、ネットワークの通信経路ではない。\n\n${table(['依存する側', '依存される側'], edges)}\n\n## 図\n\n${mermaid}\n`;
    return { files: { 'resources.md': resourcesMd, 'dependencies.md': depsMd }, tool: { 'graph.dot': graph } };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

// ---------- 入口 ----------

export function generate(workdir, options = {}) {
  const found = discover(workdir);
  const files = {};
  for (const generator of found) {
    let result;
    if (generator.id === 'tanstack-router') result = generateTanstack(workdir);
    else if (generator.id === 'react-router') result = generateReactRouter(workdir);
    else if (generator.id === 'openapi') result = generateOpenapi(workdir, generator.file);
    else if (generator.id === 'sqlite-migrations') result = generateSqlite(workdir, options);
    else if (generator.id === 'terraform') result = generateTerraform(workdir);
    else throw new Error(`未知の生成器: ${generator.id}`);
    for (const [name, text] of Object.entries(result.files)) files[name] = text;
    for (const [name, text] of Object.entries(result.tool)) files[`tool/${name}`] = text;
  }
  return { generators: found.map((g) => g.id), files };
}

export function writeOutputs(outdir, files) {
  const staging = `${outdir}.tmp-${process.pid}`;
  fs.rmSync(staging, { recursive: true, force: true });
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(staging, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  fs.mkdirSync(staging, { recursive: true });
  fs.rmSync(outdir, { recursive: true, force: true });
  fs.renameSync(staging, outdir);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [workdir, outdir, database] = process.argv.slice(2);
  try {
    const { generators, files } = generate(path.resolve(workdir), { database });
    writeOutputs(path.resolve(outdir), files);
    process.stdout.write(`${JSON.stringify({ generators, files: Object.keys(files).sort(compare) })}\n`);
  } catch (error) {
    process.stderr.write(`生成に失敗: ${error.message}\n`);
    process.exitCode = 1;
  }
}
