// Q2 採用理由の逆引き（定義はQ2.sqlと同じ）。
// part: claims id:uuid
MATCH (d:Decision {record_id: $id})<-[:INFORMS]-(c:Claim)
RETURN DISTINCT c.record_id
// part: criteria id:uuid
MATCH (d:Decision {record_id: $id})<-[:INFORMS]-(c:Claim)-[:EVALUATED_AGAINST]->(k:Criterion)
RETURN DISTINCT k.record_id
// part: evidence id:uuid
MATCH (d:Decision {record_id: $id})<-[:INFORMS]-(c:Claim)<-[:SUPPORTS|CONTRADICTS]-(e:Evidence)
RETURN DISTINCT e.record_id
// part: upstream id:uuid
MATCH (d:Decision {record_id: $id})<-[:INFORMS]-(c:Claim)<-[:SUPPORTS|CONTRADICTS]-(e:Evidence)-[:DERIVED_FROM*1..8]->(u)
RETURN DISTINCT u.record_id
// part: implementation id:uuid
MATCH (d:Decision {record_id: $id})-[:AUTHORIZES]->(i:ImplementationRef)
RETURN DISTINCT i.record_id
