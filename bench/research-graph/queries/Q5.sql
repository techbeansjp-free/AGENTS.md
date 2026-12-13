-- Q5 撤回の影響範囲：記録(:id)を来歴（DERIVED_FROM）の逆向きに1..8辺辿った記録（derived）。
-- そのうちのEvidenceと、:id自身がEvidenceならそれ（evidence）。それらがSUPPORTS・CONTRADICTSするClaim、
-- ClaimがINFORMSするDecision、DecisionがAUTHORIZESするImplementationRef。
-- 逆向きの再帰はlinks_by_targetを使う。CROSS JOINで結合順を固定し、run.mjsがEXPLAIN QUERY PLANで確かめる。
-- part: derived id:uuid
WITH RECURSIVE dn(id, depth) AS (
  SELECT l.source_id, 1 FROM links l WHERE l.target_id = :id AND l.relation = 'DERIVED_FROM'
  UNION
  SELECT l.source_id, dn.depth + 1 FROM dn CROSS JOIN links l ON l.target_id = dn.id AND l.relation = 'DERIVED_FROM' WHERE dn.depth < 8
)
SELECT DISTINCT id FROM dn
-- part: evidence id:uuid
WITH RECURSIVE dn(id, depth) AS (
  SELECT id, 0 FROM records WHERE id = :id
  UNION
  SELECT l.source_id, dn.depth + 1 FROM dn CROSS JOIN links l ON l.target_id = dn.id AND l.relation = 'DERIVED_FROM' WHERE dn.depth < 8
)
SELECT DISTINCT dn.id FROM dn CROSS JOIN records e ON e.id = dn.id WHERE e.kind = 'Evidence'
-- part: claims id:uuid
WITH RECURSIVE dn(id, depth) AS (
  SELECT id, 0 FROM records WHERE id = :id
  UNION
  SELECT l.source_id, dn.depth + 1 FROM dn CROSS JOIN links l ON l.target_id = dn.id AND l.relation = 'DERIVED_FROM' WHERE dn.depth < 8
),
ev(id) AS (SELECT DISTINCT dn.id FROM dn CROSS JOIN records e ON e.id = dn.id WHERE e.kind = 'Evidence')
SELECT DISTINCT c.id FROM ev
CROSS JOIN links l ON l.source_id = ev.id AND l.relation IN ('SUPPORTS', 'CONTRADICTS')
CROSS JOIN records c ON c.id = l.target_id AND c.kind = 'Claim'
-- part: decisions id:uuid
WITH RECURSIVE dn(id, depth) AS (
  SELECT id, 0 FROM records WHERE id = :id
  UNION
  SELECT l.source_id, dn.depth + 1 FROM dn CROSS JOIN links l ON l.target_id = dn.id AND l.relation = 'DERIVED_FROM' WHERE dn.depth < 8
),
ev(id) AS (SELECT DISTINCT dn.id FROM dn CROSS JOIN records e ON e.id = dn.id WHERE e.kind = 'Evidence')
SELECT DISTINCT d.id FROM ev
CROSS JOIN links l ON l.source_id = ev.id AND l.relation IN ('SUPPORTS', 'CONTRADICTS')
CROSS JOIN records c ON c.id = l.target_id AND c.kind = 'Claim'
CROSS JOIN links l2 ON l2.source_id = c.id AND l2.relation = 'INFORMS'
CROSS JOIN records d ON d.id = l2.target_id AND d.kind = 'Decision'
-- part: implementation id:uuid
WITH RECURSIVE dn(id, depth) AS (
  SELECT id, 0 FROM records WHERE id = :id
  UNION
  SELECT l.source_id, dn.depth + 1 FROM dn CROSS JOIN links l ON l.target_id = dn.id AND l.relation = 'DERIVED_FROM' WHERE dn.depth < 8
),
ev(id) AS (SELECT DISTINCT dn.id FROM dn CROSS JOIN records e ON e.id = dn.id WHERE e.kind = 'Evidence')
SELECT DISTINCT i.id FROM ev
CROSS JOIN links l ON l.source_id = ev.id AND l.relation IN ('SUPPORTS', 'CONTRADICTS')
CROSS JOIN records c ON c.id = l.target_id AND c.kind = 'Claim'
CROSS JOIN links l2 ON l2.source_id = c.id AND l2.relation = 'INFORMS'
CROSS JOIN records d ON d.id = l2.target_id AND d.kind = 'Decision'
CROSS JOIN links l3 ON l3.source_id = d.id AND l3.relation = 'AUTHORIZES'
CROSS JOIN records i ON i.id = l3.target_id AND i.kind = 'ImplementationRef'
