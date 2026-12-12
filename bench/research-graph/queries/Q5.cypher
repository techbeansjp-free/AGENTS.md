// Q5 撤回の影響範囲（定義はQ5.sqlと同じ。*0..8の0辺は:id自身を含めるため）。
// part: derived id:uuid
MATCH (x {record_id: $id})<-[:DERIVED_FROM*1..8]-(n)
RETURN DISTINCT n.record_id
// part: evidence id:uuid
MATCH (x {record_id: $id})<-[:DERIVED_FROM*0..8]-(e:Evidence)
RETURN DISTINCT e.record_id
// part: claims id:uuid
MATCH (x {record_id: $id})<-[:DERIVED_FROM*0..8]-(e:Evidence)-[:SUPPORTS|CONTRADICTS]->(c:Claim)
RETURN DISTINCT c.record_id
// part: decisions id:uuid
MATCH (x {record_id: $id})<-[:DERIVED_FROM*0..8]-(e:Evidence)-[:SUPPORTS|CONTRADICTS]->(c:Claim)-[:INFORMS]->(d:Decision)
RETURN DISTINCT d.record_id
// part: implementation id:uuid
MATCH (x {record_id: $id})<-[:DERIVED_FROM*0..8]-(e:Evidence)-[:SUPPORTS|CONTRADICTS]->(c:Claim)-[:INFORMS]->(d:Decision)-[:AUTHORIZES]->(i:ImplementationRef)
RETURN DISTINCT i.record_id
