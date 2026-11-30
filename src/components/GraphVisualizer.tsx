"use client";

import { PointerEvent, useMemo, useRef, useState } from "react";
import type { GraphData, GraphNode } from "@/lib/graphData";

interface GraphVisualizerProps {
  graph: GraphData;
  records: Record<string, unknown>[];
  loading?: boolean;
  onResetOverview?: () => void;
}

interface PositionedNode extends GraphNode {
  x: number;
  y: number;
  radius: number;
}

const VIEW_W = 900;
const VIEW_H = 470;
const CX = VIEW_W / 2;
const CY = VIEW_H / 2;

/**
 * Node colors matching the attached Seoktap Graph mockup:
 * 축제 (crimson), 일자 (amber), 연예인 (violet), 학생참여주체 (blue), 조직 (teal)
 */
export const LABEL_META: Record<
  string,
  { color: string; stroke: string; glow: string; radius: number }
> = {
  축제: {
    color: "#9f1d35",
    stroke: "#f472b6",
    glow: "rgba(225, 29, 72, 0.55)",
    radius: 32,
  },
  일자: {
    color: "#b45309",
    stroke: "#fbbf24",
    glow: "rgba(245, 158, 11, 0.45)",
    radius: 22,
  },
  연예인: {
    color: "#7c3aed",
    stroke: "#c4b5fd",
    glow: "rgba(139, 92, 246, 0.55)",
    radius: 25,
  },
  학생참여주체: {
    color: "#2563eb",
    stroke: "#93c5fd",
    glow: "rgba(59, 130, 246, 0.55)",
    radius: 24,
  },
  조직: {
    color: "#0f766e",
    stroke: "#5eead4",
    glow: "rgba(20, 184, 166, 0.5)",
    radius: 25,
  },
};

const REL_LABELS: Record<string, string> = {
  HAS_DAY: "일자포함",
  PERFORMED_IN: "공연함",
  OPERATED_BOOTH_IN: "부스운영함",
};

function getNodeMeta(label: string) {
  return (
    LABEL_META[label] || {
      color: "#475569",
      stroke: "#cbd5e1",
      glow: "rgba(148, 163, 184, 0.4)",
      radius: 22,
    }
  );
}

function wrapNodeName(name: string): string[] {
  const clean = name.trim();
  if (clean.length <= 6) return [clean];
  if (clean.length <= 12) {
    const mid = Math.ceil(clean.length / 2);
    return [clean.slice(0, mid), clean.slice(mid)];
  }
  return [clean.slice(0, 6), `${clean.slice(6, 11)}…`];
}

