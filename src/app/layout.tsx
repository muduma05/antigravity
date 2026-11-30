import type { Metadata } from "next";
import { Noto_Sans_KR } from "next/font/google";
import "./globals.css";

const notoSansKr = Noto_Sans_KR({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-noto-kr",
});

export const metadata: Metadata = {
  title: "석탑대동제 지식그래프 · GraphRAG 축제 탐색기",
  description:
    "2025 KUdyssey · 2026 Kulimax 고려대학교 석탑대동제 Neo4j 지식그래프 Data Scope, Text2Cypher, 그래프 시각화 및 AI 챗봇",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className={notoSansKr.variable}>
      <body>{children}</body>
    </html>
  );
}
