-- Q2 採用理由の逆引き：Decision(:id)へINFORMSするClaim、ClaimのEVALUATED_AGAINST先のCriterion、Claimを支持・反証するEvidence、
-- Evidenceから来歴を1..8辺辿った記録、DecisionがAUTHORIZESするImplementationRef。
-- part: claims id:uuid
SELECT DISTINCT c.id FROM records d
CROSS JOIN links l ON l.target_id = d.id AND l.relation = 'INFORMS'
CROSS JOIN records c ON c.id = l.source_id AND c.kind = 'Claim'
WHERE d.id = :id AND d.kind = 'Decision'
-- part: criteria id:uuid
SELECT DISTINCT k.id FROM records d
CROSS JOIN links l ON l.target_id = d.id AND l.relation = 'INFORMS'
CROSS JOIN records c ON c.id = l.source_id AND c.kind = 'Claim'
CROSS JOIN links l2 ON l2.source_id = c.id AND l2.relation = 'EVALUATED_AGAINST'
CROSS JOIN records k ON k.id = l2.target_id AND k.kind = 'Criterion'
WHERE d.id = :id AND d.kind = 'Decision'
-- part: evidence id:uuid
SELECT DISTINCT e.id FROM records d
CROSS JOIN links l ON l.target_id = d.id AND l.relation = 'INFORMS'
CROSS JOIN records c ON c.id = l.source_id AND c.kind = 'Claim'
CROSS JOIN links l2 ON l2.target_id = c.id AND l2.relation IN ('SUPPORTS', 'CONTRADICTS')
CROSS JOIN records e ON e.id = l2.source_id AND e.kind = 'Evidence'
WHERE d.id = :id AND d.kind = 'Decision'
-- part: upstream id:uuid
WITH RECURSIVE ev(id) AS (
  SELECT DISTINCT e.id FROM records d
  CROSS JOIN links l ON l.target_id = d.id AND l.relation = 'INFORMS'
  CROSS JOIN records c ON c.id = l.source_id AND c.kind = 'Claim'
  CROSS JOIN links l2 ON l2.target_id = c.id AND l2.relation IN ('SUPPORTS', 'CONTRADICTS')
  CROSS JOIN records e ON e.id = l2.source_id AND e.kind = 'Evidence'
  WHERE d.id = :id AND d.kind = 'Decision'
),
up(id, depth) AS (
  SELECT l.target_id, 1 FROM ev CROSS JOIN links l ON l.source_id = ev.id AND l.relation = 'DERIVED_FROM'
  UNION
  SELECT l.target_id, up.depth + 1 FROM up CROSS JOIN links l ON l.source_id = up.id AND l.relation = 'DERIVED_FROM' WHERE up.depth < 8
)
SELECT DISTINCT id FROM up
-- part: implementation id:uuid
SELECT DISTINCT i.id FROM records d
CROSS JOIN links l ON l.source_id = d.id AND l.relation = 'AUTHORIZES'
CROSS JOIN records i ON i.id = l.target_id AND i.kind = 'ImplementationRef'
WHERE d.id = :id AND d.kind = 'Decision'
