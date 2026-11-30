"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import GraphVisualizer, { LABEL_META } from "@/components/GraphVisualizer";
import RichAnswer from "@/components/RichAnswer";
import type { GraphData } from "@/lib/graphData";

interface HealthResponse {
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
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  isError?: boolean;
  cypher?: string;
  reasoning?: string;
  rowCount?: number;
  records?: Record<string, unknown>[];
  graph?: GraphData;
  repaired?: boolean;
  model?: string;
  durationMs?: number;
}

const DEFAULT_CYPHER = `MATCH (f:축제)-[:HAS_DAY]->(d:일자)<-[:PERFORMED_IN]-(a:연예인)
WITH a, collect(DISTINCT f.year) AS 출연연도, collect(DISTINCT d.name) AS 출연일자
WHERE size(출연연도) = 2
RETURN a.name AS 연예인, a.genre AS 섭외유형, 출연연도, 출연일자`;

const T2C_SAMPLES = [
  "무대 공연에 섭외된 연예인은 어떤 유형(장르)으로 분류돼?",
  "2025년과 2026년에 모두 출연한 연예인은 누구인가요?",
  "두 해 모두 부스를 운영한 학생참여주체와 총 참여일수는?",
  "2026년 부스에 참여한 외부 조직과 업종은 어떻게 되나요?",
  "2025년과 2026년 학생 공연 주체 유형별 분포를 비교해 줘",
];

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [showScopeDetail, setShowScopeDetail] = useState(false);

  // Stage 2: Text2Cypher state
  const [nlQuery, setNlQuery] = useState(
    "2025년과 2026년에 모두 출연한 연예인은 누구인가요?"
  );
  const [cypherText, setCypherText] = useState(DEFAULT_CYPHER);
  const [cypherReasoning, setCypherReasoning] = useState(
    "2025 KUdyssey와 2026 Kulimax에 연속 출연한 연예인 경로를 탐색하는 기본 예시 쿼리입니다."
  );
  const [cypherMeta, setCypherMeta] = useState<{
    rowCount?: number;
    durationMs?: number;
    model?: string;
    repaired?: boolean;
  }>({});
  const [t2cLoading, setT2cLoading] = useState(false);
  const [t2cError, setT2cError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Stage 3: Search Result Graph & Table state
  const [graphData, setGraphData] = useState<GraphData>({
    nodes: [],
    edges: [],
  });
  const [tableRecords, setTableRecords] = useState<Record<string, unknown>[]>(
    []
  );
  const [graphLoading, setGraphLoading] = useState(true);

  // Stage 4: Graph-based AI Chatbot state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const idCounter = useRef(0);

  function nextId(prefix: string): string {
    idCounter.current += 1;
    return `${prefix}-${idCounter.current}`;
  }

  async function loadOverviewGraph() {
    setGraphLoading(true);
    try {
      const res = await fetch("/api/graph");
      if (res.ok) {
        const data = (await res.json()) as GraphData;
        setGraphData(data);
      }
    } catch {
      // Handled by empty state
    } finally {
      setGraphLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    fetch("/api/health")
      .then((res) => res.json())
      .then((data: HealthResponse) => {
        if (active) setHealth(data);
      })
      .catch(() => {
        if (active) {
          setHealth({
            ok: false,
            neo4j: { connected: false, database: "-" },
            gemini: { configured: false, clientReady: false },
          });
        }
      })
      .finally(() => {
        if (active) setHealthLoading(false);
      });

    fetch("/api/graph")
      .then((res) => (res.ok ? res.json() : { nodes: [], edges: [] }))
      .then((data: GraphData) => {
        if (active) setGraphData(data);
      })
      .catch(() => {
        if (active) setGraphData({ nodes: [], edges: [] });
      })
      .finally(() => {
        if (active) setGraphLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  async function runText2CypherQuery(rawQuestion: string) {
    const question = rawQuestion.trim();
    if (!question || t2cLoading) return;

    setNlQuery(question);
    setT2cLoading(true);
    setT2cError(null);
    setGraphLoading(true);

    try {
      const res = await fetch("/api/text2cypher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Text2Cypher 변환에 실패했습니다.");
      }

      setCypherText(data.cypher);
      setCypherReasoning(data.reasoning || "");
      setCypherMeta({
        rowCount: data.rowCount,
        durationMs: data.durationMs,
        model: data.model,
        repaired: data.repaired,
      });
      setTableRecords(data.records || []);
      if (data.graph) {
        setGraphData(data.graph);
      }
    } catch (err) {
      setT2cError(
        err instanceof Error
          ? err.message
          : "Text2Cypher 처리 중 오류가 발생했습니다."
      );
    } finally {
      setT2cLoading(false);
      setGraphLoading(false);
    }
  }

  async function runManualCypher() {
    const cypher = cypherText.trim();
    if (!cypher || t2cLoading) return;

    setT2cLoading(true);
    setT2cError(null);
    setGraphLoading(true);

    try {
      const res = await fetch("/api/cypher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cypher }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Cypher 실행에 실패했습니다.");
      }

      setCypherText(data.cypher);
      setCypherReasoning("직접 편집한 읽기 전용 Cypher 쿼리를 실행했습니다.");
      setCypherMeta({
        rowCount: data.rowCount,
        durationMs: data.durationMs,
      });
      setTableRecords(data.records || []);
      if (data.graph) {
        setGraphData(data.graph);
      }
    } catch (err) {
      setT2cError(
        err instanceof Error ? err.message : "Cypher 실행 중 오류가 발생했습니다."
      );
    } finally {
      setT2cLoading(false);
      setGraphLoading(false);
    }
  }

  async function handleCopyCypher() {
    try {
      await navigator.clipboard.writeText(cypherText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  }

  async function submitChat(rawQuestion: string) {
    const question = rawQuestion.trim();
    if (!question || chatLoading) return;

    const userMsg: ChatMessage = {
      id: nextId("u"),
      role: "user",
      content: question,
    };

    const history = messages.slice(-4).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setChatInput("");
    setChatLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, history }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "챗봇 응답 생성에 실패했습니다.");
      }

      const assistantMsg: ChatMessage = {
        id: nextId("a"),
        role: "assistant",
        content: data.answer,
        cypher: data.cypher,
        reasoning: data.reasoning,
        rowCount: data.rowCount,
        records: data.records,
        graph: data.graph,
        repaired: data.repaired,
        model: data.model,
        durationMs: data.durationMs,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (data.cypher) {
        setCypherText(data.cypher);
        setCypherReasoning(data.reasoning || "");
        setCypherMeta({
          rowCount: data.rowCount,
          durationMs: data.durationMs,
          model: data.model,
          repaired: data.repaired,
        });
      }
      if (Array.isArray(data.records)) {
        setTableRecords(data.records);
      }
      if (data.graph && data.graph.nodes?.length > 0) {
        setGraphData(data.graph);
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : "질의 처리 중 오류가 발생했습니다.";
      setMessages((prev) => [
        ...prev,
        {
          id: nextId("e"),
          role: "assistant",
          content: `오류: ${errorMessage}`,
          isError: true,
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  }

  function handleT2cSubmit(e: FormEvent) {
    e.preventDefault();
    void runText2CypherQuery(nlQuery);
  }

  function handleChatSubmit(e: FormEvent) {
    e.preventDefault();
    void submitChat(chatInput);
  }

  function focusGraphFromMessage(msg: ChatMessage) {
    if (msg.cypher) setCypherText(msg.cypher);
    if (msg.records) setTableRecords(msg.records);
    if (msg.graph) setGraphData(msg.graph);
    document.getElementById("graph")?.scrollIntoView({ behavior: "smooth" });
  }

  const labelCounts = health?.neo4j.labelCounts || {
    축제: 2,
    일자: 6,
    연예인: 31,
    학생참여주체: 84,
    조직: 27,
  };
  const totalRels = health?.neo4j.relationshipCount ?? 242;

  return (
    <>
      <div className="festival-backdrop" aria-hidden="true" />
      <div className="page-shell">
        {/* Top Slim Header */}
        <header className="top-header">
          <div className="brand-group">
            <span className="brand-title">석탑그래프</span>
            <span className="brand-sub">고려대학교 석탑대동제 참여 네트워크</span>
          </div>
          <div className="header-right">
            <span className="header-course">
              COLA173-18 디지털인문학응용 · D팀 지식그래프
            </span>
            <span
              className={`status-pill ${
                healthLoading ? "" : health?.ok ? "ok" : "err"
              }`}
            >
              <span className="status-dot" />
              {healthLoading
                ? "연결 확인 중"
                : health?.ok
                  ? "AuraDB · Gemini 연결됨"
                  : "연결 확인 필요"}
            </span>
          </div>
        </header>

        {/* 1. DATA SCOPE ANNOUNCE BAR */}
        <section id="scope" className="scope-strip-wrap" aria-label="Data Scope 안내">
          <div className="scope-strip">
            <span className="scope-tag">DATA SCOPE</span>
            <span className="scope-item">
              기간<strong>2025.05 ~ 2026.05</strong>
            </span>
            <span className="scope-item">
              축제<strong>{labelCounts["축제"] ?? 2}회 (KUdyssey · Kulimax)</strong>
            </span>
            <span className="scope-item">
              일자<strong>{labelCounts["일자"] ?? 6}개</strong>
            </span>
            <span className="scope-item">
              연예인<strong>{labelCounts["연예인"] ?? 31}명</strong>
            </span>
            <span className="scope-item">
              학생참여주체<strong>{labelCounts["학생참여주체"] ?? 84}개</strong>
            </span>
            <span className="scope-item">
              조직<strong>{labelCounts["조직"] ?? 27}개</strong>
            </span>
            <span className="scope-item">
              관계<strong>{totalRels}건</strong>
            </span>
            <button
              type="button"
              className="scope-toggle"
              onClick={() => setShowScopeDetail((v) => !v)}
            >
              {showScopeDetail ? "범위 상세 접기 ▲" : "제외 범위 · 경로 보기 ▼"}
            </button>
          </div>

          {showScopeDetail && (
            <div className="scope-detail-box">
              <div>
                <strong>포함 범위:</strong> 2025 KUdyssey(5/20~22), 2026
                Kulimax(5/19~21) 연예인 무대 공연, 학생 공연·부스, 외부 조직 부스
              </div>
              <div>
                <strong>제외 범위:</strong> 2024년 대동제, 입실렌티, 고연전
                전야제, 단과대·동연 축제, 주점, 예산 및 개별 부스 판매 품목
              </div>
              <div>
                <strong>핵심 경로:</strong>{" "}
                <code>
                  (축제)-[:HAS_DAY]-&gt;(일자)&lt;-[:PERFORMED_IN|OPERATED_BOOTH_IN]-(참여주체)
                </code>{" "}
                (모든 쿼리 읽기 전용 실행)
              </div>
            </div>
          )}
        </section>

        {/* Editorial Hero */}
        <section className="hero-block">
          <h1 className="hero-title">
            석탑대동제를, <span className="hero-accent">관계로</span> 기획하다
          </h1>
          <p className="hero-desc">
            연예인·학생단체·기업이 무대와 부스로 모여드는 축제의 구조를 자연어로
            묻고 그래프로 답을 얻습니다. 질문 하나가 Cypher 쿼리로 바뀌어
            KUdyssey와 Kulimax를 가로지릅니다.
          </p>
        </section>

        {/* 2. TEXT2CYPHER */}
        <section id="text2cypher" className="t2c-section" aria-label="Text2Cypher">
          <form className="search-bar" onSubmit={handleT2cSubmit}>
            <span className="search-icon" aria-hidden="true">
              🔍
            </span>
            <input
              type="text"
              className="search-input"
              placeholder="예: KUFF처럼 두 해 모두 부스를 운영한 학생참여주체는 어디야?"
              value={nlQuery}
              onChange={(e) => setNlQuery(e.target.value)}
              disabled={t2cLoading}
            />
            <button
              type="submit"
              className="cta-btn"
              disabled={t2cLoading || !nlQuery.trim()}
            >
              {t2cLoading ? "검색 중..." : "그래프로 검색"}
            </button>
          </form>

          <div>
            <div className="micro-label-row">
              <span className="micro-label">자연어 → CYPHER 자동 변환</span>
              <div className="cypher-actions">
                <button
                  type="button"
                  className="mini-btn"
                  onClick={() => void handleCopyCypher()}
                >
                  {copied ? "복사됨" : "복사"}
                </button>
                <button
                  type="button"
                  className="mini-btn accent"
                  disabled={t2cLoading || !cypherText.trim()}
                  onClick={() => void runManualCypher()}
                >
                  Cypher 직접 실행
                </button>
              </div>
            </div>

            <div className="cypher-card">
              <textarea
                className="cypher-editor"
                value={cypherText}
                onChange={(e) => setCypherText(e.target.value)}
                spellCheck={false}
                aria-label="자동 변환된 읽기 전용 Cypher 쿼리"
              />
              <div className="cypher-footer">
                <span>{cypherReasoning}</span>
                <span>
                  {cypherMeta.rowCount !== undefined
                    ? `조회 ${cypherMeta.rowCount}건`
                    : "READ-ONLY"}
                  {cypherMeta.durationMs !== undefined
                    ? ` · ${cypherMeta.durationMs}ms`
                    : ""}
                  {cypherMeta.model ? ` · ${cypherMeta.model}` : ""}
                  {cypherMeta.repaired ? " · 자동보정" : ""}
                </span>
              </div>
            </div>
            {t2cError && <div className="error-banner">{t2cError}</div>}
          </div>

          <div>
            <div className="micro-label-row">
              <span className="micro-label">데이터 구성 · 노드 범례</span>
            </div>
            <div className="legend-pills">
              {(["축제", "일자", "연예인", "학생참여주체", "조직"] as const).map(
                (lbl) => {
                  const meta = LABEL_META[lbl];
                  return (
                    <span key={lbl} className="node-pill">
                      <span
                        className="node-dot"
                        style={{
                          background: meta.color,
                          boxShadow: `0 0 8px ${meta.glow}`,
                        }}
                      />
                      {lbl} ({labelCounts[lbl] ?? 0})
                    </span>
                  );
                }
              )}
            </div>
          </div>

          <div>
            <div className="micro-label-row">
              <span className="micro-label">클릭 한 번으로 바로 검색해보세요</span>
            </div>
            <div className="sample-chips">
              {T2C_SAMPLES.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="sample-chip"
                  disabled={t2cLoading}
                  onClick={() => void runText2CypherQuery(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 3. SEARCH RESULT GRAPH */}
        <section id="graph" className="graph-panel" aria-label="검색 결과 그래프">
          <div className="panel-head">
            <h2 className="panel-title">검색 결과 그래프</h2>
            <span className="panel-caption">
              {graphData.summary || "KUdyssey · Kulimax 중심 참여 네트워크"}
            </span>
          </div>

          <GraphVisualizer
            graph={graphData}
            records={tableRecords}
            loading={graphLoading}
            onResetOverview={() => void loadOverviewGraph()}
          />
        </section>

        {/* 4. GRAPH-BASED AI CHATBOT */}
        <section
          id="chatbot"
          className="chatbot-panel"
          aria-label="그래프 기반 AI 챗봇"
        >
          <div className="chatbot-head">
            <div className="chatbot-title-wrap">
              <span className="bot-avatar" aria-hidden="true">
                ✦
              </span>
              <h2 className="panel-title">그래프 기반 AI 챗봇</h2>
            </div>
            <span className="panel-caption">
              질문 시 상단 Cypher 및 검색 결과 그래프와 자동 동기화
            </span>
          </div>

          <div className="chat-stream" aria-live="polite">
            {messages.length === 0 ? (
              <div className="chat-empty">
                <p>
                  <strong>예시 질문:</strong> &ldquo;축구부 프런트 KUFF는
                  2025·2026 석탑대동제에서 어떤 일자에 부스를 운영했어?&rdquo;
                </p>
                <p>
                  질문을 입력하면 AuraDB에서 실제 경로를 조회해 근거와 함께
                  답변합니다.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className={`msg-row ${msg.role}`}>
                  <div className={`msg-bubble ${msg.isError ? "error" : ""}`}>
                    {msg.role === "assistant" && !msg.isError ? (
                      <RichAnswer content={msg.content} />
                    ) : (
                      msg.content
                    )}
                  </div>

                  {msg.cypher && (
                    <div className="evidence-pills">
                      <span className="evidence-tag">
                        AuraDB 조회 {msg.rowCount ?? 0}건
                      </span>
                      {msg.model && (
                        <span className="evidence-tag">{msg.model}</span>
                      )}
                      {msg.graph && msg.graph.nodes.length > 0 && (
                        <button
                          type="button"
                          className="mini-btn accent"
                          onClick={() => focusGraphFromMessage(msg)}
                        >
                          그래프에서 보기 ({msg.graph.nodes.length} 노드)
                        </button>
                      )}
                    </div>
                  )}

                  {msg.cypher && (
                    <details className="evidence-details">
                      <summary>
                        실행된 Cypher 쿼리 · 근거 데이터 펼치기
                        {msg.repaired ? " (자동보정됨)" : ""}
                      </summary>
                      <pre className="evidence-pre">{msg.cypher}</pre>
                      {msg.records && msg.records.length > 0 && (
                        <pre className="evidence-pre">
                          {JSON.stringify(msg.records.slice(0, 10), null, 2)}
                        </pre>
                      )}
                    </details>
                  )}
                </div>
              ))
            )}
            {chatLoading && (
              <div className="msg-row assistant">
                <div className="msg-bubble">
                  Neo4j AuraDB 경로를 조회해 답변을 생성하고 있습니다...
                </div>
              </div>
            )}
          </div>

          <form className="chat-input-bar" onSubmit={handleChatSubmit}>
            <input
              type="text"
              className="search-input"
              placeholder="그래프에게 물어보기... (예: KUFF는 2025·2026년에 무엇을 했어?)"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={chatLoading}
            />
            <button
              type="submit"
              className="send-icon-btn"
              disabled={chatLoading || !chatInput.trim()}
              aria-label="질문 전송"
            >
              ➤
            </button>
          </form>

          <p className="graph-footnote">
            * 그래프RAG 방식 — 변환된 읽기 전용 Cypher로 AuraDB에서 조회한 실제
            경로와 데이터에만 기반해 답변합니다.
          </p>
        </section>

        <footer className="page-footer">
          고려대학교 COLA173-18 디지털인문학응용 D팀 · 2025 KUdyssey &amp; 2026
          Kulimax Neo4j AuraDB GraphRAG · Vercel 배포 준비 완료
        </footer>
      </div>
    </>
  );
}
