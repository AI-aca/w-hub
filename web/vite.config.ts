import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

// 읽기 동작 이름 목록(net.ts 의 읽기·저장 가름): 서버 동작 목록 한 곳(tests/server/race_map.json)에서 이름만 뽑아 싣는다 — 목록 파일 전체(설명·저장 목록)는 공개 묶음에 싣지 않는다.
//   "읽기" = DB 를 바꾸지 않는 동작 · "학생_읽기"(있으면) = 학생 링크 동작 가운데 사용자가 한 일이 읽기인 것(링크 확인이 last_used 만 씀) · "기록만_남기는_읽기" = 로그인한 사람의 열기·보기 가운데 서버가 변경 기록만 남기는 것
//   · "응시_열기" = 진단 응시 화면을 여는 읽기 가운데 서버가 들은 횟수만 비우는 것
const RACE = JSON.parse(readFileSync(new URL("../tests/server/race_map.json", import.meta.url), "utf8")) as Record<string, unknown>;
const names = (k: string) => (Array.isArray(RACE[k]) ? (RACE[k] as unknown[]).filter((x): x is string => typeof x === "string") : []);
const READS = [...new Set([...names("읽기"), ...names("학생_읽기"), ...names("응시_열기"), ...names("기록만_남기는_읽기")])].sort();

// GitHub Pages 주소: https://ai-aca.github.io/w-hub/
export default defineConfig({
  root: import.meta.dirname,
  base: process.env.WHUB_BASE ?? "/w-hub/",
  // 화면 코드는 메뉴마다 나눠 받는다(web/src/shell/views.ts). 모양(CSS)은 나누지 않고 예전처럼 한 파일을 처음에 받는다 —
  //   나누면 영역 CSS 가 들어간 차례대로 붙어 같은 선택자의 이김이 들어간 차례에 따라 달라지고, 처음 들어갈 때 모양 없는 화면이 번쩍인다
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022", sourcemap: false, cssCodeSplit: false },
  // 개발 서버(화면 시험도 이것으로 돈다): 나눠 받는 화면 코드도 서버가 뜰 때 미리 변환해 둔다 — 메뉴에 처음 들어갈 때 그 영역 파일 수십 개를
  //   그 자리에서 변환하느라 느린 PC 에서 몇 초씩 걸리지 않게(나누기 전에는 첫 화면에서 한꺼번에 변환했다). 빌드 결과와는 상관없음
  server: { port: 5173, strictPort: true, warmup: { clientFiles: ["./src/**/*.ts"] } },
  define: { __WHUB_READS__: JSON.stringify(READS) },
  plugins: [cssInEntry()],
});

/** 모든 CSS 가 첫 덩어리에 있는지(web/src/shell/styles.ts 의 차례로 실림). 나중에 받는 덩어리에 CSS 가 있으면 빌드를 멈춘다 —
 *  그 CSS 는 들어간 차례에 따라 이김이 달라지고 처음 들어갈 때 모양 없는 화면이 번쩍인다. `?inline`(글자로 가져다 쓰는 CSS)은 셈하지 않는다 */
function cssInEntry(): Plugin {
  return {
    name: "whub-css-in-entry",
    apply: "build",
    generateBundle(_o, bundle) {
      const stray: string[] = [];
      for (const c of Object.values(bundle)) {
        if (c.type !== "chunk" || c.isEntry) continue;
        for (const id of Object.keys(c.modules)) if (/\.css$/.test(id)) stray.push(id.replace(/\\/g, "/").replace(/^.*\/web\/src\//, ""));
      }
      if (stray.length) this.error(`이 CSS 를 web/src/shell/styles.ts 에도 적어 주세요(자리는 그 CSS 를 쓰는 화면 차례대로): ${[...new Set(stray)].join(", ")}`);
    },
  };
}
