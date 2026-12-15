import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

// 읽기 동작 이름 목록(net.ts 의 읽기·저장 가름): 서버 동작 목록 한 곳(tests/server/race_map.json)에서 이름만 뽑아 싣는다 — 목록 파일 전체(설명·저장 목록)는 공개 묶음에 싣지 않는다.
//   "읽기" = DB 를 바꾸지 않는 동작 · "학생_읽기"(있으면) = 학생 링크 동작 가운데 사용자가 한 일이 읽기인 것(링크 확인이 last_used 만 씀) · "기록만_남기는_읽기" = 로그인한 사람의 열기·보기 가운데 서버가 변경 기록만 남기는 것
const RACE = JSON.parse(readFileSync(new URL("../tests/server/race_map.json", import.meta.url), "utf8")) as Record<string, unknown>;
const names = (k: string) => (Array.isArray(RACE[k]) ? (RACE[k] as unknown[]).filter((x): x is string => typeof x === "string") : []);
const READS = [...new Set([...names("읽기"), ...names("학생_읽기"), ...names("기록만_남기는_읽기")])].sort();

// GitHub Pages 주소: https://ai-aca.github.io/w-hub/
export default defineConfig({
  root: import.meta.dirname,
  base: process.env.WHUB_BASE ?? "/w-hub/",
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022", sourcemap: false },
  server: { port: 5173, strictPort: true },
  define: { __WHUB_READS__: JSON.stringify(READS) },
});
