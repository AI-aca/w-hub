// 내신 › 성적 결과 탭(5-C): 성적 통계(원본 V-10) · 학교별 점수 변화(V-11) · 학생별 점수 변화(V-12). 우수자 명단(V-13)은 honor.ts.
// 원자료는 서버 naesinQuery(원본 resultQuery S-35): 통계·우수자는 고른 학년도, 추이는 전 학년도. 계산·글자는 계산 파일(naesin_calc)이 내고
// 여기서는 그리기만 한다(result_view.ts). 사이드바의 학교·학년·학교급·시험을 그대로 쓴다(원본과 같음).
// 이 화면들에 들어올 때마다 새로 받는다(원본은 탭을 옮길 때 다시 계산). 담당자별 통계는 관리 권한만(원본 '관리자만', Q-03).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { href, withQ } from "../../../shared/core/route";
import { stuHref as oneHref } from "../../../shared/core/sturoute";
import { stuName } from "../../../shared/ui/stuname";
import { gradeTxt, inSchoolOf, peopleOf, personKey, personView, type QRow, qFilter, schoolTable, schoolTrend, stat, statsView } from "../../../shared/core/naesin_calc";
import { isNamed } from "../../../shared/core/name_find";
import { api } from "../../../shared/core/api";
import { errMsg, toast } from "../../../shared/ui/ui";
import { mySaves } from "../../../shared/ui/cell_queue";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { cameBack, newSeen } from "../../../shell/fresh";
import { N, nameBy, schoolsOf, SLOTS } from "./state";
import { UI } from "./save";
import { lines, personTable, statsBody, studentBack, studentTable, table } from "./result_view";
import { duo } from "../../../shared/ui/duo";
import { MIN_TREND, trendFew } from "../../../shared/ui/chart";
import "./result.css";
import { stuSees } from "../../../shell/studentreg";

let asked = 0; // 마지막으로 물은 번호: 범위가 같아도 앞서 물은 답이 늦게 오면 버린다(통계를 열고 답이 오기 전에 점수를 고치고 돌아오면 고치기 전 점수가 새 통계를 덮었다)
const Q = { key: "", rows: null as QRow[] | null, err: "", stale: true, person: "" };
/** 원자료를 다시 받기([다시 불러오기] 단추). 마지막으로 받은 화면(app)으로 다시 그린다 */
let again = (): void => {};
/** 창 폭이 바뀌면 그래프를 새 폭으로 다시 그린다(그림이 줄어 글자가 작아지지 않게 — result_view.ts lineW) */
let resized = (): void => {}, waiting = false;
if (typeof window !== "undefined") addEventListener("resize", () => {
  if (waiting || !document.querySelector(".nr-line")) return;
  waiting = true; requestAnimationFrame(() => { waiting = false; resized(); });
});
/** 성적 입력·변경 기록 탭에 있으면 다음에 결과 탭을 열 때 새로 받는다 */
export function markStale(): void { Q.stale = true; }
/** 보는 화면(통계 · 학교별 · 학생별 · 우수자)에 들어올 때마다 새로 받는다: 전에는 [성적 입력]을 거쳐야만 새로 받아, 다른 메뉴나 옆 화면에 다녀와도 그사이 다른 분이 넣은 점수가 아무 표시 없이 빠져 있었다.
 *  같은 화면에서 학교 · 시험을 고르는 동안은 받아 둔 것을 쓴다. 자료를 묻는 곳(조건 줄 · 첫 시험 고르기)보다 먼저 부른다(shell/naesin.ts). 고른 것(학교 · 시험 · 학생 · 기준 점수)은 건드리지 않는다 */
const SEEN = newSeen();
export function enterResults(screen: string): void { if (cameBack(SEEN, screen)) markStale(); }
export function resetResults(): void { Object.assign(Q, { key: "", rows: null, err: "", stale: true, person: "" }); }

/** 학생별 점수 변화의 고른 학생 ↔ 주소(st = 명부 학생 번호 — 학생 화면 [학생별 점수 변화]에서 옴 · 새로 고쳐도 남음). 명부와 이어지지 않은 기록은 번호가 없어 적지 않는다 */
export const applyStudentQ = (q: Record<string, string>): void => { if (q.st) Q.person = q.st; };
export const studentQ = (): Record<string, string> => (/^[0-9a-f-]{36}$/i.test(Q.person) ? { st: Q.person } : {});

/** 원자료(한 센터·과목, all 이면 전 학년도). 받는 중이면 null. 센터·과목을 못 골랐으면(과목 없는 센터 등) 서버에 묻지 않고 빈 자료 —
 *  조건 줄(shell/naesin.ts 학교 목록)이 본문보다 먼저 부르므로 여기서 막는다(누름 점검 항목 117: 빈 자료에서 naesinQuery 400 '과목을 고르세요') */
