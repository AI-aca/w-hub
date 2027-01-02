// 내신(위 메뉴): 옛 [성적 › 내신] 과 옛 [분석] 을 한 메뉴로(docs/화면_기준.md 1-2, 계획서 3장).
// 왼쪽 = 화면 목록 10개, 묶음 둘 + 아래 칸: [내신 성적](영역 scores_naesin) 성적 입력 · 성적 통계 · 학교별 점수 변화 · 학생별 점수 변화 · 우수자 명단
//                                  [기출 분석](영역 analysis) 문항 입력 · 문항 리포트 · 출제 통계 · 기출 시험 목록 / 아래 칸 내신 설정(관리)
// 조건 줄 = 두 묶음이 같이 쓰는 하나: 센터 · 학년도 · 과목 · 학교급 · 학교 · 학년 · 시험 4개 순서(원장님 결정 12-24). 기출 분석은 문항이 들어간(리포트가 있는) 시험 · 학교 · 학년을 표시.
// 고른 값은 주소(?c=&y=&s=&l=&sc=&g=&e=)에 남아 화면을 옮겨도 이어진다. 이번에는 같은 값만 이어 준다(두 묶음 상태를 하나로 합치지 않음).
// 주소: #/<작업공간>/naesin/<화면 키>. 성적 = input·stats·school·student·honor·log, 기출 분석 = route.ts PAPER_KEYS(qinput…).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { href, markQ, PAPER_KEYS, qChanged, withQ } from "../shared/core/route";
import { isValid, thisSchoolYear } from "../shared/core/naesin_calc";
import { paperMark, scoreMark } from "../shared/core/naesin_pick";
import { askLeaveFor } from "../shared/ui/dialog";
import type { App, View } from "./app";
import { can } from "./app";
import { cf, centerPick, condBar, head, screenNav } from "./layout";
import { unknownScreen } from "./denied";
import { NAESIN_SCREENS, naesinView } from "../areas/scores/naesin/view";
import { keyOf as nKeyOf, loadMarks as loadNMarks, N, savePick as saveN, schoolsOf as nSchools, subjectsOf as nSubjects } from "../areas/scores/naesin/state";
import { applyBlankQ, blankQ } from "../areas/scores/naesin/blank";
import { applyHonorQ, honorExam, honorQ } from "../areas/scores/naesin/honor";
import { applyStudentQ, enterResults, fewWhy, manyTakers, qRows, studentQ, takersOf } from "../areas/scores/naesin/results";
import { analysisView, PAPER_SCREENS, paperPick } from "../areas/analysis/view";
import { A, activeSubjects, loadMarks as loadAMarks, schoolsOf as aSchools, shownSchools, statsLevel, yearOptions } from "../areas/analysis/state";

// 한 왼쪽 목록 안에서 그림이 겹치지 않게(접으면 그림만 보임 — 총괄 판정 072532 새 G): 성적 입력 연필 · 문항 입력 할 일, 성적 통계 막대 · 출제 통계 시그마, 우수자 명단 과녁 · 기출 시험 목록 목록
const ICON: Record<string, string> = { input: "pencil", stats: "bars", school: "trend", student: "users", honor: "target", log: "history",
  qinput: "tasks", qreport: "doc", qstats: "sigma", qlist: "list", qsettings: "gear" };
const toPaper = Object.fromEntries(Object.entries(PAPER_KEYS).map(([k, v]) => [v, k])) as Record<string, string>;
const SLOTS: [number, string][] = [[1, "중간"], [1, "기말"], [2, "중간"], [2, "기말"]];
const LEVEL: Record<string, string> = { 중: "중학교", 고: "고등학교" };

/** 영역이 이 작업공간에서 켜져 있고(ready) 볼 권한이 있는지 */
const areaOn = (app: App, area: string): boolean =>
  can(app, area, "viewer") && app.me.areas.some((a) => a.workspace_id === app.ws && a.area === area && a.ready);

/** 화면마다 효과 없는 조건 칸(화면_기준 3-0) — 이 한 곳에서 정한다. 숨긴 칸의 값은 그 화면의 조건 줄 목록·요약 글·기록 점·주소에 쓰지 않고(주소에서 읽지도 않음),
 *  상태에는 그대로 남겨 칸이 있는 화면으로 돌아가면 다시 쓴다(지우지 않음). 왼쪽 화면 목록 링크는 모든 값을 싣는다.
 *  우수자 명단 = 센터 전체(학교급·학교·학년 없음) · 학교별 점수 변화 = 모든 학년도·모든 회차 · 학생별 점수 변화 = 모든 회차·모든 학교급 · 기출 시험 목록 = 시험·학교급 없음 */
type Field = "year" | "exam" | "level" | "school" | "grade";
const HIDE: Record<string, Field[]> = { honor: ["level", "school", "grade"], school: ["year", "exam"], student: ["exam", "level"] };
const HIDE_PAPER: Record<string, Field[]> = { list: ["exam", "level"] };
/** tab = 성적 화면 키(input·student…) 또는 기출 분석 탭 키(list·stats…) */
export const hiddenOf = (paper: boolean, tab: string): Set<Field> => new Set((paper ? HIDE_PAPER : HIDE)[tab] ?? []);
const Q_KEY: Record<Field, string> = { year: "y", exam: "e", level: "l", school: "sc", grade: "g" };
/** 주소 화면 키 → 조건 줄 탭 키(기출 분석은 qlist → list) */
const tabOf = (paper: boolean, screen: string): string => (paper ? PAPER_KEYS[screen] ?? "" : screen);

