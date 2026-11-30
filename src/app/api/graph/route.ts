import { NextResponse } from "next/server";
import { fetchDefaultOverviewGraph } from "@/lib/graphData";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Returns a balanced overview subgraph of the 2025·2026 Seoktap Daedongje knowledge graph.
 */
export async function GET() {
  try {
    const graph = await fetchDefaultOverviewGraph();
    return NextResponse.json(graph);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "초기 지식그래프 조회 중 오류가 발생했습니다.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
