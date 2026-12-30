// 실전특강 왼쪽 화면 하나 안의 안쪽 탭(docs/화면_기준.md 1-2): 시간표 [요일별 시간표 | 날짜별 수업] · 진도 [수학 | 과학] · 평가 [반 명단 | 합친 석차 | 관리 대상] · 실전특강 설정 [과정·반 | 평가·경보 기준].
// 안쪽 탭마다 주소 키(옛 화면 키 그대로 — 옛 주소가 깨지지 않게)와 권한이 있다. 권한이 있는 탭만 보인다.
import { href } from "../../shared/core/route";
import type { App } from "../../shell/app";
import type { Tab } from "../../shell/layout";
import { html, type TemplateResult } from "lit-html";
import { areaOn, S } from "./state";

type Need = "viewer" | "editor" | "admin";
export interface Inner { key: string; label: string; area: string; need: Need }
export const INNER: Record<"overview" | "timetable" | "plan" | "eval" | "settings" | "notes" | "report", Inner[]> = {
  // 수업 현황(짜임 승인 12-20): 요약 · 달력(한 달 칸 — 회차 · 반마다 과목 · 휴강)
  overview: [{ key: "overview", label: "요약", area: "class", need: "viewer" }, { key: "calendar", label: "달력", area: "class", need: "viewer" }],
  // 시간표: 요일별 시간표 · 날짜별 수업 · 강사별(짜임 승인 12-20 — 강사 하나의 회차마다 수업 · 반 × 회차 한눈표)
  timetable: [{ key: "summary", label: "요일별 시간표", area: "class", need: "viewer" }, { key: "detail", label: "날짜별 수업", area: "class", need: "viewer" },
    { key: "byteacher", label: "선생님별", area: "class", need: "viewer" }],
  // 진도·계획(0044 짜임 승인 12-20): 진도(수학 · 과학 과목을 한 고르기에서 — 주소 math · science 그대로) · 수업 계획서 · 학부모 안내장
  plan: [{ key: "math", label: "진도", area: "class", need: "viewer" }, { key: "syllabus", label: "수업 계획서", area: "class", need: "viewer" },
    { key: "letter", label: "학부모 안내장", area: "class", need: "viewer" }],
  // 평가(짜임 글 2절 5번): 반 명단(옛 평가 대시보드) · 합친 석차(rank.ts, 12-25) · 관리 대상(옛 집중관리 · 과목 경보를 한 표로). 보기 탭은 조건 줄 맨 앞(care.ts evalTabs)
  eval: [{ key: "dash", label: "반별 성적", area: "scores_weekly", need: "viewer" }, { key: "rank", label: "여러 반 석차", area: "scores_weekly", need: "viewer" }, { key: "care", label: "관리 대상", area: "scores_weekly", need: "viewer" }],
  settings: [{ key: "setup", label: "과정·반", area: "class", need: "admin" }, { key: "rules", label: "평가·경보 기준", area: "scores_weekly", need: "admin" }],
  // 학생 리포트(0044 (가)): 리포트 · 발송 기록
  report: [{ key: "report", label: "리포트", area: "scores_weekly", need: "viewer" }, { key: "reportsend", label: "보낸 날 적기", area: "scores_weekly", need: "viewer" }],
  // 특이사항·요청(0044 짜임 승인 12-20): 특이사항 · 요청·건의
  notes: [{ key: "incidents", label: "특이사항", area: "class", need: "viewer" }, { key: "requests", label: "요청·건의", area: "class", need: "viewer" }],
};
/** 이 사람이 볼 수 있는 안쪽 탭(화면 머리 3줄째) */
export const innerTabs = (app: App, g: keyof typeof INNER): Tab[] =>
  INNER[g].filter((t) => areaOn(app, t.area, t.need)).map((t) => ({ key: t.key, label: t.label, href: href(app.ws, "class", String(S.termId), t.key) }));
/** 진도·계획의 탭: 안내장 발송 기록은 학부모 안내장의 다른 보기(주소 letter/sends/<반>)라 맨 뒤에 붙인다 — 학생 리포트 [리포트 | 발송 기록]과 같은 꼴 */
export const planTabs = (app: App, cur: string, cls = 0): TemplateResult => viewTabs(app, "plan", cur,
  innerTabs(app, "plan").some((t) => t.key === "letter") ? [{ key: "sends", label: "안내장 보낸 날 적기", href: href(app.ws, "class", String(S.termId), "letter", "sends", String(cls)) }] : []);
/** more = 화면 안의 다른 보기를 같은 줄에 탭으로(수업 현황 › 모의고사 일정). 보기 탭(조건 줄 맨 앞 — care.ts evalTabs 와 같은 꼴). 볼 수 있는 탭만 */
export function viewTabs(app: App, g: keyof typeof INNER, cur: string, more: Tab[] = []): TemplateResult {
  // 학생 리포트 ↔ 발송 기록: 보던 반 · 리포트 그대로 옮긴다(주소에 둘 다 있을 때만)
  const [, , cls, no] = app.route.parts, keep = g === "report" && cls && no ? `/${cls}/${no}` : "";
  return html`<div class="seg" role="tablist" aria-label="보기">${[...innerTabs(app, g), ...more].map((t) => html`<button role="tab" class=${t.key === cur ? "on" : ""}
    aria-selected=${t.key === cur ? "true" : "false"} data-view=${t.key} @click=${() => { if (t.key !== cur && t.href) location.hash = t.href + keep; }}>${t.label}</button>`)}</div>`;
}