/** 고른 값(주소 조건) — 지금 보고 있는 묶음의 상태에서. screen 을 주면 그 화면이 숨기는 칸은 빼고(주소에 새지 않게), 안 주면 모두(왼쪽 화면 목록 링크) */
type Q = Record<string, string | number>;
const qOf = (paper: boolean, screen = ""): Q => {
  const q: Q = paper
    ? { c: A.center, y: A.year, s: A.subject, l: A.level, sc: A.school, g: A.grade, e: A.sem ? `${A.sem}-${A.period}` : "" }
    : { c: N.center, y: N.year, s: N.subject, l: N.level, sc: N.school, g: N.grade, e: `${N.sem}-${N.period}`, ...(screen === "honor" ? honorQ(N.ws, N.center) : screen === "student" ? studentQ() : screen === "input" ? blankQ() : {}), // 우수자 명단만: 기준 점수·거른 학교 · 학생별 점수 변화만: 고른 학생
      ...(SEE.has(screen) && (OWN.has(screen) ? handAt === screen : handAt) ? { h: 1 } : {}) }; // h = 사람이 고른 시험(주소를 받은 분에게도 · 새로 고쳐도 그 시험 그대로)
  for (const f of hiddenOf(paper, tabOf(paper, screen))) delete q[Q_KEY[f]];
  return q;
};

/** 숨긴 칸의 값은 주소에 싣지 않으므로, 새로 고쳐도 남게 이 탭의 저장(sessionStorage)에 고른 값 전부를 둔다(#154 확인 검수 L-1).
 *  센터·과목은 브라우저 저장(savePick)이 따로 맡는다. 학년도·시험은 사람이 고른 것만(저절로 고른 것은 다음에도 저절로 고르게).
 *  주소를 남에게 준 경우 받는 사람의 탭에는 이 저장이 없어 그 사람의 기본값(기록 있는 가장 최근 시험)으로 열린다 */
