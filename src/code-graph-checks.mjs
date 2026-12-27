// The checks of the code graph: SQL over the tables src/code-graph.mjs fills (nodes, edges, unread, ...).
// Each check has
//  - means: what it finds; result: 欠落 (something that should be there is not) or 矛盾 (two places disagree), for display;
//  - subjects: the ids it compares. A check without subjects is never written, so zero compared ids cannot read as a pass;
//  - sql: the problems, rows of (node, detail);
//  - unsure (optional): ids the source cannot decide. They are neither problems nor matches.
// Only the conditions written in unsure lower a finding to unsure; an unread place alone never does (it is reported
// next to the problem instead).

const quoted=kinds=>kinds.map(k=>`'${k}'`).join(', ');
const has=(kinds,end,node)=>`EXISTS (SELECT 1 FROM edges e WHERE e.kind IN (${quoted(kinds)}) AND e."${end}" = ${node})`;
const all=(...kinds)=>`SELECT id FROM nodes WHERE kind IN (${quoted(kinds)})`;

/** The states some process gives, and every state reachable from them by becomes. */
const reached=starts=>`
WITH RECURSIVE reached(id) AS (
  SELECT "to" FROM edges WHERE kind IN (${starts})
  UNION
  SELECT e."to" FROM edges e JOIN reached r ON e."from" = r.id WHERE e.kind = 'becomes'
)
SELECT id FROM reached`;

/** Views the checks use; they stay in the SQLite file for anyone who opens it. */
export const views=`
CREATE VIEW reachable_states AS ${reached("'sets', 'may_set'")};
CREATE VIEW certain_states AS ${reached("'sets'")};
CREATE VIEW unclear_columns AS
SELECT DISTINCT h."to" AS id FROM edges h JOIN edges t ON t.kind = 'may_touch' AND t."to" = h."from"
WHERE h.kind = 'has_column';
CREATE VIEW dependencies AS
WITH RECURSIVE walked("from", "to") AS (
  SELECT "from", "to" FROM edges WHERE kind = 'depends_on'
  UNION
  SELECT w."from", e."to" FROM walked w JOIN edges e ON e.kind = 'depends_on' AND e."from" = w."to"
)
SELECT "from", "to" FROM walked;
CREATE VIEW blind_spots AS
WITH RECURSIVE ahead(node, near) AS (
  SELECT id, id FROM nodes
  UNION
  SELECT a.node, e."to" FROM ahead a JOIN edges e ON e."from" = a.near
)
SELECT a.node, a.near, u.file, u.line, u.what FROM ahead a JOIN unread u ON u.node = a.near;
`;

/** The checks of the graph itself. No exception applies to them. duplicates is filled while merging. */
export const broken={
 'duplicate-id':{
  means:'別の所にある、同じ ID の点',result:'矛盾',subjects:'SELECT id FROM nodes',
  sql:`SELECT node, 'ここにもある: ' || file || ':' || line AS detail FROM duplicates`,
 },
 'unknown-kind':{
  means:'定義に無い種類の点、または両端の種類が合わない線',result:'矛盾',subjects:'SELECT id FROM nodes',
  sql:`
   SELECT n.id AS node, '点の種類: ' || n.kind AS detail FROM nodes n
   WHERE NOT EXISTS (SELECT 1 FROM node_kinds k WHERE k.kind = n.kind)
   UNION ALL
   SELECT e."from", '線: ' || f.kind || ' -' || e.kind || '-> ' || t.kind || '（' || e."to" || '）'
   FROM edges e JOIN nodes f ON f.id = e."from" JOIN nodes t ON t.id = e."to"
   WHERE NOT EXISTS (SELECT 1 FROM edge_kinds k WHERE k.kind = e.kind AND k."from" = f.kind AND k."to" = t.kind)`,
 },
 'missing-node':{
  means:'線の端か、読めない所の点が無い',result:'矛盾',
  subjects:`SELECT "from" AS id FROM edges UNION SELECT "to" FROM edges UNION SELECT node FROM unread WHERE node IS NOT NULL`,
  sql:`
   SELECT e."from" AS node, e.kind || ' -> ' || e."to" || '（' || e.file || ':' || e.line || '）' AS detail
   FROM edges e WHERE NOT EXISTS (SELECT 1 FROM nodes n WHERE n.id = e."to")
   UNION ALL
   SELECT e."to", e.kind || ' <- ' || e."from" || '（' || e.file || ':' || e.line || '）'
   FROM edges e WHERE NOT EXISTS (SELECT 1 FROM nodes n WHERE n.id = e."from")
   UNION ALL
   SELECT u.node, '読み取れない所の点が無い（' || u.file || ':' || u.line || '）'
   FROM unread u WHERE u.node IS NOT NULL AND NOT EXISTS (SELECT 1 FROM nodes n WHERE n.id = u.node)`,
 },
};

