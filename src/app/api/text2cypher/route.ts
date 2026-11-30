import { NextRequest, NextResponse } from "next/server";
import { runTextToCypher } from "@/lib/graphrag";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Translates Korean natural language into a read-only Cypher query,
 * executes it on AuraDB, and returns both records and graph visualization data.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { question?: unknown };
    const question =
      typeof body.question === "string" ? body.question.trim() : "";

    if (!question) {
      return NextResponse.json(
        { error: "변환할 자연어 질문을 입력해 주세요." },
        { status: 400 }
      );
    }

    const result = await runTextToCypher(question);
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Text2Cypher 처리 중 오류가 발생했습니다.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
