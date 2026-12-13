// Q1 根拠の生データへ遡る（定義はQ1.sqlと同じ。可変長の関係は1..8辺）。
// part: evidence id:uuid polarity:typed link_id:uuid
MATCH (c:Claim {record_id: $id})<-[r:SUPPORTS|CONTRADICTS]-(e:Evidence)
RETURN e.record_id, CASE type(r) WHEN 'SUPPORTS' THEN 'supports' ELSE 'contradicts' END, r.link_id
// part: upstream id:uuid
MATCH (c:Claim {record_id: $id})<-[:SUPPORTS|CONTRADICTS]-(e:Evidence)-[:DERIVED_FROM*1..8]->(u)
RETURN DISTINCT u.record_id
// part: artifacts id:uuid
MATCH (c:Claim {record_id: $id})<-[:SUPPORTS|CONTRADICTS]-(e:Evidence)-[:DERIVED_FROM*1..8]->(u:Artifact)
RETURN DISTINCT u.record_id
