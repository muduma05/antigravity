import neo4j, { Driver } from "neo4j-driver";

const globalForNeo4j = globalThis as unknown as {
  neo4jDriver?: Driver;
};

/**
 * Returns a singleton Neo4j Driver configured for both local dev and Vercel serverless.
 */
export function getNeo4jDriver(): Driver {
  if (globalForNeo4j.neo4jDriver) {
    return globalForNeo4j.neo4jDriver;
  }

  const uri = process.env.NEO4J_URI;
  const username = process.env.NEO4J_USERNAME;
  const password = process.env.NEO4J_PASSWORD;

  if (!uri || !username || !password) {
    throw new Error(
      "Neo4j 환경변수(NEO4J_URI, NEO4J_USERNAME, NEO4J_PASSWORD)가 설정되지 않았습니다."
    );
  }

  const driver = neo4j.driver(uri, neo4j.auth.basic(username, password), {
    maxConnectionPoolSize: 10,
    connectionAcquisitionTimeout: 15_000,
    connectionTimeout: 10_000,
  });
  globalForNeo4j.neo4jDriver = driver;
  return driver;
}

export function getNeo4jDatabase(): string {
  return process.env.NEO4J_DATABASE || "neo4j";
}
