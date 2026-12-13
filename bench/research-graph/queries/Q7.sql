-- Q7 実行者別の比較：Experiment(:id)のRunのexecutor_id（NULL・Unicodeを正規化しない）、Run、RunがPRODUCEDしたMetricと値（型を保つ）。
-- part: metrics executor_id:typed run_id:uuid metric_id:uuid value:typed
SELECT DISTINCT u.executor_id, u.id AS run_id, m.id AS metric_id, m.value FROM records x
CROSS JOIN links l ON l.source_id = x.id AND l.relation = 'EXECUTED_AS'
CROSS JOIN records u ON u.id = l.target_id AND u.kind = 'Run'
CROSS JOIN links l2 ON l2.source_id = u.id AND l2.relation = 'PRODUCED'
CROSS JOIN records m ON m.id = l2.target_id AND m.kind = 'Metric'
WHERE x.id = :id AND x.kind = 'Experiment'
