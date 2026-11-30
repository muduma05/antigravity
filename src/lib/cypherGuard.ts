import neo4j from "neo4j-driver";

const FORBIDDEN_KEYWORDS = [
  "CREATE",
  "MERGE",
  "DELETE",
  "DETACH",
  "SET",
  "REMOVE",
  "DROP",
  "FOREACH",
  "LOAD",
  "ALTER",
  "GRANT",
  "DENY",
  "REVOKE",
  "TERMINATE",
];

const FORBIDDEN_CALL_PREFIXES = [
  "dbms.",
  "db.create",
  "db.index",
  "apoc.create",
  "apoc.merge",
  "apoc.refactor",
  "apoc.periodic",
  "apoc.load",
  "apoc.export",
  "apoc.import",
  "apoc.cypher.doit",
];

/**
 * Strips Cypher comments and quoted string literals so keyword validation
 * does not false-positive on Korean/English text inside quotes.
 */
function stripStringsAndComments(cypher: string): string {
  return cypher
    .replace(/\/\/.*$/gm, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:\\.|[^'\\])*'/g, "''")
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/`(?:\\.|[^`\\])*`/g, "``");
}

/**
 * Validates that a Cypher query is strictly read-only.
 * Throws an Error with a Korean message if any write or unsafe operation is detected.
 */
export function assertReadOnlyCypher(rawCypher: string): string {
  const trimmed = rawCypher.trim().replace(/;+\s*$/, "");
  if (!trimmed) {
    throw new Error("생성된 Cypher 쿼리가 비어 있습니다.");
  }

  const sanitized = stripStringsAndComments(trimmed);

  for (const kw of FORBIDDEN_KEYWORDS) {
    const regex = new RegExp(`\\b${kw}\\b`, "i");
    if (regex.test(sanitized)) {
      throw new Error(
        `읽기 전용 정책에 따라 '${kw}' 키워드가 포함된 쿼리는 실행할 수 없습니다.`
      );
    }
  }

  const lowerSanitized = sanitized.toLowerCase();
  for (const prefix of FORBIDDEN_CALL_PREFIXES) {
    if (lowerSanitized.includes(prefix)) {
      throw new Error(
        `읽기 전용 정책에 따라 '${prefix}' 프로시저 호출은 허용되지 않습니다.`
      );
    }
  }

  if (!/\b(MATCH|RETURN|CALL|UNWIND|WITH)\b/i.test(sanitized)) {
    throw new Error("유효한 읽기 전용 Cypher 쿼리 형식이 아닙니다.");
  }

  return trimmed;
}

/**
 * Recursively converts Neo4j driver values (Integer, Node, Relationship, Path)
 * into plain JSON-serializable objects.
 */
export function serializeNeo4jValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (neo4j.isInt(value)) {
    return value.inSafeRange() ? value.toNumber() : value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(serializeNeo4jValue);
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if ("properties" in record && "labels" in record) {
      return {
        labels: record.labels,
        properties: serializeNeo4jValue(record.properties),
      };
    }
    if ("properties" in record && "type" in record) {
      return {
        type: record.type,
        properties: serializeNeo4jValue(record.properties),
      };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) {
      out[k] = serializeNeo4jValue(v);
    }
    return out;
  }
  return value;
}
