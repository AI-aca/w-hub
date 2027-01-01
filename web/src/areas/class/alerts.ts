// 실전특강 과목 경보의 공용 조각: 경보 모양(Alert) · 처리할 경보인지 · 상태 칩. 왼쪽 [평가 기록 대시보드] 숫자는 관리 대상 '처리할 것'(care.ts careBadge).
// 경보 목록 화면은 평가 › 관리 대상(care.ts)에 합침(짜임 글 2절 5번). 계산은 서버 lib/weekly_alerts.ts(참고사이트 computeAlerts 와 같은 규칙).
import { html } from "lit-html";
import type { Fu } from "./followup";

export interface Alert {
  id: string; student_id: string; name: string; class_id: number; subject_id: number; staff_id: string | null; week: number; week_label: string;
  date: string; due: string; rs: { t: string; x: string }[]; st: "wait" | "over" | "done" | "late"; days: number | null; left: number | null; logs: Fu[];
}
export const isOpen = (a: Alert) => a.st === "wait" || a.st === "over";

/** 조치 상태 한 줄(말은 '조치' 하나로): 조치 전 · 6일 남음 / 조치 전 · 2일 지남 / 조치함 · 3일 만에 / 늦게 조치함 · 9일 만에 */
export const stText = (a: Alert): string => {
  const left = a.left ?? 0, took = a.days ? `${a.days}일 만에` : "그날";
  return a.st === "wait" ? `조치 전 · ${left > 0 ? `${left}일 남음` : "오늘까지"}` : a.st === "over" ? `조치 전 · ${-left}일 지남` : `${a.st === "done" ? "조치함" : "늦게 조치함"} · ${took}`;
};
const ST_CHIP: Record<Alert["st"], string> = { wait: "info", over: "bad", done: "ok", late: "warn" };
export const stChip = (a: Alert) => html`<span class="chip ${ST_CHIP[a.st]}">${stText(a)}</span>`;