/** Behind a call whose callee is not decided, a permission or condition may be checked. */
const mayCheck=node=>`EXISTS (
  SELECT 1 FROM edges m JOIN nodes t ON t.id = m."to"
  WHERE m.kind = 'may_reach' AND m."from" = ${node} AND t.kind IN ('permission', 'condition'))`;
/** The shared checks in front of the operation that it passes, named in the detail. */
const guards=node=>`coalesce((
  SELECT '（共通の検査 ' || group_concat(substr(g."to", instr(g."to", ':') + 1), '、') || ' は通る）'
  FROM edges g WHERE g.kind = 'guarded_by' AND g."from" = ${node}), '')`;
const consulted=`kind = 'column' AND ${has(['consults'],'to','nodes.id')}`;
const usedTable=`kind = 'table' AND EXISTS (
  SELECT 1 FROM edges h JOIN edges c ON c.kind = 'consults' AND c."to" = h."to"
  WHERE h.kind = 'has_column' AND h."from" = nodes.id)`;
/** Notes that a test writes it straight into the DB. */
const prepared=node=>`CASE WHEN ${has(['prepares'],'to',node)} THEN '（試験は、DB に直接書いている）' ELSE '' END`;
/** The names (without the kind) of the nodes with a `kind` edge to this one. */
const users=kind=>`(
  SELECT group_concat(name, '、') FROM (
    SELECT DISTINCT substr(u."from", instr(u."from", ':') + 1) AS name FROM edges u
    WHERE u.kind = '${kind}' AND u."to" = nodes.id ORDER BY 1))`;

/** A run (`r`) that executed both ends of the seam `e`, and meets the condition. */
const bothEnds=condition=>`SELECT 1 FROM edges a JOIN edges b ON b."from" = a."from" AND b.kind = 'executed' JOIN nodes r ON r.id = a."from"
    WHERE a.kind = 'executed' AND a."to" = e."from" AND b."to" = e."to" AND (${condition})`;
/** The calls from one source function to another (not to a module's top level): the seams between functions. */
const seams=`edges e JOIN nodes f ON f.id = e."from" JOIN nodes t ON t.id = e."to"
 WHERE e.kind = 'calls' AND f.kind = 'function' AND t.kind = 'function' AND t.id NOT LIKE '%#<module>'
  AND (f.props ->> 'role') IN ('source', 'entry') AND (t.props ->> 'role') IN ('source', 'entry')`;

