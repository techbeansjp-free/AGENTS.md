// Q7 実行者別の比較（定義はQ7.sqlと同じ）。
// part: metrics executor_id:typed run_id:uuid metric_id:uuid value:typed
MATCH (x:Experiment {record_id: $id})-[:EXECUTED_AS]->(u:Run)-[:PRODUCED]->(m:Metric)
RETURN DISTINCT u.executor_id, u.record_id, m.record_id, m.value
