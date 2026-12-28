#!/usr/bin/env node
// 저장이 '누른 때 보던 것'(시험 · 센터 · 과목 · 작업공간)으로 끝까지 가는지 보는 검사(틀112~116, 실전특강 밖). 화면 코드를 구문 나무로 읽는다.
//   앞 저장 · 시험 만들기 · 물음을 기다린 뒤나 다시 보낼 때 화면의 것(A.center · M.id · AIS.runId …)을 읽으면, 그사이 옮긴 분의 글이 옮긴 쪽에 저장된다.
//   실전특강 폴더(areas/class)는 save-at-check 가 본다.
//   node tools/pick-at-check.mjs          검사     --self  표본으로 규칙이 걸리는지 · 통과하는지 확인     --all  아직 넣지 않은 폴더까지 보기만
// 막는 것
//   wait   : 기다린(await · then) 뒤에 서버로 보낼 값에 지금 보는 것을 넣음 → 기다리기 전에 잡은 값(const at = …)을 쓴다
//   again  : 다시 보낼 수 있는 함수(run · whole 에 넘긴 것, put · call)안에서 지금 보는 것을 서버로 보낼 값에 넣음
//   answer : 답이 온 뒤 확인 없이 지금 보는 표를 바꿈(applySheetRes · M.sheet = · N.sheet.rows =) → 그 시험을 아직 보고 있을 때만(if 안이거나 앞에 if … return)
// 보지 않는 것: 받기(다시 받기는 지금 보는 것을 받아야 맞다), 화면을 그리는 곳, 기다리지 않고 곧바로 보내는 저장, 값을 이름으로 옮겨 담아 보내는 것
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
/** 보는 곳(폴더 · 파일) */
const DIRS = ["web/src/areas/analysis", "web/src/areas/scores/setup_save.ts"];
const PARSER = join(ROOT, "node_modules/playwright/lib/transform/babelBundle.js"); // 이미 쓰는 Playwright 안의 해석기(새로 까는 것 없음)
if (!existsSync(PARSER)) { console.error("pick-at-check: 해석기(playwright 안의 babelBundle.js)를 찾지 못했습니다. Playwright 판을 올렸으면 PARSER 자리를 고치세요."); process.exit(1); }
const { babelParse, traverse } = createRequire(import.meta.url)(PARSER);
/** 지금 보는 것 */
const NOW = /^(A\.(center|year|subject|school|grade|sem|period|ws)|E\.paper[!?]?\.id|E\.key|SG\.(cKind|cSubj|cLevel)|AIS\.(runId|draftVer|acks)|M\.(id|kind)|N\.(center|year|sem|period|subject)|app\.ws)$/;
const HERE = /^(keyArgs|paperHere|runHere|here|examId)$/;
/** 받기만 하는 동작 */
const READ = /(List|Get|Pick|Check|View|Url|Stats|Counts|Log|Data|Codes|Stamp|Sheet|Scores|Text|Files|Edits|Figures|Image|Ready|Models|Prompts|Notes|Candidates|Trend|Rows|Marks|Student|Results|Board|Honor|Export|Find)$/;
/** 넘긴 함수를 나중에 · 다시 부르는 것 */
const LATER = /^(run|whole)$/;

