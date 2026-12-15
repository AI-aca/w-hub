// 실전특강 조건 줄(docs/화면_기준.md 3-0): 과정 · 학기. 모든 실전특강 화면의 머리 3줄째에 같은 것이 놓인다.
// 고른 학기는 주소의 <학기 id> 로 남아 화면을 옮겨도 이어진다(#/<작업공간>/class/<학기 id>/<화면>).
import { html, nothing, type TemplateResult } from "lit-html";
import { go } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { cf, condBar } from "../../shell/layout";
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

/** 조건 줄 = 과정(고르면 그 과정의 기본 학기로) · 학기(버튼 묶음) · more(평가 화면의 반·회차 — 무엇을 볼지는 제목 줄이 아니라 여기, 화면_기준 3-0) */
export function classCond(app: App, more?: { summary: string; body: TemplateResult }): TemplateResult {
  const m = S.meta;
  if (!m) return html``;
  const screen = app.route.parts[1] ?? "overview";
  const courses = m.courses.filter((c) => c.active || c.id === S.courseId);
  const ts = terms();
  const pick = (courseId: number) => {
    const t = pickTerm(m.terms.filter((x) => x.course_id === courseId));
    if (t) go(app.ws, "class", String(t.id), screen);
  };
  const course = courses.find((c) => c.id === S.courseId);
  // 실전특강 설정(과정·반)은 과정 단위라 학기가 결과를 바꾸지 않는다 — 효과 없는 칸은 보이지 않는다(화면_기준 3-0)
  const noTerm = screen === "setup";
  const term = noTerm ? undefined : ts.find((t) => t.id === S.termId);
  return condBar(app, { summary: [course?.name ?? "과정 없음", term?.name ?? "", more?.summary ?? ""].filter(Boolean).join(" · "), body: html`
    ${courses.length ? cf(html`<select class="sel" aria-label="과정" @change=${(e: Event) => pick(Number((e.target as HTMLSelectElement).value))}>
      ${courses.map((c) => html`<option value=${String(c.id)} ?selected=${c.id === S.courseId}>${c.name}</option>`)}</select>`) : html`<span class="note">아직 과정이 없습니다</span>`}
    ${ts.length && !noTerm ? cf(html`<div class="seg" role="group" aria-label="학기">${ts.map((t) => html`
      <button class=${t.id === S.termId ? "on" : ""} aria-pressed=${t.id === S.termId ? "true" : "false"} title=${t.name}
        @click=${() => go(app.ws, "class", String(t.id), screen)}>${t.name.match(/^\[[^\]]+\]/)?.[0] ?? t.name}</button>`)}</div>`) : nothing}
    ${more?.body ?? nothing}` });
}