/** The checks of the system: what is missing and what disagrees. */
export const checks={
 'undecided-permission':{
  means:'許可の決まっていない操作',result:'欠落',subjects:all('operation'),
  sql:`SELECT id AS node, 'どの規則も条件も確かめない' || ${guards('nodes.id')} AS detail FROM nodes
   WHERE kind = 'operation' AND NOT ${has(['requires','narrows','checks'],'from','nodes.id')} AND NOT ${mayCheck('nodes.id')}`,
  unsure:`SELECT id AS node, '呼び先を決められない所の先で、確かめるかもしれない' AS detail FROM nodes
   WHERE kind = 'operation' AND NOT ${has(['requires','narrows','checks'],'from','nodes.id')} AND ${mayCheck('nodes.id')}`,
 },
 'ungranted-permission':{
  means:'どの役割にも許していない規則',result:'欠落',subjects:all('permission'),
  sql:`SELECT id AS node, '許す役割が無い' AS detail FROM nodes
   WHERE kind = 'permission' AND NOT ${has(['granted_to'],'from','nodes.id')}`,
 },
 'unused-permission':{
  means:'実装の無い規則',result:'欠落',subjects:all('permission'),
  sql:`SELECT id AS node, '確かめる操作が無い' AS detail FROM nodes
   WHERE kind = 'permission' AND NOT ${has(['requires','narrows','may_reach'],'to','nodes.id')}`,
  unsure:`SELECT id AS node, '確かめるかもしれない操作だけがある' AS detail FROM nodes
   WHERE kind = 'permission' AND ${has(['may_reach'],'to','nodes.id')} AND NOT ${has(['requires','narrows'],'to','nodes.id')}`,
 },
 'untested-rule':{
  means:'試験の無い規則',result:'欠落',subjects:all('permission','condition'),
  sql:`SELECT id AS node, 'この規則の名前が出てくる試験が無い' AS detail FROM nodes
   WHERE kind = 'permission' AND NOT ${has(['covers'],'to','nodes.id')}`,
  unsure:`SELECT id AS node, 'この条件を確かめる試験を、名前から見つけられない' AS detail FROM nodes
   WHERE kind = 'condition' AND NOT ${has(['covers'],'to','nodes.id')}`,
 },
 'untested-refusal':{
  means:'許可が要るのに、断ることを確かめる試験の無い操作',result:'欠落',
  subjects:`SELECT id FROM nodes WHERE kind = 'operation' AND ${has(['requires','narrows'],'from','nodes.id')}`,
  // A test whose operation could not be read is not counted as a refusing test; that one exists only goes in the detail.
  sql:`SELECT id AS node, '401 か 403 を確かめる試験が無い' || CASE
     WHEN EXISTS (SELECT 1 FROM unread u WHERE u.node LIKE 'test:%')
     THEN '（呼ぶ操作を読み取れない試験はある）' ELSE '' END AS detail FROM nodes
   WHERE kind = 'operation' AND ${has(['requires','narrows'],'from','nodes.id')} AND NOT ${has(['refuses','may_refuse'],'to','nodes.id')}`,
  unsure:`SELECT id AS node, '401 か 403 を確かめる試験が、この操作を呼ぶかを決められない' AS detail FROM nodes
   WHERE kind = 'operation' AND ${has(['requires','narrows'],'from','nodes.id')}
     AND ${has(['may_refuse'],'to','nodes.id')} AND NOT ${has(['refuses'],'to','nodes.id')}`,
 },
 'ungrantable-role':{
  means:'付ける手段の無い役割',result:'欠落',subjects:`SELECT "from" AS id FROM edges WHERE kind = 'stored_as'`,
  sql:`SELECT s."from" AS node, s."to" || ' を付ける処理が無い' || ${prepared('s."to"')} AS detail FROM edges s
   WHERE s.kind = 'stored_as' AND s."to" NOT IN (SELECT id FROM reachable_states)`,
  unsure:`SELECT s."from" AS node, '付ける値が、実行するときに決まる' AS detail FROM edges s
   WHERE s.kind = 'stored_as' AND s."to" IN (SELECT id FROM reachable_states) AND s."to" NOT IN (SELECT id FROM certain_states)`,
 },
 'unreachable-state':{
  means:'到達できない状態',result:'欠落',
  subjects:`SELECT id FROM nodes WHERE kind = 'state' AND NOT ${has(['stored_as'],'to','nodes.id')}`,
  sql:`SELECT id AS node, 'この状態に至る処理が無い' || ${prepared('nodes.id')} AS detail FROM nodes
   WHERE kind = 'state' AND id NOT IN (SELECT id FROM reachable_states) AND NOT ${has(['stored_as'],'to','nodes.id')}`,
  unsure:`SELECT id AS node, '付ける値が、実行するときに決まる' AS detail FROM nodes
   WHERE kind = 'state' AND id IN (SELECT id FROM reachable_states) AND id NOT IN (SELECT id FROM certain_states)
     AND NOT ${has(['stored_as'],'to','nodes.id')}`,
 },
 'stuck-state':{
  means:'抜けられない状態。終わりの状態なら、そのことを例外に書く',result:'欠落',
  subjects:`SELECT id FROM nodes WHERE kind = 'state' AND props ->> 'column' IN (
   SELECT m.props ->> 'column' FROM nodes m JOIN edges b ON b.kind = 'becomes' AND b."from" = m.id)`,
  sql:`SELECT n.id AS node, 'ここから移る処理が無い' AS detail FROM nodes n
   WHERE n.kind = 'state' AND n.id IN (SELECT id FROM reachable_states) AND NOT ${has(['becomes'],'from','n.id')}
     AND n.props ->> 'column' IN (SELECT m.props ->> 'column' FROM nodes m JOIN edges b ON b.kind = 'becomes' AND b."from" = m.id)`,
 },
 'unchanged-column':{
  means:'本番の処理が使うのに、値を変える本番の処理が無い列',result:'欠落',
  subjects:`SELECT id FROM nodes WHERE ${consulted} UNION SELECT id FROM unclear_columns`,
  sql:`SELECT id AS node, '変える処理が無く、いつも初期値のまま' || ${prepared('nodes.id')} || '。使う処理: ' || ${users('consults')} AS detail
   FROM nodes WHERE ${consulted} AND NOT props ->> 'varies' AND NOT ${has(['stores'],'to','nodes.id')}
     AND id NOT IN (SELECT id FROM unclear_columns)`,
  unsure:`SELECT id AS node, '読み取れない SQL が、使うかもしれない' AS detail FROM nodes
   WHERE id IN (SELECT id FROM unclear_columns) AND NOT props ->> 'varies' AND NOT ${has(['stores'],'to','nodes.id')}`,
 },
 'unremovable-row':{
  means:'試験は行を消すのに、消す本番の処理が無い表',result:'欠落',
  subjects:`SELECT id FROM nodes WHERE ${usedTable} UNION SELECT "to" FROM edges WHERE kind = 'may_touch'`,
  sql:`SELECT id AS node, '消す処理が無い。消しているのは試験だけ: ' || ${users('prepares')} AS detail FROM nodes
   WHERE ${usedTable} AND ${has(['prepares'],'to','nodes.id')} AND NOT ${has(['removes','may_touch'],'to','nodes.id')}`,
  unsure:`SELECT id AS node, '読み取れない SQL が、使うかもしれない' AS detail FROM nodes
   WHERE kind = 'table' AND ${has(['may_touch'],'to','nodes.id')} AND NOT ${has(['removes'],'to','nodes.id')}`,
 },
 'uncalled-process':{
  means:'起動の入口からたどれない処理。試験だけが呼ぶものを含む',result:'欠落',subjects:all('process'),
  sql:`SELECT id AS node, '呼ぶ処理が無い' AS detail FROM nodes WHERE kind = 'process' AND NOT props ->> 'live'`,
 },
 // A unit test of A and another of B leave the call A → B untried. A warning: only unsure, never a problem. Without a
 // measurement (no executed edge) it has no subjects, so it is shown as not compared, never as passed.
 'untried-seam':{
  means:'ソースの関数から関数への呼び出しのうち、両端を同じ 1 件の試験が通った実測の無い線（つなぎ目）。警告で、失敗にしない',result:'欠落',
  subjects:`SELECT DISTINCT e."from" AS id FROM ${seams} AND EXISTS (SELECT 1 FROM edges x WHERE x.kind = 'executed')`,
  sql:`SELECT NULL AS node, NULL AS detail WHERE 0`,
  // Only one test (a case, a scenario) passing both ends takes the seam off; a whole file's run may be two tests.
  unsure:`SELECT e."from" AS node, '→ ' || e."to" || '（' || e.file || ':' || e.line || '）: '
    || CASE WHEN EXISTS (${bothEnds('1')}) THEN '両端を同じ試験の file が通ったが、同じ 1 件の試験とは限らない（試験ごとに測ると分かる）'
       ELSE '両端を通った試験が無い' END AS detail FROM ${seams}
   AND EXISTS (SELECT 1 FROM edges x WHERE x.kind = 'executed')
   AND NOT EXISTS (${bothEnds(`r.kind = 'scenario' OR (r.kind = 'test' AND (r.props ->> 'level') = 'case')`)})`,
 },
 'one-sided-state':{
  means:'DB とコードの片方にしか無い値',result:'矛盾',
  subjects:`SELECT id FROM nodes WHERE kind = 'state' AND props ->> 'held' = 'stored'`,
  sql:`SELECT id AS node,
    CASE WHEN props ->> 'in_db' THEN 'コードの ' || (props ->> 'rust') || ' に無い'
         ELSE 'DB の ' || (props ->> 'column') || ' に無い' END AS detail
   FROM nodes WHERE kind = 'state' AND props ->> 'held' = 'stored' AND props ->> 'rust' IS NOT NULL
     AND NOT (props ->> 'in_db' AND props ->> 'in_rust')`,
  unsure:`SELECT id AS node, '対応するコードの型を見つけられない' AS detail FROM nodes
   WHERE kind = 'state' AND props ->> 'held' = 'stored' AND props ->> 'rust' IS NULL`,
 },
 'one-sided-operation':{
  means:'API と道具の片方にしか無い操作、契約にあって経路の無い操作',result:'矛盾',
  subjects:`SELECT id FROM nodes WHERE kind = 'tool' OR (kind = 'operation' AND props ->> 'contract')`,
  sql:`
   SELECT id AS node, '道具も、出さない理由も無い' AS detail FROM nodes
   WHERE kind = 'operation' AND props ->> 'contract' AND NOT ${has(['exposes','excludes'],'to','nodes.id')}
   UNION ALL
   SELECT id, '契約にあるが、経路が無い' FROM nodes
   WHERE kind = 'operation' AND props ->> 'contract' AND NOT props ->> 'routed'
   UNION ALL
   SELECT e."from", '契約に無い操作を道具に出している: ' || e."to" FROM edges e JOIN nodes n ON n.id = e."to"
   WHERE e.kind = 'exposes' AND NOT n.props ->> 'contract'`,
 },
 'conflicting-rule':{
  means:'同じ条件で結果が違う規則',result:'矛盾',subjects:all('operation','tool'),
  sql:`
   SELECT t.id AS node, '読み取りの範囲で出しているが、' || p.id || ' は書き込みの範囲が要る' AS detail
   FROM nodes t JOIN edges r ON r.kind = 'requires' AND r."from" = t.id JOIN nodes p ON p.id = r."to"
   WHERE t.kind = 'tool' AND t.props ->> 'needs' = 'read' AND NOT p.props ->> 'read_only'
   UNION ALL
   SELECT o.id, '変更の操作なのに、読む許可（' || p.id || '）だけで通る'
   FROM nodes o JOIN edges r ON r.kind = 'requires' AND r."from" = o.id JOIN nodes p ON p.id = r."to"
   WHERE o.kind = 'operation' AND o.props ->> 'method' NOT IN ('GET', 'HEAD') AND p.props ->> 'read_only'
     AND NOT EXISTS (
       SELECT 1 FROM edges s JOIN nodes q ON q.id = s."to"
       WHERE s."from" = o.id AND s.kind = 'requires' AND NOT q.props ->> 'read_only'
     ) AND NOT ${mayCheck('o.id')}
   UNION ALL
   SELECT x."from", 'API の ' || x."to" || ' は ' || r."to" || ' を確かめるが、道具は確かめない'
   FROM edges x JOIN edges r ON r."from" = x."to" AND r.kind IN ('requires', 'narrows', 'checks')
   WHERE x.kind = 'exposes'
     AND NOT EXISTS (SELECT 1 FROM edges s WHERE s."from" = x."from" AND s.kind IN (r.kind, 'may_reach') AND s."to" = r."to")
   UNION ALL
   SELECT x."from", '道具は ' || r."to" || ' を確かめるが、API の ' || x."to" || ' は確かめない'
   FROM edges x JOIN edges r ON r."from" = x."from" AND r.kind IN ('requires', 'narrows', 'checks')
   WHERE x.kind = 'exposes'
     AND NOT EXISTS (SELECT 1 FROM edges s WHERE s."from" = x."to" AND s.kind IN (r.kind, 'may_reach') AND s."to" = r."to")
   UNION ALL
   SELECT x."from", x."to" || ' は、道具に出さないと宣言した操作' FROM edges x
   WHERE x.kind = 'exposes' AND ${has(['excludes'],'to','x."to"')}`,
  // Comparing a tool with the operation it exposes is undecided when either side has such a call, so neither is matched.
  unsure:`SELECT id AS node, '呼び先を決められない所の先で、ほかの規則も確かめるかもしれない' AS detail FROM nodes
   WHERE kind IN ('operation', 'tool') AND ${mayCheck('nodes.id')}
   UNION ALL
   SELECT n.id, '道具と操作の一方に、呼び先を決められない所があり、規則を比べられない' FROM nodes n
   WHERE n.kind IN ('operation', 'tool') AND NOT ${mayCheck('n.id')} AND (
     EXISTS (SELECT 1 FROM edges x WHERE x.kind = 'exposes' AND x."from" = n.id AND ${mayCheck('x."to"')})
     OR EXISTS (SELECT 1 FROM edges x WHERE x.kind = 'exposes' AND x."to" = n.id AND ${mayCheck('x."from"')}))`,
 },
 'uncalled-operation':{
  // A match here only says that some screen's code names the operation, not that a screen calls it.
  means:'どの画面のコードにも出てこない操作',result:'欠落',subjects:all('operation'),
  sql:`SELECT id AS node, '画面のコードに出てこない' AS detail FROM nodes
   WHERE kind = 'operation' AND NOT ${has(['may_call'],'to','nodes.id')}`,
 },
 'dependency-cycle':{
  means:'依存の循環',result:'矛盾',subjects:all('layer','service'),
  sql:`SELECT "from" AS node, '依存をたどると、自分に戻る' AS detail FROM dependencies WHERE "from" = "to"`,
 },
 'missing-setting':{
  means:'読むのに、渡していない設定',result:'欠落',subjects:`SELECT "to" AS id FROM edges WHERE kind = 'reads'`,
  sql:`SELECT id AS node, '値を渡す所が無い' AS detail FROM nodes
   WHERE kind = 'setting' AND ${has(['reads'],'to','nodes.id')} AND NOT ${has(['provides'],'to','nodes.id')}`,
 },
 'unread-setting':{
  means:'渡しているのに、読まない設定',result:'欠落',subjects:all('setting'),
  sql:`SELECT id AS node, '読む箇所が無い' AS detail FROM nodes
   WHERE kind = 'setting' AND NOT ${has(['reads'],'to','nodes.id')}`,
 },
 'open-port':{
  means:'自分の機械の外に開いた port',result:'矛盾',subjects:all('port'),
  sql:`SELECT id AS node, 'host の ' || (props ->> 'host') || ' で待ち受ける' AS detail FROM nodes
   WHERE kind = 'port' AND NOT props ->> 'loopback'`,
 },
 'unused-resource':{
  means:'どこからも使われない資源',result:'欠落',subjects:all('resource'),
  sql:`SELECT id AS node, '使う service が無い' AS detail FROM nodes
   WHERE kind = 'resource' AND NOT ${has(['uses'],'to','nodes.id')}`,
 },
};
