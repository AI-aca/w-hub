// 실전특강 과목 경보의 공용 조각: 경보 모양(Alert) · 상태 칩 · 사유 · 왼쪽 목록 숫자(평가 줄) · 주간 기록 위 '이번 회 경보' 띠.
// 경보 목록 화면은 평가 › 관리 대상(care.ts)에 합침(짜임 글 2절 5번). 계산은 서버 lib/weekly_alerts.ts(참고사이트 computeAlerts 와 같은 규칙).
import { html } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { type Fu, fuDirty } from "./followup";
import { S } from "./state";
import { weeklyDirty } from "./week_state";
const ver = () => `${weeklyDirty.n}:${fuDirty.n}`;

export interface Alert {
  id: string; student_id: string; name: string; class_id: number; subject_id: number; staff_id: string | null; week: number; week_label: string;
  date: string; due: string; rs: { t: string; x: string }[]; st: "wait" | "over" | "done" | "late"; days: number | null; left: number | null; logs: Fu[];
}
interface Resp { alerts: Alert[]; assign: { class_id: number; subject_id: number; staff_id: string }[]; me_staff: string | null }

const A = { key: "", dirty: "", data: null as Resp | null, err: "" };
export const isOpen = (a: Alert) => a.st === "wait" || a.st === "over";

async function load(app: App, key: string): Promise<void> {
  A.key = key; A.dirty = ver(); A.err = "";
  try { const d = await api<Resp>("alertsTerm", { term_id: S.termId }); if (A.key === key) A.data = d; }
  catch (e) { if (A.key === key) A.err = errMsg(e); }
  app.redraw();
}
function ensure(app: App): Resp | null {
  const key = String(S.termId);
  if (A.key !== key) A.data = null;
  if (A.key !== key || A.dirty !== ver()) void load(app, key);
  return A.data;
}
const mine = (d: Resp) => d.me_staff && d.assign.some((x) => x.staff_id === d.me_staff) ? d.me_staff : null;

/** 왼쪽 메뉴 숫자: 내 담당(강사 계정이면) 또는 전체의 처리할 경보 수 */
export function alertBadge(app: App): string {
  if (!S.termId || !can(app, "scores_weekly", "viewer")) return "";
  const d = ensure(app);
  if (!d) return "";
  const me = mine(d);
  const n = d.alerts.filter((a) => isOpen(a) && (!me || a.staff_id === me)).length;
  return n ? String(n) : "";
}

export const stChip = (a: Alert) => a.st === "wait" ? html`<span class="chip info">대응 대기 · D-${Math.max(0, a.left ?? 0)}</span>`
  : a.st === "over" ? html`<span class="chip bad">기한 경과 +${-(a.left ?? 0)}일</span>`
  : a.st === "done" ? html`<span class="chip ok">조치 완료 · ${a.days}일</span>` : html`<span class="chip warn">늦은 조치 · ${a.days}일</span>`;
