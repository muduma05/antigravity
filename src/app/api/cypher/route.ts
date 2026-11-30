import { NextRequest, NextResponse } from "next/server";
import { runDirectReadCypher } from "@/lib/graphrag";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Executes a user-edited read-only Cypher query against AuraDB
 * and returns both tabular records and hydrated graph nodes/edges.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { cypher?: unknown };
    const cypher = typeof body.cypher === "string" ? body.cypher.trim() : "";

    if (!cypher) {
      return NextResponse.json(
        { error: "실행할 Cypher 쿼리를 입력해 주세요." },
        { status: 400 }
      );
    }

    const result = await runDirectReadCypher(cypher);
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Cypher 실행 중 오류가 발생했습니다.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