function computeLayout(graph: GraphData): PositionedNode[] {
  const { nodes, edges } = graph;
  if (nodes.length === 0) return [];

  // Scale node radius gracefully when many nodes are displayed
  const scale = nodes.length > 26 ? 0.72 : nodes.length > 14 ? 0.86 : 1;

  const festivals = nodes.filter((n) => n.label === "축제");
  const days = nodes.filter((n) => n.label === "일자");
  const others = nodes.filter((n) => n.label !== "축제" && n.label !== "일자");

  const posMap = new Map<string, PositionedNode>();

  festivals.forEach((n, i) => {
    const spread = festivals.length > 1 ? (i === 0 ? -130 : 130) : 0;
    posMap.set(n.id, {
      ...n,
      x: CX + spread,
      y: CY,
      radius: Math.round(getNodeMeta(n.label).radius * scale),
    });
  });

  days.forEach((n, i) => {
    const is2025 = n.name.includes("2025");
    const is2026 = n.name.includes("2026");
    let baseX = CX;
    if (festivals.length > 1) {
      baseX = is2025 ? CX - 130 : is2026 ? CX + 130 : CX;
    }
    const dayIndex = n.name.includes("1")
      ? 0
      : n.name.includes("2")
        ? 1
        : n.name.includes("3")
          ? 2
          : i % 3;
    const angleBase = is2025
      ? Math.PI
      : is2026
        ? 0
        : (i / Math.max(days.length, 1)) * Math.PI * 2;
    const angleOffset = (dayIndex - 1) * 0.78;
    const r = 108;
    posMap.set(n.id, {
      ...n,
      x: baseX + Math.cos(angleBase + angleOffset) * r,
      y: CY + Math.sin(angleBase + angleOffset) * r,
      radius: Math.round(getNodeMeta(n.label).radius * scale),
    });
  });

  const adjacency = new Map<string, string[]>();
  for (const e of edges) {
    if (!adjacency.has(e.source)) adjacency.set(e.source, []);
    if (!adjacency.has(e.target)) adjacency.set(e.target, []);
    adjacency.get(e.source)!.push(e.target);
    adjacency.get(e.target)!.push(e.source);
  }

  others.forEach((n, idx) => {
    const neighbors = adjacency.get(n.id) || [];
    const anchorNodes = neighbors
      .map((nid) => posMap.get(nid))
      .filter((x): x is PositionedNode => Boolean(x));

    let angle = (idx / Math.max(others.length, 1)) * Math.PI * 2 - Math.PI / 2;
    if (anchorNodes.length > 0) {
      const avgX = anchorNodes.reduce((s, a) => s + a.x, 0) / anchorNodes.length;
      const avgY = anchorNodes.reduce((s, a) => s + a.y, 0) / anchorNodes.length;
      const baseAngle = Math.atan2(avgY - CY, avgX - CX);
      const jitter = ((idx % 7) - 3) * 0.18;
      angle = baseAngle + jitter;
    }

    const tier = idx % 2 === 0 ? 1 : 0;
    const rx = 335 - tier * 54;
    const ry = 185 - tier * 34;
    posMap.set(n.id, {
      ...n,
      x: CX + Math.cos(angle) * rx,
      y: CY + Math.sin(angle) * ry,
      radius: Math.round(getNodeMeta(n.label).radius * scale),
    });
  });

  const positioned = Array.from(posMap.values());

  for (let iter = 0; iter < 42; iter++) {
    for (let i = 0; i < positioned.length; i++) {
      for (let j = i + 1; j < positioned.length; j++) {
        const a = positioned[i];
        const b = positioned[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const minDist = a.radius + b.radius + 26;
        if (dist < minDist) {
          const push = (minDist - dist) * 0.38;
          const ux = dx / dist;
          const uy = dy / dist;
          if (a.label !== "축제") {
            a.x -= ux * push;
            a.y -= uy * push;
          }
          if (b.label !== "축제") {
            b.x += ux * push;
            b.y += uy * push;
          }
        }
      }
    }

    for (const node of positioned) {
      node.x = Math.max(52, Math.min(VIEW_W - 52, node.x));
      node.y = Math.max(46, Math.min(VIEW_H - 42, node.y));
    }
  }

  return positioned;
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return "-";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function GraphVisualizer({
  graph,
  records,
  loading = false,
  onResetOverview,
}: GraphVisualizerProps) {
  const [viewMode, setViewMode] = useState<"graph" | "table">("graph");
  const [activeLabel, setActiveLabel] = useState<string>("전체");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dragOverrides, setDragOverrides] = useState<
    Record<string, { x: number; y: number }>
  >({});
  const dragStateRef = useRef<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const baseNodes = useMemo(() => computeLayout(graph), [graph]);

  const nodesWithPositions = useMemo(() => {
    return baseNodes.map((n) => {
      const ov = dragOverrides[n.id];
      return ov ? { ...n, x: ov.x, y: ov.y } : n;
    });
  }, [baseNodes, dragOverrides]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, PositionedNode>();
    for (const n of nodesWithPositions) map.set(n.id, n);
    return map;
  }, [nodesWithPositions]);

  const availableLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of graph.nodes) {
      counts.set(n.label, (counts.get(n.label) || 0) + 1);
    }
    return Array.from(counts.entries());
  }, [graph.nodes]);

  const visibleNodeIds = useMemo(() => {
    if (activeLabel === "전체") {
      return new Set(nodesWithPositions.map((n) => n.id));
    }
    const ids = new Set(
      nodesWithPositions
        .filter((n) => n.label === activeLabel)
        .map((n) => n.id)
    );
    for (const e of graph.edges) {
      if (ids.has(e.source)) ids.add(e.target);
      if (ids.has(e.target)) ids.add(e.source);
    }
    return ids;
  }, [activeLabel, graph.edges, nodesWithPositions]);

  const selectedNode = selectedId ? nodeMap.get(selectedId) || null : null;

  const connectedToSelected = useMemo(() => {
    if (!selectedId) return new Set<string>();
    const set = new Set<string>([selectedId]);
    for (const e of graph.edges) {
      if (e.source === selectedId) set.add(e.target);
      if (e.target === selectedId) set.add(e.source);
    }
    return set;
  }, [graph.edges, selectedId]);

  const selectedRelations = useMemo(() => {
    if (!selectedId) return [];
    return graph.edges
      .filter((e) => e.source === selectedId || e.target === selectedId)
      .map((e) => {
        const otherId = e.source === selectedId ? e.target : e.source;
        const other = nodeMap.get(otherId);
        return {
          id: e.id,
          type: REL_LABELS[e.type] || e.type,
          direction: e.source === selectedId ? "→" : "←",
          otherName: other?.name || otherId,
          otherLabel: other?.label || "",
        };
      });
  }, [graph.edges, nodeMap, selectedId]);

  function handleNodePointerDown(
    e: PointerEvent<SVGGElement>,
    node: PositionedNode
  ) {
    e.stopPropagation();
    setSelectedId(node.id);
    if (!svgRef.current) return;
    svgRef.current.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      id: node.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: node.x,
      origY: node.y,
    };
  }

  function handleSvgPointerMove(e: PointerEvent<SVGSVGElement>) {
    const ds = dragStateRef.current;
    if (!ds || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = VIEW_W / zoom / Math.max(rect.width, 1);
    const scaleY = VIEW_H / zoom / Math.max(rect.height, 1);
    const nx = Math.max(
      42,
      Math.min(VIEW_W - 42, ds.origX + (e.clientX - ds.startX) * scaleX)
    );
    const ny = Math.max(
      40,
      Math.min(VIEW_H - 36, ds.origY + (e.clientY - ds.startY) * scaleY)
    );
    setDragOverrides((prev) => ({ ...prev, [ds.id]: { x: nx, y: ny } }));
  }

  function handleSvgPointerUp(e: PointerEvent<SVGSVGElement>) {
    if (dragStateRef.current && svgRef.current) {
      try {
        svgRef.current.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture already released
      }
    }
    dragStateRef.current = null;
  }

  function handleResetLayout() {
    setDragOverrides({});
    setZoom(1);
    setActiveLabel("전체");
    setSelectedId(null);
  }

  const columns = useMemo(() => {
    if (records.length === 0) return [];
    return Object.keys(records[0]);
  }, [records]);

  const vbW = VIEW_W / zoom;
  const vbH = VIEW_H / zoom;
  const vbX = (VIEW_W - vbW) / 2;
  const vbY = (VIEW_H - vbH) / 2;
  const showAllEdgeLabels = graph.edges.length <= 28;

  return (
    <div>
      <div className="graph-toolbar">
        <div className="graph-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "graph"}
            className={`tab-btn ${viewMode === "graph" ? "active" : ""}`}
            onClick={() => setViewMode("graph")}
          >
            그래프 ({graph.nodes.length} 노드 · {graph.edges.length} 관계)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "table"}
            className={`tab-btn ${viewMode === "table" ? "active" : ""}`}
            onClick={() => setViewMode("table")}
          >
            표 보기 ({records.length}건)
          </button>
        </div>

        <div className="cypher-actions">
          {viewMode === "graph" && (
            <>
              <button
                type="button"
                className="mini-btn"
                onClick={() =>
                  setZoom((z) => Math.min(2.2, +(z + 0.2).toFixed(2)))
                }
                title="확대"
              >
                +
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={() =>
                  setZoom((z) => Math.max(0.65, +(z - 0.2).toFixed(2)))
                }
                title="축소"
              >
                -
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={handleResetLayout}
              >
                배치 초기화
              </button>
            </>
          )}
          {onResetOverview && (
            <button
              type="button"
              className="mini-btn accent"
              onClick={() => {
                handleResetLayout();
                onResetOverview();
              }}
            >
              전체 미리보기
            </button>
          )}
        </div>
      </div>

      {viewMode === "graph" ? (
        <>
          <div className="filter-row">
            <button
              type="button"
              className={`filter-chip ${activeLabel === "전체" ? "active" : ""}`}
              onClick={() => setActiveLabel("전체")}
            >
              전체 ({graph.nodes.length})
            </button>
            {availableLabels.map(([lbl, cnt]) => {
              const meta = getNodeMeta(lbl);
              return (
                <button
                  key={lbl}
                  type="button"
                  className={`filter-chip ${activeLabel === lbl ? "active" : ""}`}
                  onClick={() =>
                    setActiveLabel((prev) => (prev === lbl ? "전체" : lbl))
                  }
                >
                  <span
                    className="node-dot"
                    style={{
                      background: meta.color,
                      boxShadow: `0 0 7px ${meta.glow}`,
                    }}
                  />
                  {lbl} ({cnt})
                </button>
              );
            })}
          </div>

          <div className="graph-stage">
            {loading ? (
              <div className="graph-empty">
                Neo4j AuraDB 그래프를 렌더링하고 있습니다...
              </div>
            ) : graph.nodes.length === 0 ? (
              <div className="graph-empty">
                표시할 그래프 노드가 없습니다. 상단 검색창이나 아래 AI 챗봇에서
                질문을 실행해 보세요.
              </div>
            ) : (
              <svg
                ref={svgRef}
                className="graph-svg"
                viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
                onClick={() => setSelectedId(null)}
              >
                <defs>
                  <filter
                    id="nodeAura"
                    x="-50%"
                    y="-50%"
                    width="200%"
                    height="200%"
                  >
                    <feGaussianBlur stdDeviation="5.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>

                {graph.edges.map((edge) => {
                  const s = nodeMap.get(edge.source);
                  const t = nodeMap.get(edge.target);
                  if (!s || !t) return null;
                  if (!visibleNodeIds.has(s.id) || !visibleNodeIds.has(t.id)) {
                    return null;
                  }
                  const isHighlighted =
                    selectedId !== null &&
                    (edge.source === selectedId || edge.target === selectedId);
                  const isDimmed = selectedId !== null && !isHighlighted;
                  const midX = (s.x + t.x) / 2;
                  const midY = (s.y + t.y) / 2;

                  return (
                    <g key={edge.id}>
                      <line
                        x1={s.x}
                        y1={s.y}
                        x2={t.x}
                        y2={t.y}
                        stroke={
                          isHighlighted
                            ? "rgba(245, 192, 142, 0.85)"
                            : "rgba(255, 224, 232, 0.24)"
                        }
                        strokeWidth={isHighlighted ? 2 : 1.1}
                        opacity={isDimmed ? 0.14 : 1}
                      />
                      {(isHighlighted || showAllEdgeLabels) && (
                        <text
                          x={midX}
                          y={midY - 4}
                          textAnchor="middle"
                          fill={isHighlighted ? "#fde68a" : "rgba(215, 195, 202, 0.72)"}
                          fontSize="9"
                          fontWeight={isHighlighted ? "600" : "400"}
                        >
                          {REL_LABELS[edge.type] || edge.type}
                        </text>
                      )}
                    </g>
                  );
                })}

                {nodesWithPositions.map((node) => {
                  if (!visibleNodeIds.has(node.id)) return null;
                  const meta = getNodeMeta(node.label);
                  const isSelected = node.id === selectedId;
                  const isConnected =
                    selectedId === null || connectedToSelected.has(node.id);
                  const isFilterMatch =
                    activeLabel === "전체" || node.label === activeLabel;
                  const opacity = !isConnected
                    ? 0.2
                    : !isFilterMatch
                      ? 0.45
                      : 1;
                  const lines = wrapNodeName(node.name);
                  const fontSize = node.radius >= 24 ? 9.5 : 8.2;

                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      style={{ cursor: "grab", opacity }}
                      onPointerDown={(e) => handleNodePointerDown(e, node)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(node.id);
                      }}
                    >
                      {/* Outer dreamy glow */}
                      <circle
                        r={node.radius + (isSelected ? 7 : 3)}
                        fill={meta.glow}
                        opacity={isSelected ? 0.65 : 0.34}
                        filter="url(#nodeAura)"
                      />
                      {/* Main filled circle */}
                      <circle
                        r={node.radius}
                        fill={meta.color}
                        stroke={isSelected ? "#ffffff" : meta.stroke}
                        strokeWidth={isSelected ? 2.4 : 1.3}
                      />
                      {/* Category micro label above node (mockup signature) */}
                      <text
                        y={-node.radius - 6}
                        textAnchor="middle"
                        fill="rgba(215, 195, 202, 0.8)"
                        fontSize="8.2"
                        style={{ pointerEvents: "none" }}
                      >
                        {node.label}
                      </text>
                      {/* Centered wrapped name inside circle */}
                      {lines.map((line, li) => (
                        <text
                          key={li}
                          y={
                            lines.length === 1
                              ? 3
                              : li === 0
                                ? -2.5
                                : 8.5
                          }
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize={fontSize}
                          fontWeight="600"
                          style={{ pointerEvents: "none" }}
                        >
                          {line}
                        </text>
                      ))}
                    </g>
                  );
                })}
              </svg>
            )}

            {selectedNode && (
              <aside className="node-inspector">
                <div className="inspector-head">
                  <span
                    className="inspector-badge"
                    style={{
                      background: getNodeMeta(selectedNode.label).glow,
                      borderColor: getNodeMeta(selectedNode.label).stroke,
                    }}
                  >
                    {selectedNode.label}
                  </span>
                  <button
                    type="button"
                    className="inspector-close"
                    onClick={() => setSelectedId(null)}
                    aria-label="닫기"
                  >
                    ×
                  </button>
                </div>
                <h4 className="inspector-title">{selectedNode.name}</h4>
                <dl className="inspector-props">
                  {Object.entries(selectedNode.properties)
                    .filter(([k]) => k !== "name" && k !== "class")
                    .map(([k, v]) => (
                      <div key={k} className="inspector-prop-row">
                        <dt>{k}</dt>
                        <dd>{String(v).trim()}</dd>
                      </div>
                    ))}
                </dl>
                {selectedRelations.length > 0 && (
                  <div className="inspector-rels">
                    <p className="inspector-rels-title">
                      연결된 관계 ({selectedRelations.length})
                    </p>
                    <ul>
                      {selectedRelations.slice(0, 8).map((rel) => (
                        <li key={rel.id}>
                          {rel.direction} <strong>{rel.type}</strong> ·{" "}
                          {rel.otherName}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </aside>
            )}
          </div>
          <p className="graph-footnote">
            * 실제 Neo4j AuraDB 기반 인터랙티브 그래프입니다. 노드를 클릭하면
            상세 속성과 연결 경로를 확인할 수 있으며 드래그하여 자유롭게
            배치할 수 있습니다.
          </p>
        </>
      ) : (
        <div className="table-wrapper">
          {records.length === 0 ? (
            <div className="graph-empty">
              표시할 조회 행이 없습니다. 상단 Text2Cypher 또는 아래 AI 챗봇으로
              질의를 실행해 보세요.
            </div>
          ) : (
            <table className="result-table">
              <thead>
                <tr>
                  {columns.map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((row, idx) => (
                  <tr key={idx}>
                    {columns.map((col) => (
                      <td key={col}>{formatCellValue(row[col])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
