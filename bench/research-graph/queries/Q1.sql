-- Q1 根拠の生データへ遡る：Claim(:id)を支持・反証するEvidenceとそのlink、Evidenceから来歴（DERIVED_FROM）を1..8辺辿った記録、そのうちArtifact。
-- 再帰の結合はCROSS JOINで順序を固定する（ADR 0003の知見：plannerが索引を使わない結合順を選ぶことがある）。
-- part: evidence id:uuid polarity:typed link_id:uuid
SELECT l.source_id AS id,
       CASE l.relation WHEN 'SUPPORTS' THEN 'supports' ELSE 'contradicts' END AS polarity,
       l.id AS link_id
FROM records c
CROSS JOIN links l ON l.target_id = c.id AND l.relation IN ('SUPPORTS', 'CONTRADICTS')
CROSS JOIN records e ON e.id = l.source_id AND e.kind = 'Evidence'
WHERE c.id = :id AND c.kind = 'Claim'
-- part: upstream id:uuid
WITH RECURSIVE ev(id) AS (
  SELECT DISTINCT l.source_id FROM records c
  CROSS JOIN links l ON l.target_id = c.id AND l.relation IN ('SUPPORTS', 'CONTRADICTS')
  CROSS JOIN records e ON e.id = l.source_id AND e.kind = 'Evidence'
  WHERE c.id = :id AND c.kind = 'Claim'
),
up(id, depth) AS (
  SELECT l.target_id, 1 FROM ev CROSS JOIN links l ON l.source_id = ev.id AND l.relation = 'DERIVED_FROM'
  UNION
  SELECT l.target_id, up.depth + 1 FROM up CROSS JOIN links l ON l.source_id = up.id AND l.relation = 'DERIVED_FROM' WHERE up.depth < 8
)
SELECT DISTINCT id FROM up
-- part: artifacts id:uuid
WITH RECURSIVE ev(id) AS (
  SELECT DISTINCT l.source_id FROM records c
  CROSS JOIN links l ON l.target_id = c.id AND l.relation IN ('SUPPORTS', 'CONTRADICTS')
  CROSS JOIN records e ON e.id = l.source_id AND e.kind = 'Evidence'
  WHERE c.id = :id AND c.kind = 'Claim'
),
up(id, depth) AS (
  SELECT l.target_id, 1 FROM ev CROSS JOIN links l ON l.source_id = ev.id AND l.relation = 'DERIVED_FROM'
  UNION
  SELECT l.target_id, up.depth + 1 FROM up CROSS JOIN links l ON l.source_id = up.id AND l.relation = 'DERIVED_FROM' WHERE up.depth < 8
)
SELECT DISTINCT up.id FROM up CROSS JOIN records r ON r.id = up.id WHERE r.kind = 'Artifact'
