// 모의고사 조건 줄(docs/화면_기준.md 3-0, 총괄 결정 2): 성적 화면 5곳(성적 입력·종합성적·순위별 정리·성적표·성적 추이)이 같은 줄
//   학년도 · 시험 · 센터 · 학년 · 과거 자료 보기 (+ 성적 추이는 끝에 학생 고르기 — 이름 찾기 · 학생 · ◀ ▶, 성적표는 이름 찾기만 — 찾으면 보기 창)
// 를 같이 쓰고, 고른 값은 주소(?c=&g=&p=&s=)에 남아 화면을 옮겨도 다시 고르지 않는다. 성적 추이는 학년도 전체를 보므로 시험 고르기를 숨긴다.
// 모의고사 설정은 시험 하나의 설정이라 시험 · 학년도만(시험 고르기가 첫 칸, 덧붙임 9-2), 시험 목록은 모든 학년도를 보므로 조건 줄이 없다.
// 이 줄은 '보이는 줄'만 거른다 — 석차·백분위·평균·성적표 기본 평균 계산은 늘 시험 전체(state.ts calcOf).
import { type Findable, isNamed } from "../../shared/core/name_find";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { href, markQ, withQ } from "../../shared/core/route";
import { toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { centerPick, cf, condBar } from "../../shell/layout";
import { type ExamRow, GRADES, M, qOf } from "./state";
import { mockSchoolYear } from "../../shared/core/year_pick";

/** 조건을 바꾼 뒤: 주소에 적고 다시 그린다(뒤로 가기 기록은 늘리지 않음) */
export function setQ(app: App, fn: () => void): void { fn(); markQ("mock", qOf()); app.redraw(); }
/** 시험·화면 주소(지금 조건을 붙여서) */
export const mockHref = (app: App, id: number | string, tab: string): string => withQ(href(app.ws, "mock", String(id), tab), qOf());

/** 보는 화면(성적이 있어야 볼 것이 있음). 성적 입력 · 시험 목록 · 모의고사 설정은 새로 만든 시험을 채우는 곳이라 늘 마지막 차수가 먼저 */
const SEE = new Set(["total", "rank", "report"]);
/** 이 학년도에서 화면이 먼저 여는 시험: 보는 화면 = 응시자가 있는 마지막 차수(한 곳도 없으면 마지막 차수), 그 밖 = 마지막 차수.
 *  새 차수를 만들어 두면 보는 화면이 빈 시험으로 열리던 것(찾기 시험 A19) */
export function firstExam(year: number, tab: string): ExamRow | undefined {
  const mine = (M.list ?? []).filter((e) => e.school_year === year).sort((a, b) => b.round - a.round);
  return (SEE.has(tab) ? mine.find((e) => e.takers > 0) : undefined) ?? mine[0];
}
/** 처음 학년도를 고를 때 셀 학년도: 보는 화면은 응시자가 있는 시험의 해만(한 해도 없으면 모든 시험) */
export function examYears(tab: string): number[] {
  const list = M.list ?? [], has = SEE.has(tab) ? list.filter((e) => e.takers > 0) : [];
  return (has.length ? has : list).map((e) => e.school_year);
}
/** 왼쪽 목록에서 화면을 옮길 때 들고 갈 시험. 사람이 고른 시험은 그대로. 저절로 열린 시험은 옮겨 갈 화면의 첫 시험 규칙대로:
 *  빈 시험을 들고 보는 화면으로 가면 응시자가 있는 마지막 차수로, 보는 화면이 저절로 연 시험을 들고 입력으로 가면 다시 마지막 차수로 */
export function carryExam(id: number, tab: string): number {
  const ex = M.list?.find((e) => e.id === id);
  if (!ex || M.hand === id) return id;
  if (SEE.has(tab) ? ex.takers === 0 : M.auto === id && tab !== "trend") return firstExam(ex.school_year, tab)?.id ?? id;
  return id;
}
/** 응시자가 없는 시험의 빈 자리: 같은 학년도에 응시자가 있는 마지막 시험으로 바로 가는 단추 */
export function otherExam(app: App, id: number, tab: string): TemplateResult | typeof nothing {
  const ex = firstExam(M.year, tab);
  return ex && ex.id !== id && ex.takers > 0 ? html`<div style="margin-top:10px"><a class="btn" data-act="other-exam" href=${mockHref(app, ex.id, tab)}>${ex.round}차 · ${ex.takers}명 보기</a></div>` : nothing;
}

/** 학생 고르기(성적 추이 조건 줄 끝): 이름 검색(전체 센터) · 학생 · [앞 학생][다음 학생](글자 단추 — 짜임 글 11). find 를 주면(성적표) 이름 찾기만 두고 찾은 학생을 넘긴다(보기 창) */
export interface Opt { key: string; label: string; center: string; who: Findable }
/** ready = 학생 목록을 받았는가 — 받기 전에는 '학생 없음' 대신 '…', 받지 못했으면(fail) '받지 못함'(#161) */
export function stuPick(app: App, o: { all: Opt[]; list: Opt[]; cur: string; id: string; ready?: boolean | "fail"; find?: (hit: Opt) => void }): TemplateResult {
  const goTo = (key: string) => setQ(app, () => { M.stu = key; });
  const step = (d: number) => {
    const j = o.list.findIndex((x) => x.key === o.cur) + d;
    if (o.list[j]) goTo(o.list[j].key); else toast(`${M.center ? `${M.center} 센터의 ` : ""}${d < 0 ? "첫 번째" : "마지막"} 학생입니다.`);
  };
  const search = (e: Event) => {
    const inp = e.target as HTMLInputElement, q = inp.value.trim();
    if (!q) return;
    const hit = o.all.filter((x) => x.label === q);
    if (!hit.length) hit.push(...o.all.filter((x) => isNamed(q, x.who))); // 새 꼴 '이름 (2)' · 옛 꼴 '이름2' · 이름만. 여럿이면 고르지 않는다
    if (hit.length === 1 && o.find) { inp.value = ""; o.find(hit[0]); }
    else if (hit.length === 1) { inp.value = ""; setQ(app, () => { if (M.center && M.center !== hit[0].center) M.center = hit[0].center; M.grade = ""; M.stu = hit[0].key; }); }
    else if (hit.length > 1) toast(`${q} 학생이 ${hit.length}명입니다. 목록에서 센터까지 골라 주세요.`);
    else toast("해당 이름의 학생이 없습니다.");
  };
  return html`${cf(html`<input class="sel mk-find" list=${o.id} placeholder="이름 검색(전체 센터)" aria-label="학생 이름 검색" @change=${search}>
      <datalist id=${o.id}>${o.all.map((x) => html`<option value=${x.label}></option>`)}</datalist>`)}
    ${o.find ? nothing : html`
    ${cf(html`<select class="sel mk-stu" aria-label="학생" @change=${(e: Event) => goTo((e.target as HTMLSelectElement).value)}>
      ${o.list.length ? nothing : html`<option value="">${o.ready === false ? "…" : o.ready === "fail" ? "받지 못함" : "학생 없음"}</option>`}${o.list.length && !o.cur ? html`<option value="" disabled .selected=${live(true)}>학생 고르기</option>` : nothing}
      ${o.list.map((x) => html`<option value=${x.key} .selected=${live(x.key === o.cur)}>${x.label}</option>`)}</select>`)}
    ${cf(html`<span class="mk-step"><button class="btn sm" @click=${() => step(-1)}>앞 학생</button><button class="btn sm" @click=${() => step(1)}>다음 학생</button></span>`)}`}`;
}

/** 조건 줄. tab = 화면 키, id = 고른 시험(0 = 이 학년도 시험 없음), centers = 고를 수 있는 센터, past = 과거 자료 줄이 있는지, extra = 학생 고르기 */
export function mockCond(app: App, o: { tab: string; id: number; centers?: string[]; past?: boolean; grades?: boolean; extra?: TemplateResult; stuLabel?: string }): TemplateResult {
  const list = M.list ?? [];
  // 고를 수 있는 학년도: 시험이 있는 해 + 2027 부터 지금 모의고사 학년도까지(시험이 아직 없어도 고를 수 있게)
  const years = [...new Set([...(M.year ? [M.year] : []), ...list.map((e) => e.school_year), ...Array.from({ length: mockSchoolYear() + 1 - 2027 }, (_, i) => 2027 + i)])].sort((a, b) => b - a);
  const mine = list.filter((e) => e.school_year === M.year).sort((a, b) => a.round - b.round);
  const trend = o.tab === "trend", onlyExam = o.tab === "settings";
  const goExam = (id: number | string) => { M.hand = Number(id) || 0; location.hash = mockHref(app, id, o.tab); };
  const pickYear = (y: number) => { M.year = y; const f = firstExam(y, o.tab); location.hash = mockHref(app, f ? f.id : 0, o.tab); app.redraw(); };
  const centers = [...new Set([...(o.centers ?? []), ...(M.center ? [M.center] : [])])].sort((a, b) => a.localeCompare(b, "ko"));
  const grade = M.grade === "none" ? "학년 미입력" : M.grade;
  const yearSel = cf(html`<select class="sel fit" aria-label="학년도" @change=${(e: Event) => pickYear(Number((e.target as HTMLSelectElement).value))}>
      ${years.map((y) => html`<option value=${String(y)} .selected=${live(y === M.year)}>${y}학년도 (시험 ${list.filter((e) => e.school_year === y).length}개)</option>`)}</select>`);
  // 시험 고르기 = 첫째 조건(좁은 화면에서도 접지 않음, 덧붙임 9-10). 모의고사 설정에서는 이 칸이 화면의 첫 칸(9-2)
  const ex = mine.find((e) => e.id === o.id), name = (e: (typeof mine)[number]) => `${e.round}차 · ${e.title} · ${e.takers}명`;
  const lead = !trend && mine.length ? cf(html`<select class="sel mk-exam" aria-label="시험" title=${ex ? name(ex) : nothing} @change=${(e: Event) => goExam((e.target as HTMLSelectElement).value)}>
      ${o.id && !ex ? html`<option value="" disabled .selected=${live(true)}>시험 고르기</option>` : nothing}${mine.map((e) => html`<option value=${String(e.id)} .selected=${live(e.id === o.id)}>${name(e)}</option>`)}</select>`) : undefined;
  // 접힌 요약에는 고르기 칸(lead)에 안 보이는 조건만 — 시험은 고르기 칸이 늘 보이므로 고르기 칸이 없을 때만 적는다(390 에서 같은 시험이 두 번 보이던 것)
  const summary = [`${M.year}학년도`, trend || lead ? "" : ex ? `${ex.round}차 · ${ex.title}` : "시험 없음",
    ...(onlyExam ? [] : [M.center || "전체 센터", o.grades === false ? "" : grade || "전체 학년", M.showPast ? "과거 자료 보기" : "", o.stuLabel ?? ""])].filter(Boolean).join(" · ");
  // 센터는 거름 줄이 아니라 제목 옆(centerPick — 항목 117 점검 1·28). 이 시험(보기)의 응시 센터가 하나뿐이면 이름만, 여럿이면 고르기. 모의고사 설정(시험 하나의 설정)에는 두지 않음
  const center = onlyExam ? undefined : centers.length > 1
    ? centerPick({ name: "", value: M.center, options: [["", "전체 센터"], ...centers.map((c): [string, string] => [c, c])], onPick: (v) => setQ(app, () => { M.center = v; M.stu = ""; }) })
    : centers.length ? centerPick({ name: centers[0] }) : undefined;
  return condBar(app, { center, summary, lead, body: html`
    ${yearSel}
    ${onlyExam ? nothing : html`
      ${o.grades === false ? nothing : cf(html`<select class="sel" aria-label="학년" @change=${(e: Event) => setQ(app, () => { M.grade = (e.target as HTMLSelectElement).value; M.stu = ""; })}>
        <option value="" .selected=${live(!M.grade)}>전체 학년</option>${GRADES.map((g) => html`<option value=${g} .selected=${live(g === M.grade)}>${g}</option>`)}
        <option value="none" .selected=${live(M.grade === "none")}>학년 미입력</option></select>`)}
      ${o.past || M.showPast ? cf(html`<label class="mk-past"><input type="checkbox" .checked=${M.showPast}
        @change=${(e: Event) => setQ(app, () => { M.showPast = (e.target as HTMLInputElement).checked; })}> 과거 자료 보기</label>`) : nothing}
      ${o.extra ?? nothing}`}` });
}
