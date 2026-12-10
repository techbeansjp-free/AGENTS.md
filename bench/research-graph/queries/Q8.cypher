// Q8 未検証・矛盾・欠損（定義はQ8.sqlと同じ）。存在判定はOPTIONAL MATCHとcountで書く。
// part: unsupported id:uuid
MATCH (c:Claim {research_id: $rid})
OPTIONAL MATCH (c)<-[s:SUPPORTS]-(:Evidence)
WITH c, count(s) AS ns WHERE ns = 0
RETURN c.record_id
// part: contested id:uuid
MATCH (c:Claim {research_id: $rid})
OPTIONAL MATCH (c)<-[s:SUPPORTS]-(:Evidence)
WITH c, count(s) AS ns
OPTIONAL MATCH (c)<-[x:CONTRADICTS]-(:Evidence)
WITH c, ns, count(x) AS nx WHERE ns > 0 AND nx > 0
RETURN c.record_id
// part: cycle id:uuid
MATCH (n {research_id: $rid})-[:DERIVED_FROM*1..8]->(n)
RETURN DISTINCT n.record_id
// part: no_artifact id:uuid
MATCH (e:Evidence {research_id: $rid})
OPTIONAL MATCH (e)-[:DERIVED_FROM*1..8]->(a:Artifact)
WITH e, count(a) AS na WHERE na = 0
RETURN e.record_id
