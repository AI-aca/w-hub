// 실전특강 과정·학기 고르기(화면 뼈대 2절 · 7절 차례 6): 메뉴 전체에 걸치는 고르기라 왼쪽 목록 위 칸에 둔다(입시 학년도와 같은 자리).
//   왼쪽이 접히면(1099px 아래·접기) 화면 조건 줄 맨 앞에 같은 칸이 나온다. 화면마다 조건 줄에는 그 화면에만 뜻이 있는 것(반·회차 등)만.
//   고른 학기는 주소의 <학기 id> 로 남아 화면을 옮겨도 이어진다(#/<작업공간>/class/<학기 id>/<화면>). 과정은 학기에서 정해진다.
import { josa } from "../../shared/core/josa";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { go, href, keepQ, parseRoute } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { failHere } from "../../shared/ui/net";
import { mdw, toast } from "../../shared/ui/ui";
import { cf, condBar, sideFolded } from "../../shell/layout";
import { S, type Term, terms, today } from "./state";

/** 평가 화면(평가 대시보드·실전특강 성적표·학생 리포트)이 같이 쓰는 고른 반(0 = 전체·안 고름). 주소의 반 칸이 먼저고,
 *  왼쪽 목록 주소에 붙여 화면을 옮겨도 이어진다(미리 훑기 ⑥) */
export const EVC = { cls: 0, /** 반 명단에서 '전체'를 고른 채 */ all: false };
/** 반 명단 주소의 반 칸 */
export const dashPart = (): string[] => EVC.all ? ["all"] : EVC.cls ? [String(EVC.cls)] : [];

/** 평가(반 명단 · 합친 석차)의 명단 기준일(이름 · 옆 설명 한 줄 = 원장님 12-29) = 그날의 반으로 명단과 석차를 매긴다(짜임 글 6절). 처음 값은 오늘, 이미 끝난 학기는 그 학기의 끝나는 날 —
 *  반을 옮기거나 새 학기 반을 적용한 뒤에도 지난 학기 명단이 그때 반으로 보이게. 고른 날은 학기를 바꾸면 처음 값으로.
 *  고른 날은 주소(?on=)에도 적는다 — 새로 고치거나 다른 학기에 갔다가 뒤로 와도 그날 그대로(말없이 오늘로 돌아가던 것, 틀78) */
const ON = { term: 0, on: "" };
const onFirst = (): string => { const end = S.meta?.terms.find((t) => t.id === S.termId)?.ends_on, now = today(); return end && end < now ? end : now; };
/** 지금 주소가 이 학기의 반 명단 · 합친 석차인가(주소는 막 옮겼는데 앞 화면을 그리는 틈에는 남의 주소를 읽거나 적지 않게) */
const onRoute = () => { const r = parseRoute(); return r.menu === "class" && r.parts[0] === String(S.termId) && (r.parts[1] === "dash" || r.parts[1] === "rank") ? r : null; };
const okOn = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && v <= today();
export const evalOn = (): string => {
  const q = onRoute()?.q.on ?? "";
  if (okOn(q)) { ON.term = S.termId; ON.on = q; } // 주소에 적힌 날이 먼저
  return (ON.term === S.termId && ON.on) || onFirst();
};
/** 평가 읽기에 붙일 명단 기준일(오늘이면 보내지 않음 — 서버 기본) */
export const onBody = (): { on_date?: string } => { const on = evalOn(); return on === today() ? {} : { on_date: on }; };
/** 이 학기에 고른 날(안 골랐으면 "") — 보기 탭 주소에도 붙인다 */
export const onPicked = (): string => (ON.term === S.termId ? ON.on : "");
function pickOn(app: App, v: string): void {
  // 오늘 뒤의 날은 그날 반을 아직 모른다: 보던 날을 그대로 두고 까닭을 알린다
  if (v && !okOn(v)) { toast(`명단 기준일은 오늘까지만 고를 수 있습니다. ${mdw(evalOn())} 기준 그대로 둡니다.`, "bad"); app.redraw(); return; }
  ON.term = S.termId; ON.on = v;
  if (onRoute()) keepQ({ on: v });
  app.redraw();
}
export const evalOnPick = (app: App): TemplateResult => {
  // 반 · 보기 탭을 옮기면 주소에 날이 없다: 고른 날이 이어지는 동안 새 주소에도 적어 둔다
  const r = onRoute(), on = onPicked();
  if (r && (r.q.on ?? "") !== on) keepQ({ ...r.q, on });
  return html`${cf(html`<input type="date" class="sel" aria-label="명단 기준일" aria-describedby="ev-on-note" max=${today()} .value=${live(evalOn())}
  @change=${(e: Event) => pickOn(app, (e.target as HTMLInputElement).value)}>`, "명단 기준일")}<span class="note" id="ev-on-note">이 날의 반 명단으로 봅니다. 점수는 학기 전체 기록입니다.</span>`;
};

