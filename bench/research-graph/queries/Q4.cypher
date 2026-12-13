// Q4 同条件・関連の過去研究（定義はQ4.sqlと同じ。向きを問わない可変長1..3）。
// part: researches id:uuid
MATCH (r:Research {record_id: $id})-[:REFERENCES*1..3]-(o:Research)
WHERE o.record_id <> $id
RETURN DISTINCT o.record_id
