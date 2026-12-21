// 누름 점검(항목 117) 결과 JSON → 사람이 읽는 표(md).  node tools/click-audit-report.mjs <results.json[,results2.json…]> <report.md> [까닭.json]  (나눠 돌린 결과는 쉼표로 이어 줌)
//   까닭.json(선택): [{ "match": { "type": "...", "key": "정규식", "kind": "..." }, "where": "파일:줄", "fix": "공용 | 화면마다", "note": "..." }]
//   — 사람이 코드를 읽고 찾은 까닭을 표의 '파일:줄'·'고침' 칸에 붙인다(도구는 까닭을 짐작하지 않는다).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [, , inPath, outPath, causePath] = process.argv;
if (!inPath || !outPath) { console.error("쓰는 법: node tools/click-audit-report.mjs <results.json[,…]> <report.md> [까닭.json]"); process.exit(2); }
// 여러 번 나눠 돌린 결과는 쉼표로 이어 준다(예: a/results.json,b/results.json) — 배열은 이어 붙이고 화면은 합친다
const PARTS = inPath.split(",").map((f) => JSON.parse(readFileSync(f, "utf8")));
// 거른 범위(spec 의 R.scope: 작업공간·역할·메뉴, 다 돌면 빈 글자). 나눠 돌린 것을 합치면 범위들을 이어 붙인 것 — 누른 수 기준은 같은 범위의 앞 실행끼리만 맞댄다
const SCOPE = [...new Set(PARTS.map((p) => p.scope ?? ""))].sort().join(" + ");
const R = PARTS.reduce((a, b) => {
  for (const k of ["clicks", "unreachable", "reload", "back", "race", "save", "server", "notes"]) a[k] = [...(a[k] ?? []), ...(b[k] ?? [])];
  a.screens = { ...b.screens, ...a.screens };
  a.sets = [...new Set([...(a.sets ?? []), ...(b.sets ?? [])])];
  if (b.head && a.head && b.head !== a.head) a.head = `${a.head} / ${b.head}`;
  return a;
});
const CAUSES = causePath ? JSON.parse(readFileSync(causePath, "utf8")) : [];
const menuSrc = readFileSync(new URL("../web/src/shared/core/menu.ts", import.meta.url), "utf8");
const MENU = Object.fromEntries([...menuSrc.matchAll(/key: "(\w+)", name: "([^"]+)"/g)].map((m) => [m[1], m[2]]));
const NO_RESPONSE_MS = 200, SLOW_MS = 1000;
// 쓰기·읽기: 이름으로 짐작하지 않고 tests/server/race_map.json(서버 동작 전부의 '읽기'·'저장' 목록 — spec 과 같은 파일)을 읽는다. 목록에 없으면 '모름'
const RACE_MAP = JSON.parse(readFileSync(new URL("../tests/server/race_map.json", import.meta.url), "utf8"));
const READS = new Set(RACE_MAP.읽기), WRITES = new Set(Object.keys(RACE_MAP.저장));
const kindOf = (a) => READS.has(a) ? "읽기" : WRITES.has(a) ? "저장" : "모름";
// 화면이 몇 초마다 스스로 부르는 확인(누른 것과 상관없는 배경 요청). 코드에서 찾은 것: scores/state.ts mockRev · scores/naesin/state.ts naesinRev ·
// scores/naesin/state.ts naesinPing ·
// admission essaystate admEssayAiJob · iqstate admIqAiJob · report admJobGet. 실패 시험에서 이것만 실패한 경우는 따로 센다.
const POLL = new Set(["mockRev", "naesinRev", "naesinPing", "admEssayAiJob", "admIqAiJob", "admJobGet"]);
// 주기 확인이 저장 두 번 시험 동안 두 번 나가는 것이 정상인 까닭(동작마다, 코드에서 확인). race_map 은 이 가운데 다섯을 '저장'으로 본다(서버에서 쓰기를 함).
//   누른 것과 상관없이 몇 초마다 나가므로 '두 번 눌림'에서 빼고 '주기 확인 두 번'으로 따로 적는다(흠 수에 넣지 않음 — 3abb43b 다시 돌리기에서 두 번 눌림 12 가 모두 mockRev 였다).
//   (#167 검수 8 때는 흠으로 세고 까닭만 붙였다.)
const POLL_WHY = {
  mockRev: "성적 입력 화면이 5초마다 변경 번호 확인 + 함께 보는 중 신호(scores/state.ts)",
  naesinRev: "내신 입력 화면이 5초마다 변경 번호 확인(scores/naesin/state.ts)",
  naesinPing: "내신 입력 화면이 15초마다 함께 보는 중 신호(scores/naesin/state.ts)",
  admEssayAiJob: "자소서 AI 작업이 끝날 때까지 진행 확인(admission/essaystate.ts)",
  admIqAiJob: "예상질문 AI 작업이 끝날 때까지 진행 확인(admission/iqstate.ts)",
  admJobGet: "생기부 작업이 끝날 때까지 3초마다 진행 확인(admission/flow.ts)",
};
const withWhy = (d) => { const a = d.split("×")[0]; return POLL_WHY[a] ? `${d}(주기 확인일 수 있음: ${POLL_WHY[a]})` : d; };
// 이름 목록(POLL)에 없는 주기 확인: spec 이 2초 넘는 타이머 안에서 나간 요청에 bg 표시를 붙이고(tests/e2e/audit_lib.ts RECORDER), 그 되풀이는 bgDup 에 따로 적는다(예: 모의고사 추이 화면의 10초마다 시험 목록 mockList — 5절 1번)
const bgWhy = (d) => `${d}(주기 확인: 타이머 안에서 나감)`;

const menuOf = (key) => MENU[(key ?? "").split("/")[1] ?? ""] ?? (key ?? "").split("/")[1] ?? "?";
// 줄 이름: 학생 이름처럼 자료에서 온 글자는 묶을 때 빼고(첫 줄·옆 건 명단) 단추 글자는 남긴다
const labelOf = (c) => ["첫 줄", "첫 줄 링크", "옆 건 명단"].includes(c.kind) || !c.label ? c.kind : `${c.kind} [${c.label}]`;
const where = (c) => `${c.ws} · ${menuOf(c.kind === "위 띠 메뉴" ? c.to : c.from)} › ${c.kind === "위 띠 메뉴" ? "(홈에서)" : (c.fromTitle || c.from.split("/").slice(1).join("/"))} › ${labelOf(c)}`;
const ms = (v) => v === null || v === undefined || v < 0 ? "없음" : `${v}ms`;

const clicks = R.clicks ?? [];
const base = clicks.filter((c) => !c.delay && !c.fail);
const targets = new Set(clicks.map((c) => `${c.ds}|${c.ws}|${c.role}|${c.from}|${c.kind}|${c.label}`));
const screens = Object.keys(R.screens ?? {});

/** 흠 모으기: 같은 자리·같은 종류는 한 줄로(자료·역할·잰 값은 모아 보임) */
const D = new Map();
function add(type, c, val, extra = {}) {
  const k = `${type}|${c.ws}|${c.from}|${labelOf(c)}`;
  const d = D.get(k) ?? { type, at: where(c), key: c.from, kind: c.kind, ws: c.ws, vals: [], who: new Set(), shots: new Set(), ...extra };
  d.vals.push(val); d.who.add(`${c.ds}/${c.role}`);
  if (c.shot) d.shots.add(c.shot);
  D.set(k, d);
}
for (const c of clicks) {
  const reqs = c.reqs ?? [];
  const own = reqs.filter((q) => !POLL.has(q.a) && !q.bg);
  // 1. 무반응: 누른 뒤 200ms 안에 눈에 보이는 변화가 없음(주소·DOM·불러오는 표시 모두 없음)
  // 이미 켜진(고른) 것을 다시 누름: 화면이 그대로인 것이 맞다 — 주소에 지금 값만 적혀도(urlChanged) 무반응으로 세지 않는다(항목 117: 집중관리 교사 표의 고른 줄)
  const first = c.fileChooser >= 0 ? Math.min(c.first ?? Infinity, c.fileChooser) : c.first; // 파일 고르는 창이 열린 것도 반응(총괄 msg_d65f1b0f1cde)
  if (!c.fail && !(c.wasOn && (!c.urlChanged || c.after?.same)) && (first === null || first > NO_RESPONSE_MS)) add("무반응", c, `첫 변화 ${ms(first)}${c.delay ? `(응답 ${c.delay / 1000}초 늦춤)` : ""}`);
  // 2. 불러오는 표시 없음: 응답을 늦춘 동안(0.25초~) 불러오는 표시가 한 번도 없음
  if (c.delay && own.length && c.pend && c.pend.n > 0 && !c.pend.loading) {
    const look = c.pend.frozen ? "앞 화면이 그대로 멈춰 보임" : c.pend.blank ? "빈 화면" : c.pend.noneWhileLoading ? "'없습니다' 안내가 잘못 보임" : "새 화면 틀만(표시 없음)";
    add("불러오는 표시 없음", c, `${c.delay / 1000}초 늦춤: ${look}`);
  } else if (c.delay && own.length && c.pend?.noneWhileLoading) add("불러오는 표시 없음", c, `${c.delay / 1000}초 늦춤: 불러오는 동안 '없습니다' 안내가 함께 보임`);
  // 3. 실패 때 안내 없음
  if (c.fail && reqs.length && !own.length) { if (!(c.seen ?? {}).error) add("배경 확인 실패 안내 없음", c, `${c.fail}: ${reqs.map((q) => q.a).join(", ")} 만 실패 — 화면은 앞 자료 그대로, 안내 없음`); }
  else if (c.fail && reqs.length) {
    const s = c.seen ?? c.after ?? {};
    if (!s.error) add("실패 때 안내 없음", c, `${c.fail}: ${c.after?.loading ? "끝없는 불러오기" : c.after?.blank ? "빈 화면" : c.after?.same ? "앞 화면 그대로(아무 안내 없음)" : "안내 없이 화면만 바뀜"}`);
    else if (c.after?.loading) add("실패 때 안내 없음", c, `${c.fail}: 오류 글은 있으나 불러오는 표시가 끝나지 않음`);
    // 저장 실패에는 [다시 시도] 를 두지 않는다(화면_기준 4-8: 저장 실패 띠는 [닫기]만) — 실패시킨 자기 요청이 모두 저장이면 세지 않는다
    else if (!s.retry && !own.every((q) => kindOf(q.a) === "저장")) add("다시 시도 없음", c, `${c.fail}: '${(s.errText || "").slice(0, 40)}' — [다시 시도] 없음`);
  }
  // 4. 두 번 눌림: 응답 전에 한 번 더 눌렀을 때 같은 요청이 두 번
  // 저장(race_map '저장')·모르는 동작이 두 번 = 흠. race_map '읽기'만 두 번 = 따로(헛된 요청)
  const isPoll = (d) => POLL.has(d.split("×")[0]);
  const wDup = (c.dup ?? []).filter((d) => !isPoll(d) && kindOf(d.split("×")[0]) !== "읽기"), rDup = (c.dup ?? []).filter((d) => !isPoll(d) && kindOf(d.split("×")[0]) === "읽기"), pDup = (c.dup ?? []).filter(isPoll);
  if (c.dbl && wDup.length) add("두 번 눌림", c, wDup.join(", "));
  if (c.dbl && (pDup.length || c.bgDup?.length)) add("주기 확인 두 번", c, [...pDup.map(withWhy), ...(c.bgDup ?? []).map(bgWhy)].join(", "));
  if (c.dbl && rDup.length) add("두 번 누르면 읽기 두 번", c, rDup.join(", "));
  // 같은 요청 되풀이(한 번 눌렀는데)
  if (!c.dbl && !c.fail && c.dup?.length) add("같은 요청 되풀이", c, c.dup.join(", "));
  // 6. 콘솔 오류(실패를 일부러 만든 경우는 뺌)
  if (!c.fail && c.logs?.length) for (const l of c.logs) add("콘솔 오류", c, l.slice(0, 120));
  // 늦은 응답 중 끝나지 않음
  // 늦춘 만큼보다 15초 넘게 더 걸림: 대개 요청이 앞 응답을 기다려 차례로 나가는 경우(늦춤 × 요청 수)
  // 자기 요청(주기 확인 뺌)만으로 판정: 자기 요청이 끝나지 않았거나 불러오는 표시가 남아 있을 때. 자기 요청은 다 끝났는데 조용해지지 않은 것은 주기 확인 탓이라 세지 않음
  const ownOpen = own.filter((q) => (q.ms ?? -1) < 0 && !q.f);
  if (!c.fail && c.settle === -1 && own.length && (ownOpen.length || c.after?.loading)) add("끝나지 않음", c, `${c.delay ? `${c.delay / 1000}초 늦춤에서 ` : ""}늦춤+15초 안에 다 뜨지 않음(그동안 요청 ${own.length}개: ${[...new Set(own.map((q) => q.a))].join(", ")})`);
}
const saveN = { all: 0, judged: 0, none: 0, dialog: 0 };
for (const s of R.save ?? []) {
  const c = { ws: s.ws, from: s.key, kind: "저장 단추", label: s.label, ds: s.ds, role: s.role, fromTitle: "" };
  const dlg = !!s.dialog || (s.nativeDialog ?? 0) > 0;
  saveN.all++; if (dlg) saveN.dialog++;
  // 저장 요청(주기 확인 POLL·읽기를 뺀 것 — 저장·모름)이 하나도 나가지 않았으면 두 번 눌림을 잴 수 없었던 것 — 통과로 세지 않고 '판단 못 함'.
  //   기다리는 사이 주기 확인이나 읽기만 나간 경우도 여기(검수 Cf157 낮음 1). '판단함'은 이 보고서가 정한다(spec 은 요청을 적기만).
  const acts = s.actions ?? [], sw = acts.filter((a) => !POLL.has(a) && kindOf(a) !== "읽기");
  if (!sw.length) {
    saveN.none++;
    const why = acts.length ? `저장 요청 없음(나간 것은 주기 확인·읽기뿐: ${[...new Set(acts)].join(", ")})` : "요청 없음";
    add("판단 못 함", c, `저장 두 번${s.edited !== undefined ? (s.edited ? `(${s.edited} 칸 고침)` : "(고칠 칸 없음)") : ""}: ${why}${s.confirm ? `(확인 창 [${s.confirm}]까지 두 번 눌렀으나 저장이 안 나감)` : dlg ? "(확인 창이 먼저 뜸)" : acts.length ? "" : "(빈 칸·막힘 등)"}`); continue;
  }
  saveN.judged++;
  // 주기 확인은 '주기 확인 두 번'으로 따로(흠 수에 넣지 않음). 확인 창을 거쳤으면 그 창의 단추 이름을 적는다. 고친 칸 종류도 적는다(editOne)
  const dups = s.dup ?? [], poll = (d) => POLL.has(d.split("×")[0]);
  const wd = dups.filter((d) => !poll(d) && kindOf(d.split("×")[0]) !== "읽기"), rd = dups.filter((d) => !poll(d) && kindOf(d.split("×")[0]) === "읽기"), pd = dups.filter(poll);
  if (wd.length) add("두 번 눌림", c, wd.join(", ") + (s.confirm ? ` — 확인 창 [${s.confirm}]을 두 번 누름` : "") + (s.edited ? ` (${s.edited} 칸 하나 고친 뒤)` : ""));
  if (pd.length || s.bgDup?.length) add("주기 확인 두 번", c, [...pd.map(withWhy), ...(s.bgDup ?? []).map(bgWhy)].join(", "));
  if (rd.length) add("두 번 누르면 읽기 두 번", c, rd.join(", "));
}
// 목록(race_map.json)에 없는 서버 동작: 쓰기인지 알 수 없어 점검이 실패로 끝난다
const unknown = [...new Set([...(R.unknownActions ?? []), ...clicks.flatMap((c) => (c.reqs ?? []).map((q) => q.a)).filter((a) => a && a !== "?" && kindOf(a) === "모름")])];
// 5. 느린 서버 동작(서버 다시 부르기, 가운데 값 > 1초)
const slow = (R.server ?? []).filter((s) => s.med > SLOW_MS).sort((a, b) => b.med - a.med);
for (const r of R.race ?? []) if (!r.ok && !r.skip) {
  const c = { ws: r.ws, from: r.key, kind: r.what, label: "", ds: r.ds, role: r.role, fromTitle: "" };
  add("늦은 응답이 덮음", c, (r.urlOk ? "주소는 나중 것인데 화면 내용이 나중 것만 연 화면과 다름" : "주소가 앞 것으로 돌아감") + (r.want !== undefined ? ` (조건 기대 ${r.want || "-"} · 실제 ${r.got || "-"}${r.wantH1 !== r.gotH1 ? ` · 제목 기대 ${r.wantH1} · 실제 ${r.gotH1}` : ""})` : "") + (r.diff ? ` — ${r.diff}` : ""));
}
// 왼쪽 줄이 보이는데 모두 href="#"(갈 곳 없음): 도구가 닿지 못한 것이 아니라 화면 흠(spec 이 hard 아님 + dead 로 적음)
for (const u of R.unreachable ?? []) if (u.dead) add("갈 곳 없는 왼쪽 줄", { ws: u.ws, from: u.what.replace(/^메뉴 | 의 왼쪽 목록$/g, ""), kind: "왼쪽 목록", label: "", ds: u.ds, role: u.role, fromTitle: "" }, u.why);
for (const b of R.back ?? []) if (!b.ok) add("뒤로 가기 다름", { ws: b.ws, from: b.from, kind: "뒤로 가기", label: "", ds: b.ds, role: b.role, fromTitle: "" }, `기대 ${b.expect} · 실제 ${b.got}`);
for (const r of R.reload ?? []) if (!r.same) add("새로 고침 다름", { ws: r.ws, from: r.key, kind: "새로 고침", label: "", ds: r.ds, role: r.role, fromTitle: "" }, `제목 '${r.before.t}' → '${r.after.t}' · 주소 ${r.before.h} → ${r.after.h}`);

for (const d of D.values()) {
  const m = CAUSES.find((x) => (!x.match.type || x.match.type === d.type) && (!x.match.kind || x.match.kind === d.kind) && (!x.match.key || new RegExp(x.match.key).test(d.key)));
  d.where = m?.where ?? ""; d.fix = m?.fix ?? ""; d.note = m?.note ?? "";
}
const all = [...D.values()];
const n = (t) => all.filter((d) => d.type === t).length;
const MAIN = ["무반응", "불러오는 표시 없음", "실패 때 안내 없음", "두 번 눌림", "콘솔 오류"];
const total = MAIN.reduce((a, t) => a + n(t), 0) + slow.length;
const OTHER = ["갈 곳 없는 왼쪽 줄", "다시 시도 없음", "배경 확인 실패 안내 없음", "두 번 누르면 읽기 두 번", "같은 요청 되풀이", "늦은 응답이 덮음", "새로 고침 다름", "뒤로 가기 다름", "끝나지 않음"];
const other = OTHER.reduce((a, t) => a + n(t), 0);
const sk = R.skipped ?? {};
// 닿지 못함(hard): 그 역할에 있어야 할 메뉴·왼쪽 줄이 다시 열어도 보이지 않음 — 그 뒤 화면이 통째로 안 재어지므로 점검 실패(끝 코드 4)
const hard = (R.unreachable ?? []).filter((u) => u.hard);
// 역할·자료마다 누른 곳 수(누른 횟수) — 기준보다 20% 넘게 줄면 눈에 띄게(흠 수가 줄어든 것이 덜 눌러서인지 고쳐서인지 표만 보고 가리게).
//   기준 = 지금까지 돈 실행들(같은 폴더 counts-history.json 또는 CLICK_AUDIT_HISTORY, 그리고 results.prev.json 또는 CLICK_AUDIT_PREV) 가운데 그 역할·자료의 가장 큰 값.
//   바로 앞 실행 하나만 보면 15%씩 이어 줄거나 앞 실행이 일부만 돌았을 때 못 잡는다(#167 검수 14). 이번 값은 끝에 기록에 더한다.
//   같은 범위(SCOPE)의 앞 실행만 기준으로 쓴다 — 작업공간 B 만 돈 묶음이 앞 작업공간 A 묶음을 기준으로 'A 409→0' 경고를 내던 것(cb0021d). 범위 기록이 없는 옛 기록은 다 돈 실행(빈 범위)으로 본다.
const perRole = (rs) => { const m = new Map(); for (const c of rs) { const k = `${c.ds}/${c.ws}/${c.role}`; m.set(k, (m.get(k) ?? 0) + 1); } return m; };
const cur = perRole(clicks);
const outDir = dirname(inPath.split(",")[0]);
const histPath = process.env.CLICK_AUDIT_HISTORY ?? join(outDir, "counts-history.json");
const prevPath = process.env.CLICK_AUDIT_PREV ?? join(outDir, "results.prev.json");
let history = [];
try { if (existsSync(histPath)) history = JSON.parse(readFileSync(histPath, "utf8")); } catch { history = []; }
try {
  if (existsSync(prevPath)) { const pr = JSON.parse(readFileSync(prevPath, "utf8")); history = [...history, { at: "results.prev.json", scope: pr.scope ?? "", counts: Object.fromEntries(perRole(pr.clicks ?? [])) }]; }
} catch { /* 앞 결과를 못 읽으면 기록만 쓴다 */ }
const allHistory = history;
history = history.filter((h) => (h.scope ?? "") === SCOPE);
const prev = history.length ? new Map() : null;
for (const h of history) for (const [k, v] of Object.entries(h.counts ?? {})) if (v > (prev.get(k) ?? 0)) prev.set(k, v);
const drops = prev ? [...prev.entries()].filter(([k, p]) => p >= 10 && (cur.get(k) ?? 0) < p * 0.8).map(([k, p]) => ({ k, p, c: cur.get(k) ?? 0 })) : [];
const L = [];
L.push(`화면 ${screens.length}개, 누른 곳 ${targets.size}개(누른 횟수 ${clicks.length}), 흠 ${total}개(무반응 ${n("무반응")} · 불러오는 표시 없음 ${n("불러오는 표시 없음")} · 실패 때 안내 없음 ${n("실패 때 안내 없음")} · 두 번 눌림 ${n("두 번 눌림")} · 느린 서버 동작 ${slow.length} · 콘솔 오류 ${n("콘솔 오류")}), 그 밖 ${other}개, 판단 못 함 ${n("판단 못 함")}개${unknown.length ? `, 목록에 없는 서버 동작 ${unknown.length}개(점검 실패)` : ""}${hard.length ? `, **닿지 못함 ${hard.length}곳(점검 실패)**` : ""}${drops.length ? `, **⚠ 기준(앞 실행들의 가장 큰 값)보다 누른 곳이 20% 넘게 준 역할·자료 ${drops.length}개 — 흠 수를 그대로 맞대지 말 것**` : ""}`);
L.push("");
L.push(`# 누름 점검 결과(항목 117)`);
L.push("");
L.push(`- 범위: 위 띠 메뉴 · 왼쪽 목록 · 화면 안 탭(8개까지) · 목록 첫 줄 · 첫 줄 단추(6개까지, 지우기·보내기 같은 단추 뺌) · 옆 건 명단 한 줄. 사이트의 모든 단추가 아니다 — 건너뛴 수는 '닿지 못한 것'.`);
L.push(`- 쓰기·읽기 가름: tests/server/race_map.json(읽기 ${READS.size} · 저장 ${WRITES.size}). 저장 두 번 시험 ${saveN.all}곳 — 판단함 ${saveN.judged} · 요청 없음(판단 못 함) ${saveN.none} · 확인 창이 뜸 ${saveN.dialog}`);
L.push(`- 기준 커밋: \`${R.head || "?"}\` · 시작 ${R.started} · 자료 ${(R.sets ?? []).join(" / ")} · 깊이 재기 자료 ${R.deep} (관리 역할)`);
L.push(`- 그 밖에 본 것: 갈 곳 없는 왼쪽 줄 ${n("갈 곳 없는 왼쪽 줄")} · 다시 시도 없음 ${n("다시 시도 없음")} · 배경 확인 실패 안내 없음 ${n("배경 확인 실패 안내 없음")} · 두 번 누르면 읽기 두 번 ${n("두 번 누르면 읽기 두 번")} · 같은 요청 되풀이 ${n("같은 요청 되풀이")} · 늦은 응답이 덮음 ${n("늦은 응답이 덮음")}(시험 ${(R.race ?? []).length} · 그 가운데 재지 못함 ${(R.race ?? []).filter((r) => r.skip).length}${(R.race ?? []).some((r) => r.skip) ? `: ${[...new Set((R.race ?? []).filter((r) => r.skip).map((r) => r.skip))].join(" · ")}` : ""}) · 새로 고침 다름 ${n("새로 고침 다름")}(시험 ${(R.reload ?? []).length}) · 뒤로 가기 다름 ${n("뒤로 가기 다름")}(시험 ${(R.back ?? []).length}) · 끝나지 않음 ${n("끝나지 않음")}`);
L.push(`- 흠으로 세지 않은 것: 주기 확인 두 번 ${n("주기 확인 두 번")}(누른 것과 상관없이 몇 초마다 나가는 확인 — ${[...POLL].join(", ")})`);
L.push(`- 한 번 누른 것(늦춤 없음) 기준 첫 변화: 가운데 ${median(base.map((c) => c.first).filter((x) => x !== null))}ms · 가장 늦은 것 ${Math.max(0, ...base.map((c) => c.first ?? 0))}ms · 다 뜰 때까지 가운데 ${median(base.map((c) => c.settle).filter((x) => x >= 0))}ms`);
L.push("");
L.push("## 흠 표");
L.push("");
L.push("| 메뉴 › 화면 › 누른 것 | 흠 종류 | 잰 값 | 파일:줄 | 고침 자리 | 자료/역할 |");
L.push("|---|---|---|---|---|---|");
const ORDER = [...MAIN, "판단 못 함", "갈 곳 없는 왼쪽 줄", "다시 시도 없음", "배경 확인 실패 안내 없음", "두 번 누르면 읽기 두 번", "같은 요청 되풀이", "늦은 응답이 덮음", "새로 고침 다름", "뒤로 가기 다름", "끝나지 않음", "주기 확인 두 번"];
for (const d of all.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.at.localeCompare(b.at, "ko"))) {
  const vals = [...new Set(d.vals)];
  L.push(`| ${esc(d.at)} | ${d.type} | ${esc(vals.slice(0, 3).join(" / "))}${vals.length > 3 ? ` 외 ${vals.length - 3}` : ""}${d.shots.size ? ` (사진 ${[...d.shots][0]}.png)` : ""} | ${esc(d.where)} | ${esc(d.fix)}${d.note ? ` — ${esc(d.note)}` : ""} | ${[...d.who].join(", ")} |`);
}
L.push("");
L.push(`## 느린 서버 동작(자료 ${(R.server ?? [])[0]?.ds ?? "-"}, 1초 넘는 것)`);
L.push("");
if (!(R.server ?? []).length) L.push("서버 다시 부르기를 하지 않았다.");
else {
  L.push(`다시 부른 읽기 동작 ${(R.server ?? []).length}개 중 ${slow.length}개가 1초를 넘었다.`);
  L.push("");
  L.push("| 동작 | 부른 화면 | 걸린 시간(3번) | 느린 질의(시험 DB 기록, 200ms 넘는 것 위 3개) |");
  L.push("|---|---|---|---|");
  for (const s of slow) L.push(`| ${s.action} | ${esc((s.screens ?? []).slice(0, 3).join(", "))} | ${s.ms.join(" / ")}ms | ${esc((s.slowQ ?? []).map((q) => `${q.ms}ms: ${q.q.slice(0, 160)}`).join(" ‖ ") || "-")} |`);
  const top = [...(R.server ?? [])].sort((a, b) => b.med - a.med).slice(0, 10);
  L.push("");
  L.push("가장 느린 10개(1초 아래 포함): " + top.map((s) => `${s.action} ${s.med}ms`).join(" · "));
}
L.push("");
L.push("## 역할·자료마다 누른 횟수" + (prev ? `(기준 = 같은 범위(${SCOPE || "전부"}) 앞 실행 ${history.length}번 가운데 가장 많이 누른 값)` : `(같은 범위(${SCOPE || "전부"}) 앞 실행 기록 없음)`));
L.push("");
L.push(prev ? "| 자료/작업공간/역할 | 이번 | 기준 | 바뀜 |" : "| 자료/작업공간/역할 | 이번 |");
L.push(prev ? "|---|---|---|---|" : "|---|---|");
for (const k of [...new Set([...cur.keys(), ...(prev ? prev.keys() : [])])]) {
  if (!prev) { L.push(`| ${k} | ${cur.get(k) ?? 0} |`); continue; }
  const a = cur.get(k) ?? 0, b = prev.get(k) ?? 0, d = drops.find((x) => x.k === k);
  L.push(`| ${k} | ${a} | ${b} | ${b ? `${a >= b ? "+" : ""}${Math.round(((a - b) / b) * 100)}%` : "새로"}${d ? " **⚠ 20% 넘게 줄어듦**" : ""} |`);
}
L.push("");
L.push("## 닿지 못한 것");
L.push("");
for (const u of hard) L.push(`- **닿지 못함 ${u.ds}/${u.ws}/${u.role}: ${u.what}** — ${u.why} · 주소 ${u.url ?? "?"} · 사진 shots/${u.shot}.png · 화면 ${JSON.stringify(u.dom ?? {})}${(u.logs ?? []).length ? ` · 콘솔 ${u.logs.join(" / ").slice(0, 300)}` : ""}`);
if (unknown.length) L.push(`- **목록(tests/server/race_map.json)에 없는 서버 동작 ${unknown.length}개: ${unknown.join(", ")}** — 쓰기인지 알 수 없어 다시 부르지 않았고 두 번 눌림은 흠으로 셌다. 목록을 고친 뒤 다시 돌린다(이 표는 실패).`);
if (sk.screens !== undefined) L.push(`- 건너뜀(범위 밖, 화면 ${sk.screens}개에서 센 것): 지우기·보내기 같은 첫 줄 단추 ${sk.deny}개${(sk.denyLabels ?? []).length ? `(${sk.denyLabels.slice(0, 12).join(" · ")}${sk.denyLabels.length > 12 ? " 등" : ""})` : ""} · 첫 줄 단추 6개 넘는 것 ${sk.overBtn}개 · 첫 줄 밖의 줄 ${sk.rows}개 · 탭 8개 넘는 것 ${sk.overTab}개`);
else L.push("- 건너뛴 수는 이 결과 파일에 없다(도구 고치기 전 결과).");
for (const u of (R.unreachable ?? []).filter((x) => !x.hard && !x.dead)) L.push(`- ${u.ds}/${u.ws}/${u.role}: ${u.what} — ${u.why}`);
for (const x of new Set(R.notes ?? [])) L.push(`- ${x}`);
writeFileSync(outPath, L.join("\n") + "\n");
// 이번 값을 기록에 더한다(같은 실행의 표를 다시 만들 때는 더하지 않음 — 시작 시각으로 가림)
const stamp = R.started ?? "";
if (cur.size && !allHistory.some((h) => h.at === stamp && stamp)) {
  const own = existsSync(histPath) ? JSON.parse(readFileSync(histPath, "utf8")) : [];
  writeFileSync(histPath, JSON.stringify([...own, { at: stamp, head: R.head ?? "", scope: SCOPE, counts: Object.fromEntries(cur) }], null, 1));
}
console.log(L[0]);
if (unknown.length) { console.error(`목록(tests/server/race_map.json)에 없는 서버 동작: ${unknown.join(", ")} — 점검 실패`); process.exitCode = 3; }
if (hard.length) { console.error(`닿지 못함 ${hard.length}곳(있어야 할 메뉴·왼쪽 줄이 다시 열어도 보이지 않음) — 점검 실패. 보고서 '닿지 못한 것'의 사진·주소를 보세요`); process.exitCode = 4; }
if (drops.length) console.error(`⚠ 기준(앞 실행들의 가장 큰 값)보다 누른 곳이 20% 넘게 준 역할·자료: ${drops.map((d) => `${d.k} ${d.p}→${d.c}`).join(", ")}`);

function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
function esc(s) { return String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " "); }