const KEEP = (paper: boolean, ws: string) => `whub.naesin.q.${paper ? "a" : "n"}.${ws}`;
function keepQ(paper: boolean): void {
  const q = qOf(paper), out: Record<string, string> = {};
  for (const k of ["c", ...Object.values(Q_KEY)]) out[k] = String(q[k] ?? "");
  if (!paper && N.autoYear) delete out.y;
  if (!paper && !N.userExam) delete out.e;
  out.cn = paper ? A.cname : N.cname; // 센터 이름: 새로 고친 뒤 그 센터가 목록에서 빠졌을 때 알림에 쓴다
  if (handAt) out.hand = handAt; // 직접 고른 시험은 새로 고친 뒤에도 자료 있는 시험으로 옮기지 않게(seeExam)
  try { sessionStorage.setItem(KEEP(paper, paper ? A.ws : N.ws), JSON.stringify(out)); } catch { /* 저장 불가 브라우저 */ }
}
function keptQ(paper: boolean): Record<string, string> {
  try { const v = JSON.parse(sessionStorage.getItem(KEEP(paper, paper ? A.ws : N.ws)) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}

/** 주소 조건을 한 묶음 상태에 넣는다(그 묶음 상태가 이 작업공간 것이고 처음 목록을 받은 뒤에만 — 부르는 쪽이 확인).
 *  이 화면이 숨기는 칸은 주소에서 읽지 않고, 주소에 없거나 숨긴 칸은 이 탭의 저장(keepQ)에서 채운다 */
function applyQ(url: Record<string, string>, paper: boolean, screen: string): void {
  const hid = hiddenOf(paper, tabOf(paper, screen));
  const k0 = keptQ(paper), kept = url.c && k0.c && url.c !== k0.c ? {} : k0; // 다른 센터 주소면 저장 값(학교 등)은 쓰지 않는다
  // 센터 · 시험이 적힌 주소는 고른 것을 모두 적은 주소라, 이 화면에 있는 칸이 비어 있으면 '전체'다 — 앞에 고른 학교 · 학년이 되살아나 홈에서 연 시험의 줄을 가리지 않게
  if (url.c && url.e) for (const f of ["level", "school", "grade"] as Field[]) if (!hid.has(f)) delete kept[Q_KEY[f]];
  if (url.h && url.e) handAt = screen || "input"; // 시험을 골라서 온 길([이 시험의 성적 통계 보기] 등): 다른 시험으로 옮기지 않는다
  if (kept.hand && !handAt) handAt = kept.hand; // 새로 고친 뒤에만(그 밖에는 지금 값이 더 새것)
  const q: Record<string, string> = { ...kept };
  for (const [k, v] of Object.entries(url)) if (!(Object.keys(Q_KEY) as Field[]).some((f) => hid.has(f) && Q_KEY[f] === k)) q[k] = v;
  if (!Object.keys(q).length) return;
  const h = new Set([...hid].filter((f) => !(Q_KEY[f] in kept))); // 숨긴 칸: 저장 값이 있으면 그것으로, 없으면 건드리지 않음(상태에 남은 값 그대로)
  const num = (k: string) => Number(q[k] ?? "") || 0, nameC = [k0, keptQ(!paper)].find((k) => k.cn && k.c === url.c)?.cn ?? "";
  const [es, ep] = (q.e ?? "").split("-");
  const sem = Number(es) || 0, period = ep === "중간" || ep === "기말" ? ep : "";
  if (!paper) {
    if (num("c") && N.boot?.centers.some((c) => c.id === num("c"))) N.center = num("c");
    else if (num("c") && url.c) { N.center = N.seenC = num("c"); N.cname = nameC; } // 주소가 가리킨 센터를 볼 수 없으면 첫 센터를 대신 열지 않는다
    if (num("y") && !h.has("year")) { N.year = num("y"); N.autoYear = false; }
    if (q.s) N.subject = q.s;
    if (url.s) N.known = `${N.center}|${url.s}`; // 주소가 가리킨 과목이 꺼져 있으면 첫 과목을 대신 열지 않는다
    if (!h.has("level")) N.level = q.l === "중" || q.l === "고" ? q.l : "";
    if (!h.has("school")) N.school = num("sc");
    if (!h.has("grade")) N.grade = [1, 2, 3].includes(num("g")) ? num("g") : 0;
    if (sem && period && !h.has("exam")) { N.sem = sem; N.period = period; N.auto = false; N.userExam = true; }
  }
  else {
    if (num("c") && A.boot?.centers.some((c) => c.id === num("c"))) A.center = num("c");
    else if (num("c") && url.c) { A.center = A.seenC = num("c"); A.cname = nameC; }
    if (num("y") && !h.has("year")) A.year = num("y");
    if (q.s) A.subject = q.s;
    if (url.s) A.known = `${A.center}|${url.s}`;
    const sc = aSchools().find((s) => s.id === num("sc"));
    if (!h.has("school")) A.school = sc ? sc.id : 0;
    if (sc && !h.has("school")) A.level = sc.level; else if ((q.l === "중" || q.l === "고") && !h.has("level")) A.level = q.l;
    if (!h.has("grade")) A.grade = [1, 2, 3].includes(num("g")) ? num("g") : 0;
    if (!h.has("exam")) { A.sem = sem && period ? sem : 0; A.period = sem && period ? period : ""; }
  }
}

const pend = { n: true, a: true, ws: "", paper: null as boolean | null };
/** 사람이 시험 단추를 마지막으로 직접 누른 화면(주소의 화면 키, "" = 누른 적 없음, 두 묶음 공용). N.userExam 은 주소의 시험(e=)도 고른 것으로 쳐서 화면을 옮길 때 실려 온 시험과 가르지 못한다 */
let handAt = "";
/** 보는 화면이 저절로 연 시험: base = 들고 온 시험(비어 있음), to = 대신 연 시험. 왼쪽 목록 링크는 base 를 실어 입력 화면은 원래 시험으로 열린다 */
let moved: { base: string; to: string; why: string } | null = null;
/** 우수자 명단의 첫 시험을 정한 범위(작업공간|센터|학년도|과목). 화면에 들어올 때 한 번만 정한다 — 기준 점수 · 묶음을 바꿨다고 시험이 저절로 바뀌지 않게 */
let honorAt = "";
/** 다른 화면에서 고른 시험을 따라오지 않는 화면(찾기 시험 다섯째 A07 · A14): 그 시험에 볼 것이 없으면 볼 것이 있는 시험을 열고 까닭을 한 줄로. 이 화면에서 직접 고른 시험만 지킨다 */
const OWN = new Set(["honor", "qreport"]);
const slotKo = (e: string): string => e.replace("-", "학기 ");
/** 시험이 있어야 볼 것이 있는 화면. 입력 화면(input · qinput)은 여기 없음 — 비어 있는 시험을 채우는 곳이라 들고 온 시험 그대로 */
const SEE = new Set(["stats", "honor"]), SEE_PAPER = new Set(["stats", "report"]);
/** 첫 시험 옮기기. why = 화면에 보일 까닭 한 줄("" = 보이지 않음) */
function moveTo(S: typeof N | typeof A, base: string, to: string, why: string): void {
  moved = to === base ? null : { base, to, why };
  const [s, p] = to.split("-"); S.sem = Number(s); S.period = p;
}
/** 보는 화면(성적 통계 · 우수자 명단 · 출제 통계 · 문항 리포트)의 첫 시험: 사람이 고른 시험이 아니고(OWN 화면은 그 화면에서 고른 것만) 지금 시험에 자료가 없으면
 *  (고른 학교 · 학년 · 학교급에서) 자료가 있는 가장 최근 시험으로. 성적 통계는 응시가 아주 적은 시험도 건너뛰고 까닭을 한 줄로(results.ts manyTakers — 우수자 명단과 같은 규칙). 자료가 하나도 없거나 '전체'면 그대로 — 빈 시험이 먼저 열려 자료가 없는 줄 알던 것(찾기 시험 A07 · A14) */
function seeExam(app: App, paper: boolean, tab: string): void {
  const S = paper ? A : N;
  const screen = paper ? toPaper[tab] : tab;
  if (tab !== "honor" || paper) honorAt = "";
  if ((OWN.has(screen) ? handAt === screen : handAt) || !S.sem || !(paper ? SEE_PAPER : SEE).has(tab) || (!paper && N.auto) || S.marksAt !== `${S.center}|${S.year}|${S.subject}`) return;
  const cur = `${S.sem}-${S.period}`, base = moved?.to === cur ? moved.base : cur;
  if (screen === "honor") {
    const at = `${S.ws}|${S.marksAt}`, r = honorAt === at ? null : honorExam(app, base);
    if (r) { honorAt = at; moveTo(S, base, r.to, r.why); }
    return;
  }
  const level = paper && tab === "stats" ? statsLevel() : S.level;
  const lv = new Map((paper ? aSchools() : nSchools(N.center)).map((s) => [s.id, s.level]));
  if (!paper && !qRows(app, false)) return; // 원자료를 받는 중 — 받은 뒤 정한다
  const has = ([sem, period]: [number, string]): boolean => paper
    ? (A.marks?.papers ?? []).some((p) => p.n > 0 && p.semester === sem && p.period === period && (A.school ? p.school_id === A.school : !level || lv.get(p.school_id) === level) && (!A.grade || p.grade === A.grade))
    : (takersOf(app, { sem, period, school: N.school, grade: N.grade, level }) ?? 0) > 0;
  const many = paper ? null : manyTakers(app), good = (x: [number, string]) => has(x) && (!many || many.ok.has(`${x[0]}-${x[1]}`));
  const at = SLOTS.find(([s, p]) => `${s}-${p}` === base), late = [...SLOTS].reverse();
  const hit = at && good(at) ? at : late.find(good) ?? (at && has(at) ? at : late.find(has));
  const to = hit ? `${hit[0]}-${hit[1]}` : base;
  moveTo(S, base, to, screen === "qreport" ? `${A.school || A.grade ? "고른 학교·학년의 " : ""}${slotKo(base)}에는 문항이 없어, 문항이 있는 가장 최근 시험(${slotKo(to)})을 열었습니다.` : many ? fewWhy(many, base, to) : "");
}
export function naesinMenu(app: App): View {
  const scoreOn = areaOn(app, "scores_naesin"), paperOn = areaOn(app, "analysis");
  // 메뉴 첫 화면(주소에 화면이 없을 때): 입력 권한이 없으면 보는 화면 — 성적은 성적 통계, 기출 분석만이면 출제 통계. 입력 권한이면 그대로 입력 화면
  const want = app.route.parts[0] || (scoreOn ? (can(app, "scores_naesin", "editor") ? "" : "stats") : paperOn && !can(app, "analysis", "editor") ? "qstats" : "");
  const paperKey = PAPER_KEYS[want];
  const paper = paperOn && (!!paperKey || !scoreOn);
  if (!scoreOn && !paperOn) return { main: html`${head({ title: "내신" })}<div class="content"><div class="empty">내신을 볼 권한이 없습니다. 관리자에게 요청하세요.</div></div>` };
  // 화면 목록에 없는 세부 주소는 안내(모의고사·실전특강·관리와 같은 판정)
  const missing = unknownScreen("내신", want, [...NAESIN_SCREENS.map((s) => s.key), "log", ...Object.keys(PAPER_KEYS)],
    { href: href(app.ws, "naesin"), label: `‘${scoreOn ? (can(app, "scores_naesin", "editor") ? "성적 입력" : "성적 통계") : can(app, "analysis", "editor") ? "문항 입력" : "출제 통계"}’ 화면으로 가기` });
  if (missing) return { side: nav(app, scoreOn, paperOn, "", app.route.q), main: missing };
  // 주소 조건은 묶음마다 그 묶음이 처음 목록을 받은 뒤 넣는다: 성적 입력(소라)에서 [문항 입력]을 누르면 기출 분석이 아직 목록을 받기 전이라
  // 한 번에 넣으면 기출 분석이 기본 센터(다래)로 열렸다(12-11 사진 점검). 주소가 바뀌었거나 묶음을 옮겼거나 작업공간이 바뀌면 그 묶음에 넣을 일이 생긴다.
  if (qChanged("naesin", app.route.q) || pend.ws !== app.ws) { pend.n = pend.a = true; pend.ws = app.ws; moved = null; }
  if (pend.paper !== paper) {
    // 묶음(성적 ↔ 기출)을 옮길 때 상대 쪽 기록 점·목록 캐시를 비워 방금 저장한 내용이 바로 반영되게 한다
    if (paper) { pend.a = true; A.marksKey = ""; A.listKey = ""; }
    else { pend.n = true; N.marksKey = ""; }
    pend.paper = paper;
  }
  if (pend.n && N.boot && N.ws === app.ws) { applyQ(app.route.q, false, want); applyHonorQ(app.route.q, app.ws, N.center); if (want === "student") applyStudentQ(app.route.q); applyBlankQ(want === "input" ? app.route.q : {}); pend.n = false; }
  if (pend.a && A.boot && A.ws === app.ws) { applyQ(app.route.q, true, want); pend.a = false; }
  if (!paper) enterResults(want);
  if (paper ? !!A.boot && A.ws === app.ws : !!N.boot && N.ws === app.ws) seeExam(app, paper, paper ? paperKey ?? "input" : want);
  const why = moved?.why ? html`<p class="note" role="status" data-testid="exam-why" style="margin:0 0 12px">${moved.why}</p>` : undefined;
  const v = paper ? analysisView(app, paperKey ?? "input", (tab) => cond(app, true, tab), why) : naesinView(app, want, () => cond(app, false, want), why);
  const ready = paper ? !!A.boot && A.ws === app.ws : !!N.boot && N.ws === app.ws;
  if (ready) { markQ("naesin", qOf(paper, want)); keepQ(paper); }
  const on = paper ? (paperKey ? want : "qinput") : (want === "log" ? "input" : NAESIN_SCREENS.some((s) => s.key === want) ? want : "input");
  return { side: nav(app, scoreOn, paperOn, on, ready ? { ...qOf(paper), ...(moved ? { e: moved.base } : {}) } : app.route.q), main: v.main };
}

function nav(app: App, scoreOn: boolean, paperOn: boolean, on: string, q: Q): TemplateResult {
  const adm = can(app, "analysis", "admin");
  const item = (key: string, label: string) => ({ href: withQ(href(app.ws, "naesin", key), q), label, icon: ICON[key] ?? "doc", on: key === on });
  // 묶음 제목은 두 묶음이 다 보일 때만 그려진다(screenNav). 내신 설정(기출 분석 관리)은 바닥에 붙은 아래 칸
  const paper = paperOn ? PAPER_SCREENS.filter((s) => !s.admin || adm) : [];
  return screenNav([
    { title: "내신 성적", items: scoreOn ? NAESIN_SCREENS.map((s) => item(s.key, s.label)) : [] },
    { title: "기출 분석", items: paper.filter((s) => s.key !== "settings").map((s) => item(toPaper[s.key], s.label)) },
  ], { bottom: paper.filter((s) => s.key === "settings").map((s) => item(toPaper[s.key], s.label)), label: "내신 화면" });
}

/** 고르면 될 기출 분석 주소: 한 번 바꿔 보고 되돌린다(옮기면 사라질 글이 있는지 묻는 데 쓴다) */
function peek(app: App, fn: () => void): string {
  const n = { ...N }, a = { ...A };
  fn();
  const now = withQ(href(app.ws, "naesin"), qOf(true));
  Object.assign(N, n); Object.assign(A, a);
  return now;
}
/** 고르기: 저장되지 않은 글(기출 문항 입력 · 내신 설정)이 이 고르기로 사라지면 먼저 묻는다(analysis/leave.ts · 틀119 · 120). [머무르기]면 고르기를 되돌린다 */
function pick(app: App, paper: boolean, fn: () => void, exam = false): void {
  void askLeaveFor(location.hash, peek(app, fn), "화면을 옮길까요?").then((ok) => { if (ok) picked(app, paper, fn, exam); else app.redraw(); });
}
/** 고른 뒤: 두 묶음 상태를 같이 바꾸고 주소에 적은 다음 다시 그린다 */
function picked(app: App, paper: boolean, fn: () => void, exam: boolean): void {
  // 첫 화면 시험 고르기(덧붙임 9-8): 사람이 시험을 고르면 그 뒤로는 저절로 고르지 않는다. 센터·과목·학년도 등을 바꾸면 아직 시험을 고른 적이 없을 때만 그 범위에서 다시 고른다
  if (exam) { N.auto = false; N.userExam = true; handAt = app.route.parts[0] || "input"; moved = null; } else if (!N.userExam) { N.auto = true; N.triedYears = []; }
  const done = () => { markQ("naesin", qOf(paper, app.route.parts[0] ?? "")); keepQ(paper); };
  if (paper) { void paperPick(app, () => { fn(); done(); }); return; }
  fn(); saveN(); done(); app.redraw();
}
/** 시험 단추. rep = 리포트가 있는 시험인지(기출 분석만): 있으면 진한 글자 + 점(뜻은 줄 끝 '리포트 있음'), 없으면 흐리게(누를 수는 있음), undefined 면 표시 없음 */
const segBtns = (lab: string, opts: [string, string, string?, boolean?][], cur: string, on: (v: string) => void) =>
  html`<div class="seg" role="group" aria-label=${lab}>${opts.map(([v, l, mark, rep]) =>
    html`<button class=${[cur === v ? "on" : "", rep === undefined ? "" : rep ? "rep" : "norep"].join(" ").trim()} aria-pressed=${cur === v ? "true" : "false"} title=${mark ?? (rep === false ? "리포트 없음" : "")} @click=${() => on(v)}>${l}${rep ? html`<i class="dot" aria-hidden="true"></i>` : nothing}</button>`)}</div>`; // 뜻을 적지 않은 점은 두지 않는다(항목 117 C) — 기출 분석의 점은 풀이 글과 함께. 기록 수는 마우스를 올리면 뜸
const sel = (lab: string, on: (v: string) => void, body: TemplateResult, cls = "sel") =>
  html`<select class=${cls} aria-label=${lab} @change=${(e: Event) => on((e.target as HTMLSelectElement).value)}>${body}</select>`;

/** 조건 줄 하나(두 묶음 공통). paper = 기출 분석 묶음, tab = 그 묶음의 탭 키 */
function cond(app: App, paper: boolean, tab: string): TemplateResult {
  const S = paper ? A : N;
  const boot = S.boot!;
  const both = (fn: (s: typeof N | typeof A) => void) => () => { fn(N); fn(A); };
  const showCenter = boot.centers.length > 1 && app.ws !== "yonsei", lost = !boot.centers.some((c) => c.id === S.center); // lost = 보던 센터가 목록에서 빠짐(centerGone)
  // 센터는 거름 줄이 아니라 화면 제목 옆(centerPick — 하나면 이름만, 여럿이면 눌러 바꿈). 작업공간 B 는 센터를 나누지 않아 두지 않음
  const center = app.ws === "yonsei" ? undefined : centerPick({ name: boot.centers.find((c) => c.id === S.center)?.name ?? "",
    value: lost ? "" : String(S.center), options: showCenter || lost ? [...(lost ? [["", "센터를 고르세요"] as [string, string]] : []), ...boot.centers.map((c): [string, string] => [String(c.id), c.name])] : undefined,
    onPick: (v) => pick(app, paper, both((s) => { s.center = Number(v); s.school = 0; if (s === A) { A.sem = 0; A.period = ""; } })) });
  // 기출 분석 › 내신 설정: 시험 고르기는 설정과 상관없어 센터만(설정이 센터마다 다른 것만 고르게)
  if (lost || paper && tab === "settings") {
    return condBar(app, { summary: "", center });
  }
  const years = paper ? yearOptions() : [...new Set([...boot.years, thisSchoolYear() + 1, thisSchoolYear(), thisSchoolYear() - 1])].sort((x, y) => y - x);
  const subs = paper ? activeSubjects() : nSubjects(N.center);
  const allSchools = paper ? shownSchools() : nSchools(N.center);
  const lvls = ["중", "고"].filter((l) => allSchools.some((s) => s.level === l));
  const hid = hiddenOf(paper, tab);
  const noYear = hid.has("year"), noExam = hid.has("exam"), noLevel = hid.has("level");
  // 우수자 명단은 센터 전체(학교·학년과 상관없음). 학교는 학교별 표의 줄을 눌러 거른다
  const centerWide = hid.has("school") && hid.has("grade");
  // 숨긴 학교급은 학교 목록·요약 글·기록 점에 쓰지 않는다(H-1: 입력에서 고른 '고등'이 학생별 점수 변화의 학교 목록을 거르던 것)
  const curLvl = !noLevel && S.level && lvls.includes(S.level) ? S.level : "";
  const schools = curLvl ? allSchools.filter((s) => s.level === curLvl) : allSchools;
  if (paper && A.subject && A.marksKey !== `${A.center}|${A.year}|${A.subject}`) void loadAMarks(app);
  if (!paper && N.subject && N.marksKey !== `${N.center}|${N.year}|${N.subject}`) void loadNMarks(app);
  const rows = noExam ? [] : N.sheet?.rows ?? []; // 건수는 고른 시험의 기록 — 시험 칸을 숨긴 화면에서는 세지 않는다
  const cnt = (id: number) => paper ? (A.marks?.papers ?? A.list ?? []).filter((p) => p.school_id === id).length : rows.filter((r) => r.school_id === id).length;
  // 고른 학년(0 = 전체 학년 · 학년 칸을 숨긴 화면). 학교 이름 옆 건수 · 기출의 '리포트 있음' 묶음은 이 학년 것만(원장님 12-29: 2학년을 골랐는데 세 학년을 합친 34건이 보였다)
  const gradeOn = hid.has("grade") ? 0 : S.grade, inGrade = (at: string) => !gradeOn || Number(at.slice(1)) === gradeOn;
  // 성적 화면의 학교 이름 옆: 그 학년도 · 과목 · 학년에 넣은 점수 수(상태가 정상인 줄만 — 옛 화면과 같음 — 어느 학교에 성적이 있는지 고르기 전에 보임). 여러 학년도를 보는 추이 화면 · 받는 중 · 성적 권한 없음이면 적지 않는다
  const recs = !paper && !noYear && !noExam && N.subject && N.marksAt === `${N.center}|${N.year}|${N.subject}` ? N.marks?.scores ?? null : null;
  const live1 = N.sheet && N.sheetKey === nKeyOf() ? N.sheet.rows : null; // 지금 연 시험은 화면의 줄로 센다(칸을 고치면 바로 맞게)
  const recOf = (id: number) => (recs ? ` · ${recs.reduce((a, m) => a + (m.school_id === id && inGrade(m.grade_at) && !(live1 && m.semester === N.sem && m.period === N.period) ? m.scored : 0), 0) + (live1 ?? []).filter((r) => r.school_id === id && inGrade(r.grade_at) && isValid(r)).length}건` : "");
  // 시험 칸을 숨긴 추이 화면(학교별·학생별)은 고른 시험이 없으니, '사용 안 함' 학교도 모든 학년도 기록에 있으면 목록에 둔다(#154 확인 검수 L-3). 그 화면 본문과 같은 자료(qRows 전 학년도)
  const everRows = !paper && noExam ? qRows(app, true) ?? [] : [];
  const ever = (id: number) => everRows.some((r) => r.school_id === id);
  const allowAll = !paper || tab === "stats";
  // 효과 없는 칸(숨김)은 위 hiddenOf 한 곳에서 정한다
  const lvlSel = lvls.length > 1 ? cf(sel("학교급", (v) => pick(app, paper, both((s) => {
    s.level = v;
    if (v && s.school && allSchools.find((x) => x.id === s.school)?.level !== v) s.school = 0;
  })), html`${paper && tab === "stats" ? nothing : html`<option value="" .selected=${live(!curLvl)}>전체 학교급</option>`}${lvls.map((l) => html`<option value=${l} .selected=${live((paper && tab === "stats" ? statsLevel() : curLvl) === l)}>${LEVEL[l]}</option>`)}`), "학교급", true) : nothing;
  // 리포트가 있는(문항이 들어간) 시험: naesinPick 의 기록(papers.n). 이 센터 · 학년도 · 과목 것을 받은 뒤에만 표시한다(받는 중 · 권한 없음이면 표시 없음)
  const reps = paper && A.marks?.papers && A.marksAt === `${A.center}|${A.year}|${A.subject}` ? A.marks.papers.filter((p) => p.n > 0) : null;
  const repGroups = <T>(xs: T[], has: (x: T) => boolean, name: string, opt: (x: T, cls: string) => TemplateResult): TemplateResult => {
    const g = (label: string, list: T[], cls: string) => list.length ? html`<optgroup label=${label}>${list.map((x) => opt(x, cls))}</optgroup>` : nothing;
    if (!reps) return name ? html`${g(name, xs, "")}` : html`${xs.map((x) => opt(x, ""))}`;
    const pre = name ? `${name} · ` : "";
    return html`${g(`${pre}리포트 있음`, xs.filter(has), "")}${g(`${pre}리포트 없음`, xs.filter((x) => !has(x)), "norep")}`;
  };
  const schoolVal = S.school ? String(S.school) : "0";
  // '학교 전체' 줄: 학교급이 골라져 있으면 그 학교급 전체(아래 요약 글과 같은 꼴). 기출 통계는 학교급 칸이 늘 하나를 보이므로(없으면 첫 학교급) 그 학교급 전체.
  //   건수는 적지 않는다(숫자 카드 '응시'와 같은 수 — 같은 수 한 곳, 항목 117 총괄 12-19)
  const allName = curLvl ? `${LEVEL[curLvl]} 전체` : "전체 학교";
  const statsAll = lvls.length ? `${LEVEL[statsLevel()]} 전체` : "전체 학교";
  const schoolSel = sel("학교", (v) => pick(app, paper, () => {
    const id = Number(v), sc = allSchools.find((s) => s.id === id);
    N.school = id; A.school = id;
    if (sc) { A.level = sc.level; N.level = sc.level; }
  }), html`
    <option value="0" .selected=${live(schoolVal === "0")}>${!paper ? allName : tab === "stats" ? statsAll : "학교를 고르세요"}</option>
    ${(curLvl ? [curLvl] : lvls).map((l) => repGroups(schools.filter((s) => s.level === l && (paper || s.active || cnt(s.id) || ever(s.id))), (s) => reps!.some((p) => p.school_id === s.id && (!gradeOn || p.grade === gradeOn)), LEVEL[l], (s, cls) =>
      html`<option class=${cls} value=${String(s.id)} .selected=${live(schoolVal === String(s.id))}>${s.name}${s.active ? "" : " (사용 안 함)"}${recOf(s.id)}</option>`))}`);
  const grades: [string, string][] = allowAll ? [["0", "전체 학년"], ["1", "1학년"], ["2", "2학년"], ["3", "3학년"]] : [["1", "1학년"], ["2", "2학년"], ["3", "3학년"]];
  const mark = (sem: number, period: string): string | undefined => {
    if (paper) {
      const p = paperMark(A.marks, { sem, period, school: A.school || undefined, grade: A.grade || undefined, exact: tab !== "stats" });
      return p ? `${p.n}문항${p.has_comment ? " · 총평" : ""}` : undefined;
    }
    // 결과 화면(성적 통계 · 우수자 명단)은 열면 나오는 응시 수, 입력 화면은 넣은 줄 수
    const n = SEE.has(tab) ? takersOf(app, { sem, period, school: centerWide ? 0 : N.school, grade: centerWide ? 0 : N.grade, level: centerWide ? "" : curLvl }) : scoreMark(N.marks, centerWide ? { sem, period, school: 0, grade: 0, level: "" } : { sem, period, school: N.school, grade: N.grade, level: curLvl });
    return n && n > 0 ? `${n}명` : undefined;
  };
  // 학교를 안 골랐으면 보이는 학교급의 학교 가운데 하나라도 있는지
  const repLvl = tab === "stats" ? statsLevel() : curLvl, inLvl = new Set(allSchools.filter((s) => !repLvl || s.level === repLvl).map((s) => s.id));
  const inSchool = (id: number) => (A.school ? id === A.school : inLvl.has(id));
  const repExam = (sem: number, period: string): boolean | undefined => reps ? reps.some((p) => p.semester === sem && p.period === period && inSchool(p.school_id) && (!A.grade || p.grade === A.grade)) : undefined;
  const curE = S.sem ? `${S.sem}-${S.period}` : "";
  const examOpts: [string, string, string?, boolean?][] = [
    ...(paper && tab === "stats" ? [["", "전체"] as [string, string]] : []),
    // 성적 통계만 시험 단추에 응시 수를 적는다 — 응시 1명인 최근 시험이 먼저 열려 자료가 거의 없는 줄 알던 것(찾기 시험 여섯째 A08)
    ...SLOTS.map(([s, p]) => { const m = mark(s, p); return [`${s}-${p}`, `${s}학기 ${p}${!paper && tab === "stats" && m ? ` · ${m}` : ""}`, m, repExam(s, p)] as [string, string, string?, boolean?]; }),
  ];
  const scopeSel = paper && tab === "list" ? cf(sel("범위", (v) => { A.listScope = v as typeof A.listScope; app.redraw(); }, html`
    ${([["school", "고른 학교·학년"], ["school_all", "고른 학교 전체 학년"], ["all", "센터 전체 학교"]] as const).map(([v, l]) => html`<option value=${v} ?disabled=${!A.school && v !== "all"} .selected=${live((A.school ? A.listScope : "all") === v)}>${l}</option>`)}`, "sel fit")) : nothing; // fit = 글자 폭대로(고정 152px 에서 '고른 학교 전체 학년'이 7px 잘리던 것). 학교를 고르기 전에는 목록이 센터 전체(stats.ts listView) — 보이는 범위와 같게
  const scName = S.school ? allSchools.find((s) => s.id === S.school)?.name : paper && tab === "stats" ? statsAll : curLvl ? `${LEVEL[curLvl]} 전체` : allowAll ? "전체 학교" : "";
  const summary = [noYear ? "모든 학년도" : `${S.year}학년도`, S.subject, centerWide ? "" : scName, centerWide ? "" : S.grade ? `${S.grade}학년` : allowAll ? "전체 학년" : "", noExam && !paper ? "모든 회차" : ""].filter(Boolean).join(" · ");
  // 접힌 요약에는 시험 탭(lead — 좁은 화면에서도 늘 보임)에 없는 조건만. 시험은 탭이 없을 때(noExam)만 적는다(총괄 12-19 P5 — 390 에서 같은 시험이 두 번 · 두 줄. 모의고사 scores/cond.ts 와 같음)
  // 시험: 넓은 화면은 맨 뒤(leadLast — 원장님 결정 12-24), 좁은 화면은 접지 않고 위에 그대로(덧붙임 9-10)
  const lead = noExam ? undefined : html`${cf(segBtns("시험", examOpts, curE, (v) => {
    if (!v) { pick(app, paper, () => { A.sem = 0; A.period = ""; }, true); return; }
    const [s, p] = v.split("-"); pick(app, paper, both((x) => { x.sem = Number(s); x.period = p; }), true);
  }))}${reps?.length ? html`<span class="note rep-key" data-testid="rep-key" title="점이 있는 시험은 리포트가 있습니다"><i class="dot" aria-hidden="true"></i>= 리포트</span>` : nothing}`;
  // 범위 칸(센터 → 학년도)은 늘 맨 앞(공용 틀 condBar first)
  const first = html`${noYear ? nothing : cf(sel("학년도", (v) => pick(app, paper, both((s) => { s.year = Number(v); N.autoYear = false; })), html`${years.map((y) => html`<option value=${String(y)} .selected=${live(y === S.year)}>${y}학년도</option>`)}`), "학년도", true)}`;
  // 학년을 아직 안 골랐으면(성적 입력 · 출제 통계의 '전체 학년'에서 넘어옴) 빈 줄을 보인다 — 없으면 브라우저가 첫 학년을 고른 것처럼 보여,
  //   고른 줄 알고 "고르세요"에 막히거나 목록이 "기록이 없습니다"로 비었다(내신 걷기 12-25)
  const gradeHead: [string, string][] = allowAll ? grades : S.grade ? [] : [["0", tab === "list" ? "전체 학년" : "학년을 고르세요"]];
  const gradeOpt = ([v, l]: [string, string], cls: string) => html`<option class=${cls} value=${v} .selected=${live(v === String(S.grade))}>${l}</option>`;
  // 과목 · 학교가 없으면 칸만 빼고 안내는 본문 상자 한 곳(denied.ts naesinNeed) — 조건 줄에는 고르는 것만
  return condBar(app, { summary, lead, leadLast: true, first: noYear ? undefined : first, center, body: html`
    ${subs.length ? cf(sel("과목", (v) => pick(app, paper, both((s) => { s.subject = v; })), html`${subs.some((x) => x.name === S.subject) ? nothing : html`<option value="" .selected=${live(true)}>과목을 고르세요</option>`}${subs.map((x) => html`<option value=${x.name} .selected=${live(x.name === S.subject)}>${x.name}</option>`)}`), "과목", true) : nothing}
    ${centerWide ? nothing : html`${noLevel ? nothing : lvlSel}
    ${allSchools.length ? cf(schoolSel, "학교", true) : nothing}
    ${cf(sel("학년", (v) => pick(app, paper, both((s) => { s.grade = Number(v); })), html`${gradeHead.filter(([v]) => v === "0").map((g) => gradeOpt(g, ""))}${repGroups(grades.filter(([v]) => v !== "0"), ([v]) => reps!.some((p) => inSchool(p.school_id) && p.grade === Number(v)), "", gradeOpt)}`), "학년", true)}`}
    ${scopeSel}` });
}