/** 조건 줄 고르기 여럿을 왼쪽에 붙여 한 묶음으로(내용 폭 · 좁으면 다음 줄로). frame.css 는 줄 바로 아래 칸(.cf)만 늘리므로 묶음 안 칸은 늘지 않는다(총괄 12-20 — 고르기 흩어짐) */
export const condRow = (t: TemplateResult): TemplateResult => html`<div class="cond-row" style="display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2) var(--sp-3);min-width:0;flex:1 1 auto">${t}</div>`;

/** 기본 학기: 오늘이 들어 있는 학기 → 이미 시작한 학기 중 가장 늦은 것 → 마지막 학기 */
export function pickTerm(ts: Term[]): Term | undefined {
  const now = today();
  return ts.find((t) => t.starts_on && t.ends_on && t.starts_on <= now && now <= t.ends_on)
    ?? ts.filter((t) => t.starts_on && t.starts_on <= now).at(-1)
    ?? ts.at(-1);
}

/** 과정 하나에 학기가 있는지(학기가 없는 과정은 이름 뒤 '(학기 없음)' — 고르면 그 과정의 설정 화면으로 가서 첫 학기를 넣는다, #183 검수 2) */
const hasTerm = (courseId: number) => (S.meta?.terms ?? []).some((t) => t.course_id === courseId);
/** 실전특강 설정 화면 주소 = 지금 학기(없으면 지금 과정 c<과정 id>)의 설정 — 학기가 없는 과정도 그 과정이 골라진 채 열린다(#183 검수 2) */
export const setupHref = (app: App, courseId = S.courseId): string =>
  href(app.ws, "class", S.termId && courseId === S.courseId ? String(S.termId) : courseId ? `c${courseId}` : "0", "setup");
/** 빈 자리 뒤에 붙이는 다음 할 일(2절 표 7): 설정 권한이면 [실전특강 설정] 링크, 아니면 요청 안내 — setupLink 와 같은 말 */
export const setupGo = (app: App, what: string): TemplateResult => (can(app, "class", "admin")
  ? html` <a href=${setupHref(app)}>실전특강 설정</a>에서 ${josa(what, "을")} 넣습니다.` : html` 관리자에게 요청하세요.`);
/** 빈 자리에서 그 단계 화면(지금 학기의 screen — 날짜별 회차 detail · 주간 기록 week · 학생·반편성 roster)으로 가는 링크. 학기가 없으면 글만 */
export const termGo = (app: App, screen: string, label: string): TemplateResult => (S.termId
  ? html`<a href=${href(app.ws, "class", String(S.termId), screen)}>${label}</a>` : html`${label}`);
/** 과정·학기를 만들 수 있는 분(실전특강 설정 = 수업 관리)에게만 그리로 가는 길 */
const setupLink = (app: App, msg: string): TemplateResult => html`<p class="note mt-empty">${msg}${can(app, "class", "admin")
  ? html` <a href=${setupHref(app)}>실전특강 설정</a>에서 만듭니다.` : " 관리자에게 요청하세요."}</p>`;

