-- Q6 再現の成功・失敗・不能：Run(:id)をREPRODUCESするReproductionごとに、REPRODUCTION_RESULTのRun（無ければNULL）と
-- 判定（statusがNULLならunknown）。
-- part: reproductions id:uuid new_run_id:uuid verdict:typed
SELECT DISTINCT p.id, n.id AS new_run_id, COALESCE(p.status, 'unknown') AS verdict FROM records u
CROSS JOIN links l ON l.target_id = u.id AND l.relation = 'REPRODUCES'
CROSS JOIN records p ON p.id = l.source_id AND p.kind = 'Reproduction'
LEFT JOIN (links l2 JOIN records n ON n.id = l2.target_id AND n.kind = 'Run')
  ON l2.source_id = p.id AND l2.relation = 'REPRODUCTION_RESULT'
WHERE u.id = :id AND u.kind = 'Run'
