// 실전특강 과정·학기 고르기(화면 뼈대 2절 · 7절 차례 6): 메뉴 전체에 걸치는 고르기라 왼쪽 목록 위 칸에 둔다(입시 학년도와 같은 자리).
//   왼쪽이 접히면(1099px 아래·접기) 화면 조건 줄 맨 앞에 같은 칸이 나온다. 화면마다 조건 줄에는 그 화면에만 뜻이 있는 것(반·회차 등)만.
//   고른 학기는 주소의 <학기 id> 로 남아 화면을 옮겨도 이어진다(#/<작업공간>/class/<학기 id>/<화면>). 과정은 학기에서 정해진다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { go, href, parseRoute } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { failHere } from "../../shared/ui/net";
import { cf, condBar, sideFolded } from "../../shell/layout";
import { classes, S, type Term, terms, today } from "./state";

/** 평가 화면(평가 대시보드·실전특강 성적표·학생 리포트)이 같이 쓰는 고른 반(0 = 전체·안 고름). 주소의 반 칸이 먼저고,
 *  왼쪽 목록 주소에 붙여 화면을 옮겨도 이어진다(미리 훑기 ⑥) */
export const EVC = { cls: 0 };

/** 반 고르기(조건 줄 한 칸). withAll = '전체'도 고를 수 있음(실전특강 성적표) */
export function classPicker(cur: number, withAll: boolean, to: (id: number) => void): TemplateResult {
  return cf(html`<div class="seg" role="tablist" aria-label="반">${withAll ? html`<button role="tab" class=${!cur ? "on" : ""} aria-selected=${!cur ? "true" : "false"} @click=${() => to(0)}>전체</button>` : nothing}
    ${classes().map((c) => html`<button role="tab" class=${c.id === cur ? "on" : ""} aria-selected=${c.id === cur ? "true" : "false"} @click=${() => to(c.id)}>${c.name}</button>`)}</div>`);
}

/** 기본 학기: 오늘이 들어 있는 학기 → 이미 시작한 학기 중 가장 늦은 것 → 마지막 학기 */
export function pickTerm(ts: Term[]): Term | undefined {
  const now = today();
  return ts.find((t) => t.starts_on && t.ends_on && t.starts_on <= now && now <= t.ends_on)
    ?? ts.filter((t) => t.starts_on && t.starts_on <= now).at(-1)
    ?? ts.at(-1);
}

/** 과정 하나에 학기가 있는지(학기가 없는 과정은 고를 곳이 없어 목록에서 흐리게) */
const hasTerm = (courseId: number) => (S.meta?.terms ?? []).some((t) => t.course_id === courseId);
/** 과정·학기를 만들 수 있는 분(실전특강 설정 = 수업 관리)에게만 그리로 가는 길 */
const setupLink = (app: App, msg: string): TemplateResult => html`<p class="note mt-empty">${msg}${can(app, "class", "admin")
  ? html` <a href=${href(app.ws, "class", String(S.termId || 0), "setup")}>실전특강 설정</a>에서 만듭니다.` : " 원장님께 요청하세요."}</p>`;

/** 과정 목록을 못 받음 = 사이트 공용 실패 표시(#161 failHere). 왼쪽 위 칸이 보이면 거기 한 곳, 접혀 있으면 본문(view.ts) 한 곳 */
export const metaFail = (app: App): TemplateResult => failHere(S.metaErr, () => { S.metaErr = ""; app.redraw(); });

/** 과정·학기 고르기 칸 둘(뼈대 2절 왼쪽 위 칸). 학기는 전처럼 단추 묶음(한 번 누르면 바뀜 — 고르기 칸이면 열고 고르는 두 번). 받기 전 = '…', 못 받음 = 까닭 + [다시 시도], 과정이 없음·학기가 없음 = 글 한 줄 + 설정으로 가는 길.
 *  과정을 바꾸면 그 과정의 기본 학기로, 학기를 바꾸면 그 학기로 — 지금 화면 그대로 주소만 바뀐다(#/<작업공간>/class/<학기 id>/<화면>) */
function pickCtl(app: App): TemplateResult {
  if (S.metaErr) return metaFail(app);
  const m = S.meta;
  const wait = (label: string) => html`<select class="sel" aria-label=${label} disabled><option>…</option></select>`;
  if (!m) return html`${cf(wait("과정"), "과정")}${cf(wait("학기"), "학기")}`;
  const screen = app.route.parts[1] ?? "overview";
  // 누른 때의 주소에서 화면을 읽는다(그린 때·app.route 가 아니라) — 화면을 막 옮긴 직후에는 아직 앞 화면으로 그려져 있을 수 있다
  const now = () => { const r = parseRoute(); return r.menu === "class" ? r.parts[1] ?? "overview" : screen; };
  const courses = m.courses.filter((c) => c.active || c.id === S.courseId);
  if (!courses.length) return setupLink(app, "아직 과정이 없습니다.");
  const pick = (courseId: number) => {
    const t = pickTerm(m.terms.filter((x) => x.course_id === courseId));
    if (t) go(app.ws, "class", String(t.id), now());
  };
  // 실전특강 설정(과정·반)은 과정 단위라 학기가 결과를 바꾸지 않는다 — 효과 없는 칸은 보이지 않는다(화면_기준 3-0)
  const noTerm = screen === "setup";
  const ts = terms();
  return html`${cf(html`<select class="sel" aria-label="과정" .value=${live(String(S.courseId))} @change=${(e: Event) => pick(Number((e.target as HTMLSelectElement).value))}>
      ${courses.map((c) => html`<option value=${String(c.id)} ?selected=${c.id === S.courseId} ?disabled=${!hasTerm(c.id)}>${c.name}${hasTerm(c.id) ? "" : " (학기 없음)"}</option>`)}</select>`, "과정")}
    ${noTerm ? nothing : ts.length ? cf(html`<div class="seg" role="group" aria-label="학기">${ts.map((t) => html`
      <button class=${t.id === S.termId ? "on" : ""} aria-pressed=${t.id === S.termId ? "true" : "false"} title=${t.name}
        @click=${() => go(app.ws, "class", String(t.id), now())}>${t.name.match(/^\[[^\]]+\]/)?.[0] ?? t.name}</button>`)}</div>`, "학기")
    : setupLink(app, "이 과정에 학기가 없습니다.")}`;
}

/** 왼쪽 위 칸(view.ts sideNav 의 top). 왼쪽이 접혀 있으면 없다 — 그때는 조건 줄 맨 앞(classCond)에 같은 칸이 나온다 */
export const classTop = (app: App): TemplateResult | undefined => (sideFolded() ? undefined : html`<div class="mt-pick" role="group" aria-label="실전특강 고르기">${pickCtl(app)}</div>`);

/** 조건 줄 = 그 화면에만 뜻이 있는 조건(more: 평가 화면의 반·회차 등). 과정·학기는 왼쪽 위 칸(classTop)이고,
 *  왼쪽이 접혀 있을 때(1099px 아래·접기)만 조건 줄 맨 앞(lead, 좁은 화면에서도 접지 않음)에 같은 칸을 둔다(입시 학년도와 같은 방식) */
export function classCond(app: App, more?: { summary: string; body: TemplateResult }): TemplateResult {
  const lead = sideFolded() ? html`<div class="mt-pick in-cond" role="group" aria-label="실전특강 고르기">${pickCtl(app)}</div>` : undefined;
  if (!lead && !more) return html``;
  return condBar(app, { summary: more?.summary ?? "", lead, body: more?.body });
}