/** 한 파일 → 걸린 줄 */
export function scan(path, src) {
  const T = (n) => src.slice(n.start, n.end), bad = [], up = (x) => x.getFunctionParent(), keyOf = (n) => n.key?.name ?? n.key?.value;
  const later = (x) => { for (let g = up(x); g; g = up(g)) { const p = g.parent; if (p.type === "ObjectProperty" && ["put", "call"].includes(keyOf(p))) return true; if (p.type === "CallExpression" && LATER.test(T(p.callee)) && p.arguments.includes(g.node)) return true; } return false; };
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
  const isApi = (n) => n.type === "CallExpression" && n.callee.type === "Identifier" && n.callee.name === "api";
  /** 서버로 보낼 값 안인가: 동작 부름의 인자이거나, 이름 body 에 담는 것. 받기면 아니다 */
  const sending = (x) => {
    for (let p = x.parentPath; p && !p.isFunction(); p = p.parentPath) {
      if (isApi(p.node)) { const a = p.node.arguments[0]; return !(a.type === "StringLiteral" && READ.test(a.value) && !/(Save|Set|Add|Delete)$/.test(a.value)) && !(a.start <= x.node.start && x.node.end <= a.end); }
      if (p.isVariableDeclarator()) return p.node.id.name === "body";
    }
    return false;
  };
  const add = (x, rule) => bad.push({ line: x.node.loc.start.line, rule, t: T(x.node).slice(0, 60) });
  const see = (x) => { if (!sending(x)) return; if (later(x)) add(x, "again"); else if (waited(x)) add(x, "wait"); };
  /** 답을 넣기 전에 확인했는가 */
  const asked = (x) => {
    if (x.findParent((p) => p.isIfStatement() || p.isFunction())?.isIfStatement()) return true;
    let last = 0, ok = false; const g = up(x), pos = x.node.start;
    g.traverse({ Function(q) { q.skip(); }, AwaitExpression(q) { if (q.node.end <= pos) last = Math.max(last, q.node.end); } });
    g.traverse({ Function(q) { q.skip(); }, IfStatement(q) { if (q.node.start >= last && q.node.end <= pos && /\breturn\b/.test(T(q.node.consequent))) ok = true; } });
    return ok;
  };
  traverse(babelParse(src, path, true), {
    MemberExpression(x) { if (NOW.test(T(x.node)) && !(x.parentPath.isMemberExpression() && NOW.test(T(x.parent)))) see(x); },
    OptionalMemberExpression(x) { if (NOW.test(T(x.node))) see(x); },
    CallExpression(x) {
      if (HERE.test(T(x.node.callee))) see(x);
      if (T(x.node.callee) === "applySheetRes" && waited(x) && !asked(x)) add(x, "answer");
    },
    AssignmentExpression(x) { if (/^(M\.sheet|N\.sheet!?\.rows)$/.test(T(x.node.left)) && (waited(x) || /\bawait\b/.test(T(x.node.right))) && !(asked(x) && !/\bawait\b/.test(T(x.node.right)))) add(x, "answer"); },
  });
  return bad;
}

const SAMPLES = [
  ["async function f() { await saveChain; await api('anaAiConfirm', { run_id: AIS.runId }); }", 1],
  ["async function f() { await whole(app, () => api('mockSetupPaste', { id, cells })); await addKeyed(app, api('mockItemAdd', { id: M.id })); }", 1],
  ["async function f() { await run(app, async () => { const body = { center_id: A.center }; await api('anaCenterSave', body); }); }", 1],
  ["async function f() { const id = await g(); await api('anaDelete', { ...keyArgs(), base }); }", 1],
  ["const Q = cellQueue({ put: async (q) => api('anaCell', { id: E.paper.id }) })", 1],
  ["async function f() { const r = await api('anaCells', { id: pid }); applySheetRes(r); }", 1],
  ["async function f() { M.sheet = await api('mockTakerDelete', { id }); }", 1],
  ["async function f() { const at = here(app); await run(app, async () => { await api('anaCenterSave', { center_id: at.center }); }); }", 0],
  ["async function f() { await api('anaDelete', { ...keyArgs() }); }", 0],
  ["async function f() { await g(); await api('anaSheet', keyArgs()); }", 0],
  ["async function f() { const r = await api('anaCells', { id: pid }); if (E.paper?.id === pid) applySheetRes(r); }", 0],
  ["async function f() { const r = await api('anaSheet', a); if (E.key !== key) return; applySheetRes(r); }", 0],
  ["const v = html`<button @click=${() => void api('anaDelete', { id: M.id })}></button>`", 0],
];

const walk = (d) => (statSync(join(ROOT, d)).isFile() ? [d] : readdirSync(join(ROOT, d)).flatMap((f) => walk(`${d}/${f}`))).filter((f) => f.endsWith(".ts"));
if (process.argv.includes("--self")) {
  const wrong = SAMPLES.filter(([s, n]) => scan("s.ts", s).length !== n);
  if (wrong.length) { console.error(`pick-at-check --self 실패:\n${wrong.map(([s, n]) => `  기대 ${n} · 나옴 ${scan("s.ts", s).length}: ${s}`).join("\n")}`); process.exit(1); }
  console.log(`누른 때의 것 표본 ${SAMPLES.length}개 모두 기대대로`);
} else {
  const all = process.argv.includes("--all"), files = (all ? ["web/src"] : DIRS).flatMap(walk).filter((f) => !f.startsWith("web/src/areas/class/"));
  const bad = files.flatMap((f) => scan(f, readFileSync(join(ROOT, f), "utf8")).map((b) => `✗ [${b.rule}] ${f}:${b.line} ${b.t}`));
  if (bad.length) {
    console.error(`${bad.join("\n")}\n기다린 뒤에 지금 보는 것을 읽습니다. 누른 때 잡은 것(const at = …)으로 보내고, 답은 그 시험을 아직 보고 있을 때만 화면에 넣으세요.`);
    if (!all) process.exit(1);
  } else console.log(`누른 때의 것으로 저장하는지 검사 통과(파일 ${files.length}개)`);
}
