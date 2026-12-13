-- Q4 同条件・関連の過去研究：Research(:id)からREFERENCESを向きを問わず1..3辺辿って到達するResearch（自分を除く）。
-- 途中の記録の種別は問わない。引用の循環・自己引用・重複辺を含みうるので、深さで打ち切りUNIONで重複を除く。
-- part: researches id:uuid
WITH RECURSIVE nb(id, depth) AS (
  SELECT :id, 0 WHERE EXISTS (SELECT 1 FROM records WHERE id = :id AND kind = 'Research')
  UNION
  SELECT l.target_id, nb.depth + 1 FROM nb CROSS JOIN links l ON l.source_id = nb.id AND l.relation = 'REFERENCES' WHERE nb.depth < 3
  UNION
  SELECT l.source_id, nb.depth + 1 FROM nb CROSS JOIN links l ON l.target_id = nb.id AND l.relation = 'REFERENCES' WHERE nb.depth < 3
)
SELECT DISTINCT nb.id FROM nb CROSS JOIN records r ON r.id = nb.id
WHERE nb.depth >= 1 AND r.kind = 'Research' AND nb.id <> :id
