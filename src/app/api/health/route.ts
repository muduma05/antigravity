import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { getNeo4jDatabase, getNeo4jDriver } from "@/lib/neo4j";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Verifies connectivity to Neo4j AuraDB (read-only) and Gemini configuration,
 * returning live node and relationship counts for the Data Scope panel.
 */
export async function GET() {
  const status: {
    ok: boolean;
    neo4j: {
      connected: boolean;
      database: string;
      nodeCount?: number;
      relationshipCount?: number;
      labels?: string[];
      labelCounts?: Record<string, number>;
      relTypeCounts?: Record<string, number>;
      error?: string;
    };
    gemini: {
      configured: boolean;
      clientReady: boolean;
      error?: string;
    };
  } = {
    ok: false,
    neo4j: {
      connected: false,
      database: getNeo4jDatabase(),
    },
    gemini: {
      configured: Boolean(process.env.GEMINI_API_KEY),
      clientReady: false,
    },
  };

  try {
    const driver = getNeo4jDriver();
    await driver.verifyConnectivity();
    const session = driver.session({ database: getNeo4jDatabase() });
    try {
      const labelRes = await session.executeRead((tx) =>
        tx.run(
          "MATCH (n) UNWIND labels(n) AS label RETURN label, count(n) AS cnt ORDER BY cnt DESC"
        )
      );
      const relRes = await session.executeRead((tx) =>
        tx.run(
          "MATCH ()-[r]->() RETURN type(r) AS relType, count(r) AS cnt ORDER BY cnt DESC"
        )
      );

      const labelCounts: Record<string, number> = {};
      let nodeCount = 0;
      for (const r of labelRes.records) {
        const label = String(r.get("label"));
        const cnt = r.get("cnt")?.toNumber?.() ?? 0;
        labelCounts[label] = cnt;
        nodeCount += cnt;
      }

      const relTypeCounts: Record<string, number> = {};
      let relationshipCount = 0;
      for (const r of relRes.records) {
        const relType = String(r.get("relType"));
        const cnt = r.get("cnt")?.toNumber?.() ?? 0;
        relTypeCounts[relType] = cnt;
        relationshipCount += cnt;
      }

      status.neo4j.connected = true;
      status.neo4j.nodeCount = nodeCount;
      status.neo4j.relationshipCount = relationshipCount;
      status.neo4j.labels = Object.keys(labelCounts);
      status.neo4j.labelCounts = labelCounts;
      status.neo4j.relTypeCounts = relTypeCounts;
    } finally {
      await session.close();
    }
  } catch (err) {
    status.neo4j.error =
      err instanceof Error
        ? err.message
        : "Neo4j 연결 확인 중 오류가 발생했습니다.";
  }

  try {
    if (process.env.GEMINI_API_KEY) {
      new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      status.gemini.clientReady = true;
    } else {
      status.gemini.error = "GEMINI_API_KEY가 설정되지 않았습니다.";
    }
  } catch (err) {
    status.gemini.error =
      err instanceof Error
        ? err.message
        : "Gemini 클라이언트 초기화 중 오류가 발생했습니다.";
  }

  status.ok = status.neo4j.connected && status.gemini.clientReady;
  return NextResponse.json(status, { status: status.ok ? 200 : 503 });
}