export function qRows(app: App, all: boolean): QRow[] | null {
  if (!N.center || !N.subject) return [];
  const ask = { center_id: N.center, subject: N.subject, ...(all ? {} : { school_year: N.year }) }, key = `${N.center}|${N.subject}|${all ? "*" : N.year}`;
  again = () => { Q.stale = true; app.redraw(); };
  if (Q.key !== key || Q.stale) {
    Q.key = key; Q.stale = false; Q.rows = null; Q.err = ""; const my = ++asked, mine = () => my === asked && Q.key === key;
    void (async () => {
      try {
        await mySaves(() => UI.pend); // 성적 입력에서 방금 고친 칸의 저장이 끝난 뒤에 받는다(먼저 받으면 고치기 전 점수로 셈한 결과가 그대로 남는다)
        if (!mine()) return;
        const r = await api<{ rows: QRow[] }>("naesinQuery", ask);
        if (mine()) Q.rows = r.rows;
      } catch (e) { if (mine()) { Q.err = errMsg(e); Q.rows = []; } }
      app.redraw();
    })();
  }
  return Q.rows;
}
/** 내보내기 바로 앞에 고른 학년도의 원자료를 새로 받는다(틀322). null = 그사이 센터 · 과목 · 학년도를 바꿈. 못 받으면 던진다 */
export async function freshRows(): Promise<QRow[] | null> {
  const key = `${N.center}|${N.subject}|${N.year}`, r = await api<{ rows: QRow[] }>("naesinQuery", { center_id: N.center, subject: N.subject, school_year: N.year });
  if (Q.key !== key) return null;
  Q.rows = r.rows; Q.err = ""; return r.rows;
}
export const centerName = (): string => { const c = N.boot?.centers.find((x) => x.id === N.center); return (c?.display_name || c?.name || "").trim(); };
const schoolName = (): string => schoolsOf(N.center).find((s) => s.id === N.school)?.name ?? "";
const pick = () => ({ sem: N.sem, period: N.period, school: N.school, grade: N.grade, level: N.level });
/** 원자료를 받지 못했으면(서버 오류·연결 끊김) 알림과 [다시 불러오기]만 보인다 — 빈 자료로 '0명·기록 없음'을 그려 자료가 없는 것처럼 보이지 않게(품질 5-C D2) */
export const wrap = (body: TemplateResult): TemplateResult => html`<div class="content">${Q.err
  ? html`<div class="card" role="alert"><div class="empty"><b>결과를 불러오지 못했습니다.</b><br>${Q.err}
      <div style="margin-top:12px"><button class="btn sm" @click=${() => again()}>다시 불러오기</button></div></div></div>`
  : body}</div>`;
const loading = html`<div class="loading">불러오는 중…</div>`;

/** 자료가 없을 때 갈 곳: 입력 권한이면 [성적 입력으로 가기](고른 조건 그대로), 아니면 누가 넣는지(원장님 12-24 — 빈 상자에 무엇을 할지가 없던 것) */
export const inputGo = (app: App): TemplateResult => can(app, "scores_naesin", "editor")
  ? html`<a class="btn" href=${withQ(href(app.ws, "naesin", "input"), { c: N.center, y: N.year, s: N.subject, l: N.level, sc: N.school, g: N.grade, e: `${N.sem}-${N.period}` })}>성적 입력으로 가기</a>`
  : html`<p>점수는 입력 권한이 있는 선생님이 넣습니다.</p>`;

/** 시험 하나의 응시 수(점수가 있고 상태가 정상인 줄) — 그 시험을 열면 나오는 '응시'와 같은 자료 · 같은 셈. 원자료를 받는 중이면 null.
 *  서버 기록 점(marks.scores)은 점수 없는 줄 · 미응시 줄까지 세어, 1명이라고 적힌 시험을 열면 응시 0명이던 것(찾기 시험 일곱째 A08) */
export function takersOf(app: App, f: { sem: number; period: string; school: number; grade: number; level: string }): number | null {
  const rows = qRows(app, false);
  return rows && stat(qFilter(rows, f)).n;
}

/** 시험마다 응시 수(학교 · 학년을 거르지 않은 센터 전체)와 '응시가 많은 시험'(이 학년도에서 응시가 가장 많은 시험의 절반 이상). 원자료를 받는 중이면 null.
 *  보는 화면(성적 통계 · 우수자 명단)이 처음 여는 시험은 이 가운데 가장 최근 것 — 성적을 막 넣기 시작한 응시 1명짜리 최근 시험이 먼저 열려
 *  학교 · 학년별 평균을 보려던 분이 앞 시험을 다시 골랐다(찾기 시험 여덟째 A08). '가장 최근 학기에서 응시가 가장 많은 시험'은 그 학기에 1명짜리 하나뿐이면 그대로라 쓰지 않는다 */
