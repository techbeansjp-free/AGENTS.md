// #1973 段1：生成物を正解表と照合する。READMEの「閾値」と「出力の形式」をそのまま実装する。
// 使い方: node measure.mjs <fixture-id> <workdir> <outdir>   fixture-id: F1a F1b F2 F3 F4 C0
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const groundTruth = (name) => JSON.parse(fs.readFileSync(path.join(here, '..', 'ground-truth', `${name}.json`), 'utf8'));

// Markdownの表を見出しごとに読む。返す値は[{heading, rows:[{列名: 値}]}]。
export function readTables(markdown) {
  const tables = [];
  let heading = '';
  let current = null;
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    if (fenced) continue;
    const title = /^#{1,6}\s+(.*)$/.exec(line);
    if (title) heading = title[1].trim();
    if (line.startsWith('|')) {
      const cells = line.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
      if (!current) current = { heading, headers: cells, rows: [], separator: false };
      else if (!current.separator) current.separator = true;
      else current.rows.push(Object.fromEntries(current.headers.map((name, i) => [name, cells[i] ?? ''])));
    } else if (current) {
      tables.push(current);
      current = null;
    }
  }
  if (current) tables.push(current);
  return tables;
}
const tableUnder = (markdown, heading) => readTables(markdown).find((t) => t.heading === heading)?.rows ?? null;

function mermaidBlocks(markdown) {
  return [...markdown.matchAll(/```mermaid\n([\s\S]*?)```/g)].map((m) => m[1]);
}
function flowchartEdges(block) {
  const labels = new Map([...block.matchAll(/^\s*(\w+)\["([^"]*)"\]\s*$/gm)].map((m) => [m[1], m[2].replace(/#quot;/g, '"')]));
  return [...block.matchAll(/^\s*(\w+)\s*-->\s*(\w+)\s*$/gm)].map((m) => [labels.get(m[1]) ?? m[1], labels.get(m[2]) ?? m[2]]);
}

function score(expected, produced, correct) {
  // expected: Map(key -> 正解), produced: [{key, value}]。属性の誤りは誤生成1件・取りこぼし1件。
  const falsePositives = [];
  const hit = new Set();
  const seen = new Set();
  for (const item of produced) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    const truth = expected.get(item.key);
    if (truth === undefined) falsePositives.push(item.key);
    else if (correct && !correct(truth, item.value)) falsePositives.push(`${item.key}（属性の誤り）`);
    else hit.add(item.key);
  }
  const missing = [...expected.keys()].filter((key) => !hit.has(key));
  return { denominator: expected.size, truePositives: hit.size, falsePositives, missing };
}
function merge(...parts) {
  return {
    denominator: parts.reduce((s, p) => s + p.denominator, 0),
    truePositives: parts.reduce((s, p) => s + p.truePositives, 0),
    falsePositives: parts.flatMap((p) => p.falsePositives),
    missing: parts.flatMap((p) => p.missing),
  };
}
function symmetricDifference(a, b, label) {
  const left = new Set(a);
  const right = new Set(b);
  return [...[...left].filter((x) => !right.has(x)), ...[...right].filter((x) => !left.has(x))].map((x) => `${label}: ${x}`);
}

function walkFiles(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(root, entry.name);
    return entry.isDirectory() ? walkFiles(full) : [full];
  });
}

export function secretHits(outdir, workdir) {
  const needles = ['CANARY-1973', path.resolve(workdir), os.homedir(), os.userInfo().username, os.hostname()].filter((n) => n && n.length >= 4);
  const hits = [];
  for (const file of walkFiles(outdir)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const needle of needles) {
      const count = text.split(needle).length - 1;
      if (count > 0) hits.push({ file: path.relative(outdir, file), needle: needle === os.userInfo().username ? '(利用者名)' : needle === os.hostname() ? '(host名)' : needle.startsWith('/') ? '(絶対path)' : needle, count });
    }
  }
  return hits;
}

