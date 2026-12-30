#!/usr/bin/env node
// 물어보기(챗봇)가 읽는 사용 안내 글: 화면의 안내(web/src/shell/guide/content*.ts)를 서버가 읽을 수 있는 자료 한 파일로 옮긴다.
//   node tools/ask-data.mjs          supabase/functions/api/lib/ask_data.ts 를 다시 만든다(안내 글을 고친 뒤 한 번)
//   node tools/ask-data.mjs --check  지금 안내 글과 같은지만 본다(다르면 실패 — 서버 시험 ask_test.ts 도 같은 것을 본다)
// 서버 묶음(Deno)은 화면 코드를 바로 가져오지 못한다(확장자 없는 가져오기 · 브라우저 타입). 그래서 글 · 그림 이름 · 갈 주소만 뽑아 둔다.
//   주소는 작업공간을 뺀 꼴(mock/0/input). 지금 보고 있는 시험 · 학기를 이어 가는 것은 화면이 한다(서버는 기본 자리만).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const OUT = at("supabase/functions/api/lib/ask_data.ts");

export async function askData() {
  const o = await build({ entryPoints: [at("web/src/shell/guide/content.ts")], bundle: true, format: "esm", write: false, logLevel: "error" });
  const m = await import(`data:text/javascript;base64,${Buffer.from(o.outputFiles[0].contents).toString("base64")}`);
  const cur = { ws: "ws", menu: "home", parts: [], q: {} };
  const path = (s) => (s.go ? s.go(cur).href.replace(/^#\/ws\//, "") : "");
  const row = (menu, t) => JSON.stringify({
    id: t.id, menu, title: t.title, ...(t.ws ? { ws: t.ws } : {}), ...(t.owner ? { owner: true } : {}), ...(t.need ? { need: [t.need.area, t.need.role] } : {}),
    steps: t.steps.map((s) => ({ text: s.text, ...(s.clip ? { clip: s.clip } : {}), ...(path(s) ? { to: path(s) } : {}) })),
  });
  const rows = [
    ...Object.entries(m.BY_MENU).flatMap(([k, g]) => g.tasks.map((t) => row(k, t))),
    ...Object.entries(m.GENERAL_BY_MENU).flatMap(([k, ts]) => ts.map((t) => row(`all:${k}`, t))),
    ...m.GENERAL_BASE.map((t) => row("all", t)),
  ];
  return `// 저절로 만든 파일(node tools/ask-data.mjs). 손으로 고치지 않는다 — 글은 web/src/shell/guide/content*.ts 에서 고치고 다시 만든다.
//   menu = 위 띠 메뉴 열쇠. all:<메뉴> = 그 메뉴가 보이는 분의 전체 사용법, all = 그런 메뉴가 없는 분의 전체 사용법(shell/guide/guide.ts 와 같은 규칙).
export interface AskStep { text: string; clip?: string; to?: string }
export interface AskTask { id: string; menu: string; title: string; ws?: string; owner?: boolean; need?: [string, string]; steps: AskStep[] }
export const ASK_TASKS: AskTask[] = [
${rows.map((r) => `  ${r},`).join("\n")}
];
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const want = await askData();
  if (process.argv.includes("--check")) {
    let now = "";
    try { now = readFileSync(OUT, "utf8"); } catch { /* 없으면 다름 */ }
    if (now !== want) { console.error("물어보기 안내 자료가 지금 안내 글과 다릅니다 → node tools/ask-data.mjs 를 돌려 다시 만드세요."); process.exit(1); }
    console.log("물어보기 안내 자료: 안내 글과 같음");
  } else { writeFileSync(OUT, want); console.log(`물어보기 안내 자료를 만들었습니다: ${want.split("\n").length}줄`); }
}
