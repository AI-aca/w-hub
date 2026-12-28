#!/usr/bin/env node
// 저장이 '고친 때의 과정 · 학기'로 가는지 보는 검사(틀110, 실전특강). 화면 코드를 구문 나무로 읽는다.
//   저장을 보내는 때(앞 저장 · 다시 보내기 · 묻는 창을 기다린 뒤)에 지금 보는 과정 · 학기(S.courseId · S.termId)를 읽으면,
//   그사이 과정 · 학기를 바꾼 분의 글이 바꾼 쪽에 저장되고 원래 쪽에서는 없어진다.
//   node tools/save-at-check.mjs          검사     --self  표본으로 규칙이 걸리는지 · 통과하는지 확인     --list  보내는 자리 모두
// 막는 것
//   send  : 칸 저장이 보내는 함수(put · call) 안에서 S.courseId · S.termId · hereAt() 를 읽음 → 받은 at(cellSave) · q.exam(주간 기록)을 쓴다
//   wait  : 기다린(await · then) 뒤에 hereAt() 를 부르거나, 서버로 보낼 term_id · course_id 에 S.… 를 넣음 → 기다리기 전에 const at = hereAt()
// 보지 않는 것: 받기(…List · classTerm 등 READ), 화면을 그리는 곳, 기다리지 않고 곧바로 보내는 저장
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIR = "web/src/areas/class";
// 구문 나무: 이미 쓰는 Playwright 안의 해석기(새로 까는 것 없음)
const PARSER = join(ROOT, "node_modules/playwright/lib/transform/babelBundle.js");
if (!existsSync(PARSER)) { console.error("save-at-check: 해석기(playwright 안의 babelBundle.js)를 찾지 못했습니다. Playwright 판을 올렸으면 PARSER 자리를 고치세요."); process.exit(1); }
const { babelParse, traverse } = createRequire(import.meta.url)(PARSER);
/** 받기만 하는 동작(다시 받기는 지금 보는 것을 받아야 맞다) */
const READ = /^(class(Meta|Term|Log|Board|Usage)|term(Data|MockDays)|eval\w+|week(Status|Sheet|ItemGrid)|weeklyBackup|\w+(List|Data|Candidates|Extra|Periods))$/;
const NOW = /^S\.(courseId|termId)$/;

/** 한 파일 → { bad: 걸린 줄, sends: 보내는 함수의 자리 } */
export function scan(path, src) {
  const T = (n) => src.slice(n.start, n.end), bad = [], sends = [];
  const up = (x) => x.getFunctionParent();
  const keyOf = (n) => n.key?.name ?? n.key?.value;
  /** 보내는 함수(put · call) 안인가 */
  const sender = (x) => { for (let g = up(x); g; g = up(g)) if (["put", "call"].includes(g.parent.type === "ObjectProperty" ? keyOf(g.parent) : g.node.type === "ObjectMethod" ? keyOf(g.node) : "")) return g; };
  /** 같은 함수(또는 바깥 함수)에서 앞서 기다렸는가. 단추 · 칸이 부르는 함수는 거기서 새로 시작한다 */
  const waited = (x) => {
    for (let g = up(x), pos = x.node.start; g; pos = g.node.start, g = up(g)) {
      let w = false;
      g.traverse({ Function(q) { q.skip(); }, AwaitExpression(q) { if (q.node.end <= pos) w = true; } });
      if (w) return true;
      const c = g.parent;
      if (c.type !== "CallExpression" || !c.arguments.includes(g.node)) return false;
      if (/\.(then|finally|catch)$/.test(T(c.callee))) return true;
    }
    return false;
  };
  const reading = (x) => { const c = x.findParent((p) => p.isCallExpression()); return !!c && c.node.arguments[0]?.type === "StringLiteral" && READ.test(c.node.arguments[0].value); };
  const add = (x, rule) => bad.push({ line: x.node.loc.start.line, rule, t: T(x.node) });
  traverse(babelParse(src, path, true), {
    ObjectProperty(x) { if (["put", "call"].includes(keyOf(x.node)) && /Function/.test(x.node.value.type)) sends.push(x.node.loc.start.line); },
    MemberExpression(x) {
      if (!NOW.test(T(x.node))) return;
      if (sender(x)) { if (!reading(x)) add(x, "send"); return; }
      const p = x.findParent((q) => q.isObjectProperty() || q.isFunction());
      if (p?.isObjectProperty() && ["term_id", "course_id"].includes(keyOf(p.node)) && !reading(x) && waited(x)) add(x, "wait");
    },
    CallExpression(x) { if (T(x.node.callee) === "hereAt" && (sender(x) || waited(x))) add(x, sender(x) ? "send" : "wait"); },
  });
  return { bad, sends };
}

const SAMPLES = [
  ["cellSave({ key: `a:${S.termId}`, put: async (from) => api('x', { term_id: S.termId, from }) })", 1],
  ["saveCell(app, { call: (from) => api('x', { course_id: S.courseId, from }) })", 1],
  ["cellQueue({ put: async (q) => { const b = { term_id: S.termId }; await api('x', b); } })", 1],
  ["cellSave({ put: async (from) => { const at = hereAt(); await api('x', { term_id: at.term }); } })", 1],
  ["async function f() { if (!await ask('?')) return; await api('x', { term_id: S.termId }); }", 1],
  ["async function f() { const ok = await gate(); const b = { course_id: S.courseId }; await api('x', b); }", 1],
  ["async function f() { await gate(); const at = hereAt(); await api('x', { term_id: at.term }); }", 1],
  ["function f() { void gate.then(() => api('x', { term_id: S.termId })); }", 1],
  ["cellSave({ key: `a:${S.termId}`, put: async (from, at) => api('x', { term_id: at.term, from }) })", 0],
  ["cellQueue({ put: async (q) => api('x', { term_id: q.exam }) })", 0],
  ["async function f() { const at = hereAt(); if (!await ask('?')) return; await api('x', { term_id: at.term }); }", 0],
  ["async function f() { await api('x', { term_id: S.termId }); }", 0],
  ["async function f() { await api('xSave', {}); await api('syllabusList', { term_id: S.termId }); }", 0],
  ["async function f() { await g(); if (S.termId === t) draw(); }", 0],
];

if (process.argv.includes("--self")) {
  const wrong = SAMPLES.filter(([s, n]) => scan("s.ts", s).bad.length !== n);
  if (wrong.length) { console.error(`save-at-check --self 실패:\n${wrong.map(([s, n]) => `  기대 ${n}: ${s}`).join("\n")}`); process.exit(1); }
  console.log(`저장 자리 표본 ${SAMPLES.length}개 모두 기대대로`);
} else {
  const files = readdirSync(join(ROOT, DIR)).filter((f) => f.endsWith(".ts")).map((f) => `${DIR}/${f}`);
  const got = files.map((f) => ({ f, ...scan(f, readFileSync(join(ROOT, f), "utf8")) }));
  if (process.argv.includes("--list")) for (const g of got) for (const l of g.sends) console.log(`${g.f}:${l}`);
  const bad = got.flatMap((g) => g.bad.map((b) => `✗ [${b.rule}] ${g.f}:${b.line} ${b.t}`));
  if (bad.length) {
    console.error(`${bad.join("\n")}\n저장을 보내는 때의 과정 · 학기를 읽습니다. 고친 때의 것(put 의 at · 기다리기 전의 const at = hereAt())으로 보내세요(areas/class/state.ts hereAt).`);
    process.exit(1);
  }
  console.log(`저장 자리 검사 통과(보내는 함수 ${got.reduce((n, g) => n + g.sends.length, 0)}개)`);
}
