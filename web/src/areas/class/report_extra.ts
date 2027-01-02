// 학생 리포트에 딸린 자료(reportExtra): 손으로 적는 실행 계획 · 발송 기록 · 안내 문구 틀. 받기 · 다시 받기 · 종이의 실행 계획(report.ts 가 씀)
import { html, type TemplateResult } from "lit-html";
import { api, saveCount } from "../../shared/core/api";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { saving } from "./busy";
import type { Plan, Rep } from "./report_paper";
import { S } from "./state";
import type { Send } from "./syllabus";

export interface PlanRow { student_id: string; line: number; title: string; academy: string; home: string; goal: string; ver: number }
export type PlanF = "title" | "academy" | "home" | "goal";
/** 실행 계획 칸 이름 */
export const PLAN_F: [PlanF, string][] = [["title", "제목"], ["academy", "학원에서 할 일"], ["home", "가정에서 할 일"], ["goal", "목표"]]; // 한도는 서버(report_more.ts PLAN_FIELDS)가 거절로 알림
export const E = { key: "", ok: false, guide: "", plans: [] as PlanRow[], sends: [] as Send[], err: "", wait: Promise.resolve(), seq: 0, busy: false, late: false,
  /** 열린 [고치기] 옆 창 다시 그리기 — 창은 app.redraw 로 그려지지 않아, 앞 창의 저장이 끝나거나 새로 받아도 실행 계획 칸에 앞 값이 남았다 */ sheet: null as (() => void) | null };
export function loadExtra(app: App, k: number): Promise<void> {
  if (E.key !== `${S.termId}:${k}`) { E.plans = []; E.sends = []; } // 앞 차수의 계획 · 보낸 날을 이 차수 것처럼 보이지 않게
  return E.wait = getExtra(app, k);
}
/** again = 보이던 것을 둔 채 다시. late = 받는 사이에 보내는 중이거나 끝난 저장이 있어 답에 그 값이 없을 수 있음(메모 · 안내 틀이 앞 값으로 남던 것, 틀76) */
async function getExtra(app: App, k: number, again = false): Promise<void> {
  const key = `${S.termId}:${k}`, my = ++E.seq, at = saveCount(), sent = saving(), mine = () => E.key === key && my === E.seq;
  E.key = key; E.err = ""; E.busy = true; E.late = false; if (!again) E.ok = false;
  try { const x = await api<{ plans: PlanRow[]; guide: string; sends: Send[] }>("reportExtra", { term_id: S.termId, k }); if (mine()) { E.plans = x.plans; E.sends = x.sends; E.guide = x.guide; E.ok = true; E.late = sent || saving() || at !== saveCount(); } }
  catch (e) { if (mine() && !again) E.err = errMsg(e); }
  if (my === E.seq) E.busy = false;
  app.redraw(); E.sheet?.();
}
export const extraOk = (k: number) => E.ok && E.key === `${S.termId}:${k}`;
/** 그릴 때마다: 저장이 다 끝났으면 늦은 답을 한 번 더 받는다(저장이 끝나면 화면이 다시 그려진다) */
export const extraLate = (app: App, k: number): void => { if (extraOk(k) && E.late && !E.busy && !saving()) E.wait = getExtra(app, k, true); };
/** 그 학기의 것을 보고 있으면 보이던 것을 둔 채 다시 받는다(학기를 옮긴 사이 끝난 저장 — log.ts again) */
export const extraAgain = (app: App, term: number): void => { if (term === S.termId && E.key.startsWith(`${term}:`)) E.wait = getExtra(app, Number(E.key.split(":")[1]), true); };
/** 계획 · 보낸 날이 올 때까지 기다린다(받는 중이면 그것을, 못 받았으면 다시). 고치기 창과 인쇄가 빈 계획으로 그려지지 않게(저장 걷기 12-23).
 *  term = 누른 때의 학기: 기다리는 사이 다른 학기로 옮겼으면 false — 지금 든 것은 옮긴 학기의 계획이다(틀308) */
export async function extraReady(app: App, k: number, term = S.termId): Promise<boolean> {
  if (S.termId !== term) return false;
  if (!extraOk(k)) await (E.key === `${S.termId}:${k}` && !E.err ? E.wait : loadExtra(app, k));
  else if (E.busy) await E.wait;
  return S.termId === term && extraOk(k);
}
/** 지금 계획으로 종이를 만들어 둠 — 인쇄 창을 여는 사이 계획이 바뀌어도 그대로 */
export const madeSheets = (sheets: TemplateResult[] | TemplateResult[][]) => () => html`${sheets}`;
/** 계획을 못 받아 내보내지 않은 까닭 */
export const extraWhy = (term: number, what: "인쇄" | "저장"): string => S.termId !== term
  ? `모으는 사이 다른 학기로 옮겨 ${what}하지 않았습니다. 앞 학기에서 다시 눌러 주세요.`
  : `적어 둔 실행 계획을 받지 못해 ${what}하지 않았습니다. 다시 눌러 주세요. ${E.err}`;
export const linesOf = (sid: string) => E.plans.filter((p) => p.student_id === sid);
/** 종이의 실행 계획: 자동 문안 줄(서버 actionPlan) 위에 손으로 적은 칸을 덮는다(적은 칸만). 손으로만 적은 줄은 더한다(3줄까지) */
export function planOf(r: Rep): Plan[] {
  const out = r.plan.slice(0, 3).map((x) => ({ ...x }));
  for (const p of linesOf(r.student_id)) {
    const i = p.line - 1;
    const base = out[i] ?? { t: "", tag: "학원", a: "", h: "", goal: "" };
    out[i] = { ...base, t: p.title || base.t, a: p.academy || base.a, h: p.home || base.h, goal: p.goal || base.goal };
  }
  return out.filter(Boolean);
}