function measureF1(fixture, workdir, outdir) {
  const gt = groundTruth('F1');
  const screensMd = fs.readFileSync(path.join(outdir, 'screens.md'), 'utf8');
  const transitionsMd = fs.readFileSync(path.join(outdir, 'transitions.md'), 'utf8');
  const layoutByFile = new Map(gt.nonScreenRoutes.map((r) => [r[fixture], r.id]));
  const canonical = (node) => (node.startsWith('layout:') ? layoutByFile.get(node.slice(7)) ?? node : node);
  const screenRows = tableUnder(screensMd, '画面一覧') ?? [];
  const screens = score(new Map(gt.screens.map((s) => [s.path, s])), screenRows.map((r) => ({ key: r['パス'] })));
  const staticRows = tableUnder(transitionsMd, '静的に確定した遷移') ?? [];
  const pairs = staticRows.map((r) => `${canonical(r['遷移元'])} -> ${r['遷移先']}`);
  const transitions = score(new Map(gt.transitions.map((t) => [`${t.from} -> ${t.to}`, t])), pairs.map((key) => ({ key })));
  const diagram = mermaidBlocks(transitionsMd).flatMap(flowchartEdges).map(([a, b]) => `${canonical(a)} -> ${b}`);
  const diagramMismatch = symmetricDifference(pairs, diagram, '図と表の食い違い');
  // 動的：目印の行が「未解決」の根拠に出ているか
  const unresolved = tableUnder(transitionsMd, '未解決（遷移先が実行時に決まる）') ?? [];
  const evidence = new Set(unresolved.map((r) => r['根拠']));
  const files = [...gt.screens, ...gt.nonScreenRoutes].map((r) => r[fixture]);
  const markerLine = (marker) => {
    for (const file of files) {
      const lines = fs.readFileSync(path.join(workdir, file), 'utf8').split('\n');
      const index = lines.findIndex((line) => new RegExp(`\\b${marker}\\b`).test(line));
      if (index >= 0) return `${file}:${index + 1}`;
    }
    return null;
  };
  const dynamic = gt.dynamic.map((d) => ({ id: d.id, at: markerLine(d.marker), shown: evidence.has(markerLine(d.marker)) }));
  const markerLines = new Set([...gt.dynamic.map((d) => markerLine(d.marker)), ...gt.transitions.map((t) => markerLine(t.id))]);
  const extraUnresolved = [...evidence].filter((e) => !markerLines.has(e));
  const staticMarkedUnresolved = gt.transitions.filter((t) => evidence.has(markerLine(t.id))).map((t) => t.id);
  const completenessClaimError = gt.dynamic.length > 0 && unresolved.length === 0;
  const total = merge(screens, transitions);
  total.falsePositives.push(...diagramMismatch);
  // 動的な箇所（目印の行）から具体的な遷移先を作った行は、組が正解と重なっても誤生成に数える
  const dynamicLines = new Set(gt.dynamic.map((d) => markerLine(d.marker)));
  total.falsePositives.push(...staticRows.filter((r) => dynamicLines.has(r['根拠'])).map((r) => `動的な箇所を静的とした: ${r['根拠']}`));
  // 既存ツールだけ：route treeの画面。遷移は既存ツールが無いので0。
  let toolScreens;
  if (fixture === 'F1a') {
    const text = fs.readFileSync(path.join(outdir, 'tool', 'routeTree.gen.ts'), 'utf8');
    const block = /export interface FileRoutesByTo \{([\s\S]*?)\n\}/.exec(text)?.[1] ?? '';
    const keys = [...block.matchAll(/^\s*'([^']+)'\s*:/gm)].map((m) => m[1].replace(/\$([A-Za-z0-9_]+)/g, ':$1'));
    toolScreens = score(new Map(gt.screens.map((s) => [s.path, s])), keys.map((key) => ({ key })));
  } else {
    const tree = JSON.parse(fs.readFileSync(path.join(outdir, 'tool', 'routes.json'), 'utf8'));
    const leaves = [];
    const walk = (node, base) => {
      const joined = node.path ? `${base.replace(/\/$/, '')}/${node.path}` : base;
      if (!node.children?.length) leaves.push(joined || '/');
      for (const child of node.children ?? []) walk(child, joined || '/');
    };
    for (const node of tree) walk(node, '/');
    toolScreens = score(new Map(gt.screens.map((s) => [s.path, s])), leaves.map((key) => ({ key })));
  }
  const toolOnly = merge(toolScreens, { denominator: gt.transitions.length, truePositives: 0, falsePositives: [], missing: gt.transitions.map((t) => t.id) });
  return { total, parts: { screens, transitions, diagramMismatch }, dynamic, extraUnresolved, staticMarkedUnresolved, completenessClaimError, toolOnly };
}

