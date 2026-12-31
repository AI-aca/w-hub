// 실전특강 과목 경보의 공용 조각: 경보 모양(Alert) · 처리할 경보인지 · 상태 칩. 왼쪽 [평가 기록 대시보드] 숫자는 관리 대상 '처리할 것'(care.ts careBadge).
// 경보 목록 화면은 평가 › 관리 대상(care.ts)에 합침(짜임 글 2절 5번). 계산은 서버 lib/weekly_alerts.ts(참고사이트 computeAlerts 와 같은 규칙).
import { html } from "lit-html";
import type { Fu } from "./followup";

export interface Alert {
  id: string; student_id: string; name: string; class_id: number; subject_id: number; staff_id: string | null; week: number; week_label: string;
  date: string; due: string; rs: { t: string; x: string }[]; st: "wait" | "over" | "done" | "late"; days: number | null; left: number | null; logs: Fu[];
}
export const isOpen = (a: Alert) => a.st === "wait" || a.st === "over";

export const stChip = (a: Alert) => a.st === "wait" ? html`<span class="chip info">대응 대기 · D-${Math.max(0, a.left ?? 0)}</span>`
  : a.st === "over" ? html`<span class="chip bad">기한 경과 +${-(a.left ?? 0)}일</span>`
  : a.st === "done" ? html`<span class="chip ok">조치 완료 · ${a.days}일</span>` : html`<span class="chip warn">늦은 조치 · ${a.days}일</span>`;
