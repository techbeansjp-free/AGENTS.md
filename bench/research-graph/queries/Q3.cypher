// Q3 失敗・除外・不確定（定義はQ3.sqlと同じ）。
// part: runs id:uuid status:typed
MATCH (r:Research {record_id: $id})-[:DEFINES]->(:Protocol)-[:PLANS]->(:Experiment)-[:EXECUTED_AS]->(u:Run)
WITH DISTINCT u, coalesce(u.status, 'unknown') AS st
WHERE st IN ['failed', 'excluded', 'inconclusive', 'aborted', 'unknown']
RETURN u.record_id, st
