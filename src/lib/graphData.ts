import neo4j, { Node, Path, QueryResult, Relationship } from "neo4j-driver";
import { serializeNeo4jValue } from "@/lib/cypherGuard";
import { getNeo4jDatabase, getNeo4jDriver } from "@/lib/neo4j";

export interface GraphNode {
  id: string;
  label: string;
  name: string;
  properties: Record<string, unknown>;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  summary?: string;
}

function getElementId(entity: { elementId?: string; identity?: unknown }): string {
  if (typeof entity.elementId === "string" && entity.elementId.length > 0) {
    return entity.elementId;
  }
  return String(serializeNeo4jValue(entity.identity));
}

function addNode(map: Map<string, GraphNode>, node: Node) {
  const id = getElementId(node);
  if (map.has(id)) return;
  const props = serializeNeo4jValue(node.properties) as Record<string, unknown>;
  const label = node.labels[0] || String(props.class || "Node");
  const name = String(props.name || props.id || label);
  map.set(id, { id, label, name, properties: props });
}

function addEdge(map: Map<string, GraphEdge>, rel: Relationship) {
  const id = getElementId(rel);
  if (map.has(id)) return;
  const source =
    typeof rel.startNodeElementId === "string" && rel.startNodeElementId
      ? rel.startNodeElementId
      : String(serializeNeo4jValue(rel.start));
  const target =
    typeof rel.endNodeElementId === "string" && rel.endNodeElementId
      ? rel.endNodeElementId
      : String(serializeNeo4jValue(rel.end));
  map.set(id, { id, source, target, type: rel.type });
}

function walkValue(
  value: unknown,
  nodes: Map<string, GraphNode>,
  edges: Map<string, GraphEdge>
) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) walkValue(item, nodes, edges);
    return;
  }
  if (neo4j.isNode(value)) {
    addNode(nodes, value);
    return;
  }
  if (neo4j.isRelationship(value)) {
    addEdge(edges, value);
    return;
  }
  if (neo4j.isPath(value)) {
    const path = value as Path;
    addNode(nodes, path.start);
    addNode(nodes, path.end);
    for (const seg of path.segments) {
      addNode(nodes, seg.start);
      addNode(nodes, seg.end);
      addEdge(edges, seg.relationship);
    }
    return;
  }
}

/**
 * Extracts Neo4j nodes and edges directly returned inside a QueryResult.
 */
export function extractGraphFromResult(result: QueryResult): GraphData {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();

  for (const record of result.records) {
    for (const key of record.keys) {
      walkValue(record.get(key), nodes, edges);
    }
  }

  const validEdges = Array.from(edges.values()).filter(
    (e) => nodes.has(e.source) && nodes.has(e.target)
  );

  return {
    nodes: Array.from(nodes.values()),
    edges: validEdges,
  };
}

function collectCandidateNames(records: Record<string, unknown>[]): {
  names: string[];
  years: number[];
} {
  const names = new Set<string>();
  const years = new Set<number>();

  const visit = (val: unknown) => {
    if (typeof val === "string") {
      const cleaned = val.trim();
      if (cleaned.length >= 2 && cleaned.length <= 60) {
        names.add(cleaned);
      }
    } else if (typeof val === "number" && (val === 2025 || val === 2026)) {
      years.add(val);
    } else if (Array.isArray(val)) {
      for (const item of val) visit(item);
    } else if (val && typeof val === "object") {
      for (const v of Object.values(val as Record<string, unknown>)) visit(v);
    }
  };

  for (const row of records.slice(0, 40)) {
    visit(row);
  }

  return {
    names: Array.from(names).slice(0, 45),
    years: Array.from(years),
  };
}

/**
 * Hydrates a real Neo4j subgraph for tabular Cypher results by matching
 * entity names/attributes back to AuraDB nodes and their 1-hop festival paths.
 */
export async function hydrateSubgraphFromRecords(
  records: Record<string, unknown>[]
): Promise<GraphData> {
  if (records.length === 0) {
    return { nodes: [], edges: [], summary: "조회된 그래프 노드가 없습니다." };
  }

  const { names, years } = collectCandidateNames(records);
  if (names.length === 0 && years.length === 0) {
    return fetchDefaultOverviewGraph();
  }

  const driver = getNeo4jDriver();
  const session = driver.session({ database: getNeo4jDatabase() });

  try {
    const query = `
      MATCH (n)
      WHERE n.name IN $names
         OR (n:연예인 AND n.genre IN $names)
         OR (n:학생참여주체 AND trim(n.orgType) IN $names)
         OR (n:조직 AND n.industry IN $names)
      WITH collect(DISTINCT n)[0..42] AS matched
      UNWIND matched AS m
      OPTIONAL MATCH p1 = (f:축제)-[:HAS_DAY]->(d:일자)<-[r]-(m)
      WHERE size($years) = 0 OR f.year IN $years
      OPTIONAL MATCH p2 = (m)-[:HAS_DAY]->(d2:일자)
      RETURN m, p1, p2
      LIMIT 140
    `;

    const res = await session.executeRead((tx) =>
      tx.run(query, { names, years })
    );
    const graph = extractGraphFromResult(res);
    if (graph.nodes.length > 0) {
      return {
        ...graph,
        summary: `검색 결과와 연결된 실제 AuraDB 서브그래프 (${graph.nodes.length}개 노드, ${graph.edges.length}개 관계)`,
      };
    }

    return fetchDefaultOverviewGraph();
  } finally {
    await session.close();
  }
}

/**
 * Fetches a balanced initial festival graph (2 festivals, 6 days,
 * and representative performers & organizations) for first load.
 */
export async function fetchDefaultOverviewGraph(): Promise<GraphData> {
  const driver = getNeo4jDriver();
  const session = driver.session({ database: getNeo4jDatabase() });

  try {
    const query = `
      MATCH p1 = (f:축제)-[:HAS_DAY]->(d:일자)
      OPTIONAL MATCH p2 = (a:연예인)-[:PERFORMED_IN]->(d)
      WITH p1, collect(p2)[0..4] AS artistPaths, d
      OPTIONAL MATCH p3 = (o:조직)-[:OPERATED_BOOTH_IN]->(d)
      WITH p1, artistPaths, collect(p3)[0..2] AS orgPaths, d
      OPTIONAL MATCH p4 = (s:학생참여주체)-[:PERFORMED_IN|OPERATED_BOOTH_IN]->(d)
      RETURN p1, artistPaths, orgPaths, collect(p4)[0..2] AS studentPaths
    `;
    const res = await session.executeRead((tx) => tx.run(query));
    const graph = extractGraphFromResult(res);
    return {
      ...graph,
      summary: `석탑대동제(2025 KUdyssey · 2026 Kulimax) 대표 지식그래프 미리보기 (${graph.nodes.length}개 노드, ${graph.edges.length}개 관계)`,
    };
  } finally {
    await session.close();
  }
}
