-- Q3 失敗・除外・不確定：Research(:id)からDEFINES→Protocol→PLANS→Experiment→EXECUTED_AS→Runを辿り、
-- statusがfailed・excluded・inconclusive・abortedのRunと、statusがNULL（unknownとして出す）のRun。欠測を成功にしない。
-- part: runs id:uuid status:typed
SELECT DISTINCT u.id, COALESCE(u.status, 'unknown') AS status FROM records r
CROSS JOIN links l1 ON l1.source_id = r.id AND l1.relation = 'DEFINES'
CROSS JOIN records p ON p.id = l1.target_id AND p.kind = 'Protocol'
CROSS JOIN links l2 ON l2.source_id = p.id AND l2.relation = 'PLANS'
CROSS JOIN records x ON x.id = l2.target_id AND x.kind = 'Experiment'
CROSS JOIN links l3 ON l3.source_id = x.id AND l3.relation = 'EXECUTED_AS'
CROSS JOIN records u ON u.id = l3.target_id AND u.kind = 'Run'
WHERE r.id = :id AND r.kind = 'Research'
  AND COALESCE(u.status, 'unknown') IN ('failed', 'excluded', 'inconclusive', 'aborted', 'unknown')