export function manyTakers(app: App): { n: Map<string, number>; ok: Set<string> } | null {
  if (!qRows(app, false)) return null;
  const n = new Map(SLOTS.map((s) => [`${s.sem}-${s.period}`, takersOf(app, { ...s, school: 0, grade: 0, level: "" }) ?? 0]));
  const top = Math.max(...n.values());
  return { n, ok: new Set([...n].filter(([, v]) => v > 0 && v * 2 >= top).map(([k]) => k)) };
}
/** 응시가 적은 시험(base) 대신 to 를 열었을 때의 까닭 한 줄. base 에 응시가 없거나 적지 않으면 "" */
export function fewWhy(m: { n: Map<string, number>; ok: Set<string> }, base: string, to: string): string {
  const b = m.n.get(base) ?? 0, ko = (e: string) => e.replace("-", "학기 ");
  return b > 0 && !m.ok.has(base) && base !== to ? `${ko(base)}에는 아직 응시가 ${b}명뿐이라, 응시가 많은 시험 가운데 가장 최근인 ${ko(to)}을 열었습니다.` : "";
}

/** 성적 통계(원본 rRenderStats): 고른 시험·학교·학년·학교급 */
export function statsMain(app: App, why?: TemplateResult): TemplateResult {
  const rows = qRows(app, false);
  if (!rows) return loading;
  return wrap(html`${why ?? nothing}${statsBody(statsView(rows, pick()), stat(qFilter(rows, pick())), can(app, "scores_naesin", "admin"), () => app.redraw(), inputGo(app))}`);
}

/** 학교별 재원생 평균 추이(원본 rRenderTSchool): 전 학년도, 학년·학교급만 거름 */
export function schoolMain(app: App): TemplateResult {
  resized = app.redraw;
  const all = qRows(app, true);
  if (!all) return loading;
  const t = schoolTrend(all, { school: N.school, schoolName: schoolName(), grade: N.grade, level: N.level });
  if (!t.labels.length) return wrap(html`<div class="card"><div class="empty blank"><p>기록이 없습니다.</p>${inputGo(app)}</div></div>`);
  // 회차가 셋보다 적으면 그래프 대신 표만(점 몇 개뿐인 넓은 판 — 원장님 결정 12-22 8번)
  const few = t.labels.length < MIN_TREND;
  // 두 그래프는 나란히(공용 두 구역 6+6 — 그래프는 읽기 폭 760 에서 멈추므로 넓은 화면의 남는 폭을 둘째 그래프에, 1100 아래 한 줄) · 표는 상자 폭 그대로(항목 117)
  return wrap(html`${few ? html`<p class="note" data-testid="nr-few">${trendFew(t.labels.length)}</p>` : duo(
    html`<div class="card"><div class="ch"><h3>평균 점수</h3><span class="note">${N.school ? schoolName() : `점수가 많은 학교 ${t.avg.filter((s) => !s.center).length}곳 · 센터 전체`}</span></div><div class="cb">${lines(t.labels, t.avg)}</div></div>`,
    html`<div class="card"><div class="ch"><h3>90점 이상 비율 (%)</h3></div><div class="cb">${lines(t.labels, t.p90, "%")}</div></div>`, "6+6")}
    <div class=${few ? "card" : "card nr-mt"}><div class="ch"><h3>시험별 표</h3><span class="note">${N.school ? schoolName() : "센터 전체"}</span></div>
      <div class="cb flush">${table(["시험", "응시(명)", "평균", "만점(명)", "90점 이상(명)", "90점 이상 비율", "최고", "최저"], t.table, "", { keys: ["시험", "응시(명)", "평균"], redraw: () => app.redraw() })}</div></div>`);
}

