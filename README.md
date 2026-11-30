# 석탑대동제 지식그래프 · GraphRAG 탐색기

2025년 **KUdyssey**와 2026년 **Kulimax** 고려대학교 석탑대동제의 연예인 섭외, 학생 공연, 학생단체 및 외부 조직 부스 참여 데이터를 **Neo4j AuraDB**와 **Gemini GraphRAG**로 탐색하는 Next.js(App Router) 웹 애플리케이션입니다.

## 주요 기능 (4단계 흐름)

1. **Data Scope 안내**: 2025·2026 석탑대동제 포함/제외 범위와 실시간 AuraDB 노드(150)·관계(242) 현황 확인
2. **Text2Cypher**: 한국어 질문을 읽기 전용 Cypher 쿼리로 자동 변환·실행 및 직접 편집 실행 지원
3. **검색 결과 그래프**: 조회 결과와 연결된 실제 AuraDB 서브그래프를 인터랙티브 SVG 그래프로 시각화 + 표 보기 전환
4. **그래프 기반 AI 챗봇**: Neo4j 조회 결과에만 근거해 답변하는 한국어 GraphRAG 챗봇 (그래프 자동 동기화)

## 로컬 개발 실행

```bash
npm install
npm run dev
```

`.env.local` 파일에 아래 환경변수를 설정하세요 (키 목록은 `.env.example` 참고):

- `NEO4J_URI`
- `NEO4J_USERNAME`
- `NEO4J_PASSWORD`
- `NEO4J_DATABASE`
- `GEMINI_API_KEY`

## Vercel 배포 가이드

1. 이 프로젝트의 소스 코드를 GitHub 저장소(`muduma05/antigravity`)에 푸시합니다. (`.env.local`은 `.gitignore`에 의해 제외됩니다.)
2. [Vercel Dashboard](https://vercel.com/new)에서 `muduma05/antigravity` 저장소를 Import합니다.
3. **Environment Variables** 설정에 `.env.example`의 5개 키(`NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`, `NEO4J_DATABASE`, `GEMINI_API_KEY`) 값을 등록합니다.
4. `vercel.json`에 서울 리전(`icn1`) 및 API 함수 `maxDuration: 60`이 이미 구성되어 있으므로 바로 **Deploy**를 클릭하면 배포가 완료됩니다.
