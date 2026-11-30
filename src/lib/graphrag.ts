import { GenerateContentConfig, GoogleGenAI, Type } from "@google/genai";
import { assertReadOnlyCypher, serializeNeo4jValue } from "@/lib/cypherGuard";
import {
  extractGraphFromResult,
  GraphData,
  hydrateSubgraphFromRecords,
} from "@/lib/graphData";
import {
  GRAPH_SCHEMA_PROMPT,
  GROUNDED_ANSWER_SYSTEM_PROMPT,
} from "@/lib/graphragPrompt";
import { getNeo4jDatabase, getNeo4jDriver } from "@/lib/neo4j";

const GEMINI_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
];

const MODEL_TIMEOUT_MS = 12_000;

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface CypherExecutionResult {
  cypher: string;
  rowCount: number;
  records: Record<string, unknown>[];
  graph: GraphData;
  durationMs: number;
}

export interface TextToCypherResult extends CypherExecutionResult {
  reasoning: string;
  fallbackNote?: string;
  repaired: boolean;
  model: string;
}

export interface GraphRagResult extends TextToCypherResult {
  answer: string;
}

interface CypherPlan {
  cypher: string;
  reasoning: string;
  fallbackNote?: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY가 환경변수에 설정되지 않았습니다.");
  }
  return new GoogleGenAI({ apiKey });
}

function isRetryableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("404") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("NOT_FOUND") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("TIMEOUT")
  );
}

async function generateWithFallback(
  ai: GoogleGenAI,
  contents: string,
  config: GenerateContentConfig
): Promise<{ text: string; model: string }> {
  let lastError: unknown;
  for (const model of GEMINI_MODELS) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents,
          config,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error(`TIMEOUT: 모델(${model}) 응답 지연`)),
            MODEL_TIMEOUT_MS
          )
        ),
      ]);
      const text = response.text?.trim();
      if (text) {
        return { text, model };
      }
      lastError = new Error(`모델(${model})이 빈 응답을 반환했습니다.`);
    } catch (err) {
      lastError = err;
      if (!isRetryableModelError(err)) {
        throw err;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("사용 가능한 Gemini 모델 호출에 실패했습니다.");
}

function formatHistoryContext(history?: ChatTurn[]): string {
  if (!history || history.length === 0) return "";
  const recent = history.slice(-4);
  return (
    "이전 대화 맥락:\n" +
    recent
      .map((t) => `${t.role === "user" ? "사용자" : "어시스턴트"}: ${t.content}`)
      .join("\n") +
    "\n\n"
  );
}

async function generateCypherPlan(
  ai: GoogleGenAI,
  question: string,
  history?: ChatTurn[],
  repairContext?: { failedCypher: string; errorMessage: string }
): Promise<{ plan: CypherPlan; model: string }> {
  const historyText = formatHistoryContext(history);
  const repairText = repairContext
    ? `\n\n직전 생성한 Cypher 실행 중 Neo4j 오류가 발생했습니다. 스키마에 맞게 수정하세요.\n실패 쿼리:\n${repairContext.failedCypher}\n오류 메시지:\n${repairContext.errorMessage}`
    : "";

  const { text, model } = await generateWithFallback(
    ai,
    `${historyText}현재 사용자 질문: ${question}${repairText}`,
    {
      systemInstruction: GRAPH_SCHEMA_PROMPT,
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          cypher: { type: Type.STRING },
          reasoning: { type: Type.STRING },
          fallbackNote: { type: Type.STRING },
        },
        required: ["cypher", "reasoning"],
      },
    }
  );

  return { plan: JSON.parse(text) as CypherPlan, model };
}

/**
 * Validates and executes a read-only Cypher query against AuraDB,
 * returning both tabular records and a hydrated subgraph for visualization.
 */
export async function runDirectReadCypher(
  rawCypher: string
): Promise<CypherExecutionResult> {
  const start = Date.now();
  const safeCypher = assertReadOnlyCypher(rawCypher);
  const driver = getNeo4jDriver();
  const session = driver.session({ database: getNeo4jDatabase() });

  try {
    const result = await session.executeRead((tx) => tx.run(safeCypher));
    const records = result.records.map((record) => {
      const row: Record<string, unknown> = {};
      for (const key of record.keys) {
        row[String(key)] = serializeNeo4jValue(record.get(key));
      }
      return row;
    });

    let graph = extractGraphFromResult(result);
    if (graph.nodes.length === 0 && records.length > 0) {
      graph = await hydrateSubgraphFromRecords(records);
    } else if (graph.nodes.length > 0) {
      graph.summary = `Cypher 결과 그래프 (${graph.nodes.length}개 노드, ${graph.edges.length}개 관계)`;
    }

    return {
      cypher: safeCypher,
      rowCount: records.length,
      records: records.slice(0, 80),
      graph,
      durationMs: Date.now() - start,
    };
  } finally {
    await session.close();
  }
}

/**
 * Converts a Korean natural language question into read-only Cypher,
 * executes it against AuraDB (with 1 automatic repair attempt), and hydrates its subgraph.
 */
export async function runTextToCypher(
  question: string,
  history?: ChatTurn[]
): Promise<TextToCypherResult> {
  const start = Date.now();
  const ai = getGeminiClient();

  let generated = await generateCypherPlan(ai, question, history);
  let repaired = false;
  let execResult: CypherExecutionResult;

  try {
    execResult = await runDirectReadCypher(generated.plan.cypher);
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : "Cypher 실행 오류가 발생했습니다.";
    generated = await generateCypherPlan(ai, question, history, {
      failedCypher: generated.plan.cypher,
      errorMessage,
    });
    execResult = await runDirectReadCypher(generated.plan.cypher);
    repaired = true;
  }

  return {
    ...execResult,
    reasoning: generated.plan.reasoning,
    fallbackNote: generated.plan.fallbackNote || "",
    repaired,
    model: generated.model,
    durationMs: Date.now() - start,
  };
}

/**
 * Runs the complete 2-stage GraphRAG pipeline:
 * Text2Cypher + AuraDB subgraph retrieval + Grounded Korean answer generation.
 */
export async function runGraphRagQuestion(
  question: string,
  history?: ChatTurn[]
): Promise<GraphRagResult> {
  const start = Date.now();
  const ai = getGeminiClient();
  const t2c = await runTextToCypher(question, history);

  const answerPrompt = [
    `사용자 질문: ${question}`,
    `적용된 Cypher 쿼리:\n\`\`\`cypher\n${t2c.cypher}\n\`\`\``,
    t2c.fallbackNote ? `참고 메모: ${t2c.fallbackNote}` : "",
    `Neo4j 조회 결과 (전체 ${t2c.rowCount}건 중 ${t2c.records.length}건 전달):\n${JSON.stringify(t2c.records, null, 2)}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const answerOut = await generateWithFallback(ai, answerPrompt, {
    systemInstruction: GROUNDED_ANSWER_SYSTEM_PROMPT,
    temperature: 0.2,
  });

  return {
    ...t2c,
    answer: answerOut.text,
    model: answerOut.model,
    durationMs: Date.now() - start,
  };
}
