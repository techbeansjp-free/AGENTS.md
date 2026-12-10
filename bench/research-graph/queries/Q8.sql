-- Q8 未検証・矛盾・欠損：研究(:rid)に属する記録のうち、
-- unsupported：EvidenceからのSUPPORTSが無いClaim。contested：SUPPORTSとCONTRADICTSの両方を受けるClaim。
-- cycle：DERIVED_FROMを1..8辺辿って自分に戻る記録（来歴の循環は不正）。no_artifact：DERIVED_FROMを1..8辺でArtifactに届かないEvidence。
-- part: unsupported id:uuid
SELECT c.id FROM records c WHERE c.research_id = :rid AND c.kind = 'Claim'
  AND NOT EXISTS (SELECT 1 FROM links l JOIN records e ON e.id = l.source_id AND e.kind = 'Evidence' WHERE l.target_id = c.id AND l.relation = 'SUPPORTS')
-- part: contested id:uuid
SELECT c.id FROM records c WHERE c.research_id = :rid AND c.kind = 'Claim'
  AND EXISTS (SELECT 1 FROM links l JOIN records e ON e.id = l.source_id AND e.kind = 'Evidence' WHERE l.target_id = c.id AND l.relation = 'SUPPORTS')
  AND EXISTS (SELECT 1 FROM links l JOIN records e ON e.id = l.source_id AND e.kind = 'Evidence' WHERE l.target_id = c.id AND l.relation = 'CONTRADICTS')
-- part: cycle id:uuid
WITH RECURSIVE walk(start, id, depth) AS (
  SELECT r.id, l.target_id, 1 FROM records r CROSS JOIN links l ON l.source_id = r.id AND l.relation = 'DERIVED_FROM' WHERE r.research_id = :rid
  UNION
  SELECT walk.start, l.target_id, walk.depth + 1 FROM walk CROSS JOIN links l ON l.source_id = walk.id AND l.relation = 'DERIVED_FROM' WHERE walk.depth < 8
)
SELECT DISTINCT start AS id FROM walk WHERE id = start
-- part: no_artifact id:uuid
WITH RECURSIVE walk(start, id, depth) AS (
  SELECT e.id, l.target_id, 1 FROM records e CROSS JOIN links l ON l.source_id = e.id AND l.relation = 'DERIVED_FROM' WHERE e.research_id = :rid AND e.kind = 'Evidence'
  UNION
  SELECT walk.start, l.target_id, walk.depth + 1 FROM walk CROSS JOIN links l ON l.source_id = walk.id AND l.relation = 'DERIVED_FROM' WHERE walk.depth < 8
)
SELECT e.id FROM records e WHERE e.research_id = :rid AND e.kind = 'Evidence'
  AND NOT EXISTS (SELECT 1 FROM walk CROSS JOIN records a ON a.id = walk.id WHERE walk.start = e.id AND a.kind = 'Artifact')
