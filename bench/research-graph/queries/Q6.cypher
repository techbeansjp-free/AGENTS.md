// Q6 再現の成功・失敗・不能（定義はQ6.sqlと同じ）。
// part: reproductions id:uuid new_run_id:uuid verdict:typed
MATCH (u:Run {record_id: $id})<-[:REPRODUCES]-(p:Reproduction)
OPTIONAL MATCH (p)-[:REPRODUCTION_RESULT]->(n:Run)
RETURN DISTINCT p.record_id, n.record_id, coalesce(p.status, 'unknown')