/** 학생별 점수 추이(원본 rRenderTStudent): 위 = 이름 검색(센터 전체)·학생 고르기·앞 학생 · 다음 학생, 아래 = 학교 표 또는 한 학생 */
export function studentMain(app: App): TemplateResult {
  resized = app.redraw;
  const all = qRows(app, true);
  if (!all) return loading;
  const people = peopleOf(all, N.year), inSchool = inSchoolOf(people, N.school, N.grade);
  const stuIdOf = new Map<string, string>();
  for (const r of all) if (r.student_id) stuIdOf.set(personKey(r), r.student_id);
  const stuHref = (key: string) => { const id = stuIdOf.get(key); return id && stuSees(app, N.center) ? oneHref(app.ws, "naesin", id) : ""; };
  if (Q.person && !people.some((p) => p.key === Q.person)) Q.person = "";
  const me = people.find((p) => p.key === Q.person);
  const list = inSchool.length ? inSchool : people;
  const idx = me ? list.findIndex((p) => p.key === me.key) : -1;
  const go = (key: string) => { Q.person = key; app.redraw(); };
  const step = (d: number) => {
    if (!list.length) return;
    const i = idx < 0 ? (d > 0 ? 0 : list.length - 1) : idx + d;
    if (i < 0 || i >= list.length) { toast(d < 0 ? "첫 번째 학생입니다." : "마지막 학생입니다."); return; }
    go(list[i].key);
  };
  const search = (e: Event) => { const v = (e.target as HTMLInputElement).value; const q = v.trim();
    if (!q) return;
    // 목록에서 고른 줄이면 그 학생, 이름만 적었으면 같은 이름이 한 명일 때 바로 연다(모의고사 이름 검색과 같게 — 전에는 아무 일도 없었음, 찾기 시험 A09)
    const hit = people.find((x) => q.startsWith(x.name + " · " + x.school)), full = hit ? [hit] : people.filter((x) => x.name === q), same = full.length ? full : people.filter((x) => isNamed(q, x.who)); // 새 꼴 '이름 (2)' · 옛 꼴 '이름2' · 이름만
    if (same.length === 1) go(same[0].key);
    else toast(same.length ? `${q} 학생이 ${same.length}명입니다. 이름을 적으면 나오는 목록에서 학교까지 보고 골라 주세요.` : `${q} 학생이 이 센터의 ${N.subject} 기록에 없습니다.`);
  };
  const bar = html`<div class="card" style="margin-bottom:14px"><div class="cb nr-bar">
      <input class="sel" style="width:220px" placeholder="학생 이름 검색 (센터 전체)" aria-label="학생 이름 검색" list="nr-names" @change=${search}>
      <datalist id="nr-names">${people.map((p) => html`<option value=${`${p.name} · ${p.school} ${gradeTxt(p)}`}></option>`)}</datalist>
      <select class="sel" style="width:auto;min-width:180px;max-width:100%" aria-label="학생" @change=${(e: Event) => go((e.target as HTMLSelectElement).value)}>
        <option value="" .selected=${live(!me)}>학생 고르기 (${list.length}명)</option>
        ${list.map((p) => html`<option value=${p.key} .selected=${live(!!me && p.key === me.key)}>${p.name} (${p.school} ${gradeTxt(p)})</option>`)}</select>
      <span class="nr-step"><button class="btn sm" @click=${() => step(-1)}>앞 학생</button><button class="btn sm" @click=${() => step(1)}>다음 학생</button></span>
      <span class="note">위 조건 줄에서 학교·학년을 고르면 목록이 좁혀집니다</span></div></div>`;
  if (!me) {
    if (!people.length) return wrap(html`${bar}<div class="card"><div class="empty blank"><p>이 센터에 입력된 ${N.subject} 성적이 없습니다.</p>${inputGo(app)}</div></div>`);
    if (!N.school) return wrap(html`${bar}<div class="card"><div class="empty">학교나 학생을 고르면 시험별 점수가 나옵니다</div></div>`);
    const t = schoolTable(all, inSchool, N.school);
    const seen = new Map(inSchool.filter((p) => p.who.tag).map((p) => [p.key, nameBy(p.who, p.school)])); // 한 학교의 표(학교는 제목에) — 이름에 학교를 다시 붙이지 않음
    return wrap(html`${bar}<div class="card"><div class="ch"><h3>${schoolName()} ${N.grade ? `${N.grade}학년(올해)` : "전체"} 학생별 점수</h3>
      <span class="note">${inSchool.length}명 · 이름을 누르면 그 학생의 점수 변화</span><span class="sp"></span>${studentBack(() => app.redraw())}</div><div class="cb">${studentTable(t.labels, t.lines.map((l) => ({ ...l, name: seen.get(l.key) ?? l.name })), go, () => app.redraw())}</div></div>`);
  }
  const v = personView(all, me.key);
  const meUrl = stuHref(me.key);
  return wrap(html`${bar}<div class="card"><div class="ch"><h3>${stuName(me.name, meUrl, { sheet: "" })}</h3>
    <span class="note">${me.school} · ${me.grade >= 1 && me.grade <= 3 ? `올해 ${me.grade}학년` : `${me.entry}년 입학`} · ${N.subject}</span>
    <span class="sp"></span>${meUrl ? html`<a class="lnk" href=${meUrl}>학생 화면 열기</a>` : nothing}</div>
    <div class="cb">${v.labels.length < MIN_TREND ? html`<p class="note" data-testid="nr-few" style="margin:0">${trendFew(v.labels.length)}</p>`
      : lines(v.labels, [...(v.subs.length ? v.subs : [{ label: me.name, data: v.score }]), { label: "같은 학교·학년 평균", data: v.avg, center: true }], "", true)}
      <div style="margin-top:12px">${personTable(v.cells, v.tones)}</div>
      <div style="margin-top:10px"><button class="btn sm" @click=${() => go("")}>← 학교 표로</button></div></div></div>`);
}
