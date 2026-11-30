import { NextRequest, NextResponse } from "next/server";
import { ChatTurn, runGraphRagQuestion } from "@/lib/graphrag";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface ChatRequestBody {
  question?: unknown;
  history?: unknown;
}

/**
 * Handles GraphRAG chatbot queries by translating Korean questions into
 * read-only Cypher queries against Neo4j AuraDB and synthesizing grounded answers.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as ChatRequestBody;
    const question =
      typeof body.question === "string" ? body.question.trim() : "";

    if (!question) {
      return NextResponse.json(
        { error: "질문 내용을 입력해 주세요." },
        { status: 400 }
      );
    }

    const history: ChatTurn[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (item): item is ChatTurn =>
              typeof item === "object" &&
              item !== null &&
              (item as ChatTurn).role !== undefined &&
              typeof (item as ChatTurn).content === "string"
          )
          .slice(-6)
      : [];

    const result = await runGraphRagQuestion(question, history);
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "GraphRAG 질의 처리 중 예기치 않은 오류가 발생했습니다.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