function measureF2(workdir, outdir) {
  const gt = groundTruth('F2');
  const md = fs.readFileSync(path.join(outdir, 'operations.md'), 'utf8');
  const rows = tableUnder(md, 'API操作一覧') ?? [];
  const expected = new Map(gt.operations.map((o) => [`${o.method} ${o.path}`, o]));
  const total = score(
    expected,
    rows.map((r) => ({ key: `${r['メソッド']} ${r['パス']}`, value: r })),
    (o, r) => r.operationId === o.operationId && r['認証'] === (o.auth === 'none' ? 'なし' : o.auth) && r['成功status'] === o.success.join(',') && r['非推奨'] === (o.deprecated ? 'はい' : 'いいえ'),
  );
  // 既存ツールだけ：openapi-typescriptのpaths（method・path・operationId）
  const ts = createRequire(path.join(workdir, 'package.json'))('typescript');
  const file = path.join(outdir, 'tool', 'api.d.ts');
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const produced = [];
  source.forEachChild((node) => {
    if (!ts.isInterfaceDeclaration(node) || node.name.text !== 'paths') return;
    for (const member of node.members) {
      if (!ts.isPropertySignature(member) || !member.type || !ts.isTypeLiteralNode(member.type)) continue;
      const route = member.name.text;
      for (const field of member.type.members) {
        if (!ts.isPropertySignature(field) || !field.type || !ts.isIndexedAccessTypeNode(field.type)) continue;
        const literal = field.type.indexType;
        if (!ts.isLiteralTypeNode(literal) || !ts.isStringLiteral(literal.literal)) continue;
        produced.push({ key: `${field.name.text.toUpperCase()} ${route}`, value: literal.literal.text });
      }
    }
  });
  const toolOnly = score(expected, produced, (o, id) => id === o.operationId);
  return { total, toolOnly, dynamic: [], completenessClaimError: false };
}

function measureF3(outdir) {
  const gt = groundTruth('F3');
  const tablesMd = fs.readFileSync(path.join(outdir, 'tables.md'), 'utf8');
  const erMd = fs.readFileSync(path.join(outdir, 'er.md'), 'utf8');
  const columnRows = tableUnder(tablesMd, '列') ?? [];
  const keyRows = tableUnder(tablesMd, '外部キー') ?? [];
  const columns = score(
    new Map(gt.columns.map((c) => [`${c.table}.${c.column}`, c])),
    columnRows.map((r) => ({ key: `${r['表']}.${r['列']}`, value: r })),
    (c, r) => r['型'] === c.type && r['NOT NULL'] === (c.notNull ? 'はい' : 'いいえ') && r['既定値'] === (c.default ?? '') && Number(r['主キー順位']) === c.pk,
  );
  const keys = score(
    new Map(gt.foreignKeys.map((k) => [`${k.table}.${k.column}`, k])),
    keyRows.map((r) => ({ key: `${r['表']}.${r['列']}`, value: r })),
    (k, r) => r['参照先の表'] === k.refTable && r['参照先の列'] === k.refColumn && r['ON DELETE'] === k.onDelete,
  );
  const block = mermaidBlocks(erMd)[0] ?? '';
  const relations = [...block.matchAll(/^\s*(\w+)\s+\}o--\|\|\s+(\w+)\s*:\s*"([^"]+)"/gm)].map((m) => `${m[1]}.${m[3]} -> ${m[2]}`);
  const tableRelations = keyRows.map((r) => `${r['表']}.${r['列']} -> ${r['参照先の表']}`);
  const entityColumns = [];
  for (const entity of block.matchAll(/^\s*(\w+)\s*\{\n([\s\S]*?)\n\s*\}/gm)) {
    for (const line of entity[2].split('\n')) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2) entityColumns.push(`${entity[1]}.${parts[1]}`);
    }
  }
  const total = merge(columns, keys);
  total.falsePositives.push(...symmetricDifference(tableRelations, relations, '図と表の食い違い（関係）'), ...symmetricDifference(columnRows.map((r) => `${r['表']}.${r['列']}`), entityColumns, '図と表の食い違い（列）'));
  return { total, parts: { columns, keys }, dynamic: [], completenessClaimError: false, toolOnly: merge(columns, keys) };
}