/** 좁은 폭에서 펼친 왼쪽의 고르기를 키보드로 바꾸면 주소가 바뀌며 왼쪽이 닫히고 같은 칸이 조건 줄 맨 앞으로 옮겨 간다 —
 *  초점이 사라지지 않게, 고르기 안에 있던 초점을 다시 그린 뒤 같은 칸(과정 칸 또는 켜진 학기 단추)으로 옮긴다(#183 검수 4) */
function keepFocus(sel: string): void {
  if (!document.activeElement?.closest(".mt-pick, .mt-c")) return;
  let n = 0;
  const step = () => {
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected && a.closest(".mt-pick, .mt-c")) { if (++n < 20) requestAnimationFrame(step); return; }
    const el = document.querySelector<HTMLElement>(`:is(.mt-pick, .cond) ${sel}`);
    if (el) el.focus(); else if (++n < 20) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** 과정 목록을 못 받음 = 사이트 공용 실패 표시(#161 failHere). 왼쪽 위 칸이 보이면 거기 한 곳, 접혀 있으면 본문(view.ts) 한 곳 */
export const metaFail = (app: App): TemplateResult => failHere(S.metaErr, () => { S.metaErr = ""; app.redraw(); });

/** 과정·학기 고르기 칸 둘(뼈대 2절 왼쪽 위 칸). 학기도 고르기 칸. 받기 전 = '…', 못 받음 = 까닭 + [다시 시도], 과정이 없음·학기가 없음 = 글 한 줄 + 설정으로 가는 길.
 *  과정을 바꾸면 그 과정의 기본 학기로, 학기를 바꾸면 그 학기로 — 지금 화면 그대로 주소만 바뀐다(#/<작업공간>/class/<학기 id>/<화면>).
 *  학기도 고르기 칸(총괄 판정 Jg120747 4 · 5 — 단추 묶음은 왼쪽에서 두 줄로 꺾이고, 접은 조건 줄에서 보기 탭과 같은 탭 모양이 되어 갈리지 않았다. 펼침 · 접음에서 같은 모양) */
function pickCtl(app: App): TemplateResult {
  if (S.metaErr) return metaFail(app);
  const m = S.meta;
  const wait = (label: string) => html`<select class="sel mt-c" aria-label=${label} disabled><option>…</option></select>`;
  if (!m) return html`${cf(wait("과정"), "과정")}${cf(wait("학기"), "학기")}`;
  const screen = app.route.parts[1] ?? "overview";
  // 누른 때의 주소에서 화면을 읽는다(그린 때·app.route 가 아니라) — 화면을 막 옮긴 직후에는 아직 앞 화면으로 그려져 있을 수 있다
  const now = () => { const r = parseRoute(); return r.menu === "class" ? r.parts[1] ?? "overview" : screen; };
  const courses = m.courses.filter((c) => c.active || c.id === S.courseId);
  if (!courses.length) return setupLink(app, "아직 과정이 없습니다.");
  const pick = (courseId: number) => {
    const t = pickTerm(m.terms.filter((x) => x.course_id === courseId));
    keepFocus("select[aria-label=\"과정\"]");
    // 학기가 없는 과정 = 그 과정의 설정 화면(c<과정 id>)에서 첫 학기를 넣는다. 주소에 과정이 실려 새로 고침·뒤로 가기에도 같은 과정
    //   설정 권한이 없으면 그 화면은 권한 없음이라 옮기지 않고 지금 화면·과정 그대로 두고 알린다(3차 점검 C-7)
    if (t) go(app.ws, "class", String(t.id), now());
    else if (can(app, "class", "admin")) go(app.ws, "class", `c${courseId}`, "setup");
    else { toast("이 과정에 아직 학기가 없습니다. 관리자에게 요청하세요."); app.redraw(); }
  };
  // 실전특강 설정(과정·반)은 과정 단위라 학기가 결과를 바꾸지 않는다 — 효과 없는 칸은 보이지 않는다(화면_기준 3-0)
  const noTerm = screen === "setup";
  const ts = terms();
  return html`${cf(html`<select class="sel mt-c" aria-label="과정" .value=${live(String(S.courseId))} @change=${(e: Event) => pick(Number((e.target as HTMLSelectElement).value))}>
      ${courses.map((c) => html`<option value=${String(c.id)} ?selected=${c.id === S.courseId}>${c.name}${hasTerm(c.id) ? "" : " (학기 없음)"}</option>`)}</select>`, "과정")}
    ${noTerm ? nothing : ts.length ? cf(html`<select class="sel mt-c" aria-label="학기" .value=${live(String(S.termId))}
        @change=${(e: Event) => { keepFocus("select[aria-label=\"학기\"]"); go(app.ws, "class", (e.target as HTMLSelectElement).value, now()); }}>
        ${ts.map((t) => html`<option value=${String(t.id)} ?selected=${t.id === S.termId}>${t.name}</option>`)}</select>`, "학기")
    : setupLink(app, "이 과정에 학기가 없습니다.")}`;
}

/** 왼쪽 위 칸(view.ts sideNav 의 top). 왼쪽이 접혀 있으면 없다 — 그때는 조건 줄 맨 앞(classCond)에 같은 칸이 나온다 */
export const classTop = (app: App): TemplateResult | undefined => (sideFolded() ? undefined : html`<div class="mt-pick" role="group" aria-label="실전특강 고르기">${pickCtl(app)}</div>`);

/** 조건 줄 = 그 화면에만 뜻이 있는 조건(more: 평가 화면의 반·회차 등, first: 접지 않는 첫째 조건, lead: 화면 안 보기 탭 — 내신 시험 탭과 같은 자리). 과정·학기는 왼쪽 위 칸(classTop)이고,
 *  왼쪽이 접혀 있을 때(1099px 아래·접기)만 조건 줄 맨 앞(lead, 좁은 화면에서도 접지 않음)에 같은 칸을 둔다(입시 학년도와 같은 방식) */
export function classCond(app: App, more?: { summary: string; short?: string; body?: TemplateResult; first?: TemplateResult; lead?: TemplateResult }): TemplateResult {
  const pick = sideFolded() ? html`<div class="mt-pick in-cond" role="group" aria-label="실전특강 고르기">${pickCtl(app)}</div>` : undefined;
  // 화면의 보기 탭(more.lead)이 있으면: 좁은 화면(767 아래)은 굴려도 붙어 남는 줄이 하나뿐이라(frame.css 051252 새7) 보기 탭만 맨 앞에 두고 과정·학기는 '바꾸기' 안으로(요약 맨 앞에 학기)
  const phone = typeof matchMedia === "function" && matchMedia("(max-width:767px)").matches;
  if (pick && more?.lead && phone) {
    // 요약 한 줄: 과정 이름 + 화면의 짧은 요약(학기 이름은 '바꾸기' 안 학기 칸에 — 둘 다 넣으면 390 에서 두 줄로 꺾임)
    const cn = S.meta?.courses.find((x) => x.id === S.courseId)?.name ?? "";
    return condBar(app, { summary: [cn, more.short ?? more.summary].filter(Boolean).join(" · "), lead: more.lead, body: html`${pick}${more.body ?? nothing}`, first: more.first });
  }
  // 넓은 화면에서 왼쪽을 접었고 보기 탭이 있으면: 탭 자리(맨 앞)는 보기 탭만, 과정·학기는 다른 고르기 칸과 같은 줄(같은 모양 · 같은 폭 규칙 — frame.css 거름 줄)
  if (pick && more?.lead) return condBar(app, { summary: more.summary, lead: more.lead, body: html`${pickCtl(app)}${more.body ?? nothing}`, first: more.first });
  const lead = pick ?? more?.lead;
  if (!lead && !more) return html``;
  // first = 그 화면의 첫째 조건(주·항목 — 좁은 화면에서도 접지 않음, 화면_기준 3-0)
  return condBar(app, { summary: more?.summary ?? "", lead, body: more?.body, first: more?.first });
}
