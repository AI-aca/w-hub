// 실전특강 조건 줄(docs/화면_기준.md 3-0): 과정 · 학기. 모든 실전특강 화면의 머리 3줄째에 같은 것이 놓인다.
// 고른 학기는 주소의 <학기 id> 로 남아 화면을 옮겨도 이어진다(#/<작업공간>/class/<학기 id>/<화면>).
import { html, nothing, type TemplateResult } from "lit-html";
import { go } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { cf, condBar } from "../../shell/layout";
import { S, type Term, terms, today } from "./state";

/** 기본 학기: 오늘이 들어 있는 학기 → 이미 시작한 학기 중 가장 늦은 것 → 마지막 학기 */
export function pickTerm(ts: Term[]): Term | undefined {
  const now = today();
  return ts.find((t) => t.starts_on && t.ends_on && t.starts_on <= now && now <= t.ends_on)
    ?? ts.filter((t) => t.starts_on && t.starts_on <= now).at(-1)
    ?? ts.at(-1);
}

/** 조건 줄 = 과정(고르면 그 과정의 기본 학기로) · 학기(버튼 묶음) */
export function classCond(app: App): TemplateResult {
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
  const term = ts.find((t) => t.id === S.termId);
  return condBar(app, { summary: [course?.name ?? "과정 없음", term?.name ?? ""].filter(Boolean).join(" · "), body: html`
    ${courses.length ? cf(html`<select class="sel" aria-label="과정" @change=${(e: Event) => pick(Number((e.target as HTMLSelectElement).value))}>
      ${courses.map((c) => html`<option value=${String(c.id)} ?selected=${c.id === S.courseId}>${c.name}</option>`)}</select>`) : html`<span class="note">아직 과정이 없습니다</span>`}
    ${ts.length ? cf(html`<div class="seg" role="group" aria-label="학기">${ts.map((t) => html`
      <button class=${t.id === S.termId ? "on" : ""} aria-pressed=${t.id === S.termId ? "true" : "false"} title=${t.name}
        @click=${() => go(app.ws, "class", String(t.id), screen)}>${t.name.match(/^\[[^\]]+\]/)?.[0] ?? t.name}</button>`)}</div>`) : nothing}` });
}