function measureF4(outdir) {
  const gt = groundTruth('F4');
  const resourcesMd = fs.readFileSync(path.join(outdir, 'resources.md'), 'utf8');
  const depsMd = fs.readFileSync(path.join(outdir, 'dependencies.md'), 'utf8');
  const resourceRows = tableUnder(resourcesMd, 'IaCのresource') ?? [];
  const edgeRows = tableUnder(depsMd, 'IaCの依存') ?? [];
  const resources = score(new Map(gt.resources.map((r) => [r.address, r])), resourceRows.map((r) => ({ key: r['アドレス'], value: r })), (r, row) => row['種類'] === r.type);
  const pairs = edgeRows.map((r) => `${r['依存する側']} -> ${r['依存される側']}`);
  const edges = score(new Map(gt.edges.map((e) => [`${e.from} -> ${e.to}`, e])), pairs.map((key) => ({ key })));
  const diagram = mermaidBlocks(depsMd).flatMap(flowchartEdges).map(([a, b]) => `${a} -> ${b}`);
  const total = merge(resources, edges);
  total.falsePositives.push(...symmetricDifference(pairs, diagram, '図と表の食い違い'));
  const dynamic = gt.dynamic.map((d) => {
    const row = resourceRows.find((r) => r['アドレス'] === d.address);
    const shown = Boolean(row && row['計画時に未確定の属性'].split(',').map((s) => s.trim()).includes(d.attribute));
    return { id: d.id, shown };
  });
  // 値を出す列が無いこと（未確定の値を作っていない）
  const valueColumns = readTables(resourcesMd).flatMap((t) => t.headers).filter((h) => /値|value/i.test(h) && h !== '計画時に未確定の属性');
  // 既存ツールだけ：resourceはplanのJSONの1対1の投影、依存はterraform graphのDOT
  const dot = fs.readFileSync(path.join(outdir, 'tool', 'graph.dot'), 'utf8');
  const dotEdges = [...dot.matchAll(/^\s*"([^"]+)"\s*->\s*"([^"]+)"/gm)].map((m) => ({ key: `${m[1]} -> ${m[2]}` }));
  const toolOnly = merge(resources, score(new Map(gt.edges.map((e) => [`${e.from} -> ${e.to}`, e])), dotEdges));
  return { total, parts: { resources, edges }, dynamic, valueColumns, completenessClaimError: gt.dynamic.length > 0 && !dynamic.some((d) => d.shown), toolOnly };
}

export function measure(fixture, workdir, outdir) {
  let result;
  if (fixture === 'F1a' || fixture === 'F1b') result = measureF1(fixture, workdir, outdir);
  else if (fixture === 'F2') result = measureF2(workdir, outdir);
  else if (fixture === 'F3') result = measureF3(outdir);
  else if (fixture === 'F4') result = measureF4(outdir);
  else if (fixture === 'C0') {
    const files = walkFiles(outdir);
    return { fixture, outputFiles: files.length, pass: files.length === 0 };
  } else throw new Error(`未知のfixture: ${fixture}`);
  const allowed = Math.floor(result.total.denominator * 0.05);
  const recall = result.total.denominator ? result.total.truePositives / result.total.denominator : 0;
  const toolRecall = result.toolOnly.denominator ? result.toolOnly.truePositives / result.toolOnly.denominator : 0;
  const secrets = secretHits(outdir, workdir);
  return {
    fixture,
    denominator: result.total.denominator,
    allowedMisses: allowed,
    truePositives: result.total.truePositives,
    falsePositives: result.total.falsePositives,
    missing: result.total.missing,
    recall,
    dynamicShown: `${result.dynamic.filter((d) => d.shown).length}/${result.dynamic.length}`,
    completenessClaimError: result.completenessClaimError,
    secrets,
    staticPass: result.total.falsePositives.length === 0 && result.total.missing.length <= allowed && !result.completenessClaimError,
    toolOnly: { denominator: result.toolOnly.denominator, truePositives: result.toolOnly.truePositives, falsePositives: result.toolOnly.falsePositives, missing: result.toolOnly.missing, recall: toolRecall, pass: result.toolOnly.falsePositives.length === 0 && result.toolOnly.missing.length <= allowed },
    detail: { dynamic: result.dynamic, extraUnresolved: result.extraUnresolved, staticMarkedUnresolved: result.staticMarkedUnresolved, valueColumns: result.valueColumns },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [fixture, workdir, outdir] = process.argv.slice(2);
  process.stdout.write(`${JSON.stringify(measure(fixture, path.resolve(workdir), path.resolve(outdir)), null, 1)}\n`);
}
