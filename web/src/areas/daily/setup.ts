// 일일보고 › 일일보고 설정(관리)의 자료와 저장. 화면은 settings.ts.
// 서버: areas/daily/settings.ts dailySettingsGet · dailySettingsSave(진단비 기본 금액 · 비용 구분 목록 · 유형 안내 글, 설정 한 줄의 ver) ·
//       dailyBaselineSave/Delete(시작 기준값 · 학생수 보정, 줄마다 ver) · dailyMonthOpen(마감 풀기). 응답은 모두 설정 화면 전체.
// 저장 방식: 칸을 고치면 바로 저장(화면_기준 4-5). 저장 표시는 머리의 공용 saveState 하나.
//   실패하면 넣은 글을 칸에 그대로 두고 '저장 안 됨'(누르면 다시 보냄). 저장 중·실패가 남은 채 창을 닫으면 경고.
//   그사이 다른 분이 먼저 바꿨으면(ver) 덮지 않고 두 값을 보여 묻는다.
// 지난 날 숫자: 기준값을 넣거나 바꾸거나 지우면 그 날부터 다음 기준값 전날까지 모든 날·주·달의 학생수가 바뀐다 → 저장 전에 그 기간과 숫자를 보여 묻는다.
//   진단비 기본 금액·비용 구분·유형 안내 글은 앞으로 넣는 줄에만 쓰인다(이미 넣은 줄의 금액·구분은 그대로) — 화면에 그렇게 적는다.
import { api, ApiError } from "../../shared/core/api";
import type { SaveSt } from "../../shared/ui/save_state";
import { ask, errMsg, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { addDays, type Counts, type DayResp } from "./state";

export interface Base { id: number; day: string; regular: number; special: number; separate: number; total: number; memo: string; ver: number; updated_at: string; updated_by_name: string; first: boolean }
export interface Closed { month: string; closed_at: string; closed_by_name: string }
export interface Settings { diag_fee: number; expense_methods: string[]; type_help: string; ver: number }
export interface SetupResp { settings: Settings; baselines: Base[]; closed: Closed[]; today: string; conflict?: boolean; same?: boolean; id?: number }
export type SetKey = "diag_fee" | "expense_methods" | "type_help";
export type BaseVals = { day: string; regular: number; special: number; separate: number; memo: string };

export const SET_KO: Record<SetKey, string> = { diag_fee: "진단비 기본 금액", expense_methods: "비용 구분 목록", type_help: "유형 안내 글" };
export const ST = { ws: "", data: null as SetupResp | null, err: "", loading: false, sv: "" as SaveSt, svMsg: "" };
/** 쓰는 중이거나 저장하지 못한 글(칸 이름 → 글). 저장되면 지운다 — 실패해도 칸에 남는다 */
export const DV = new Map<string, string>();
let pend = 0;
let retry: (() => void) | null = null;
addEventListener("beforeunload", (e) => { if (pend || ST.sv === "failed") { e.preventDefault(); e.returnValue = ""; } });

export async function loadSetup(app: App): Promise<void> {
  if (ST.loading) return;
  ST.loading = true; ST.err = "";
  try { ST.data = await api<SetupResp>("dailySettingsGet", {}); ST.ws = app.ws; } catch (e) { ST.err = errMsg(e); }
  ST.loading = false;
  app.redraw();
}
export function resetSetup(ws: string): void { if (ST.ws !== ws) { ST.ws = ws; ST.data = null; ST.err = ""; ST.sv = ""; DV.clear(); retry = null; } }
export const setupRetry = (): void => { const f = retry; retry = null; f?.(); };

/** 서버에 보내는 일 하나. 실패하면 '저장 안 됨' + 다시 보내기, 성공하면 화면 자료를 응답으로 바꾼다 */
async function send(app: App, what: string, fn: () => Promise<SetupResp>, again: () => void): Promise<SetupResp | null> {
  pend++; ST.sv = "saving"; app.redraw();
  try {
    const r = await fn();
    if (!r.conflict) ST.data = r; // 일별·주별·월별은 화면을 옮겨 들어올 때 늘 새로 받으므로 바뀐 학생수가 바로 보인다
    if (pend === 1) { ST.sv = "saved"; ST.svMsg = ""; retry = null; }
    return r;
  } catch (e) {
    ST.sv = "failed"; ST.svMsg = `${what}: ${errMsg(e)}`; retry = again;
    // 고칠 수 없는 거절(400·409)은 글로 알리고, 끊김·서버 오류는 다시 보내기만
    toast(e instanceof ApiError && e.status >= 400 && e.status < 500 ? errMsg(e) : `${what}을(를) 저장하지 못했습니다. 연결을 확인하고 머리의 ‘저장 안 됨’을 누르세요.`, "bad");
    return null;
  } finally { pend--; app.redraw(); }
}

const showSet = (k: SetKey, v: unknown): string => k === "diag_fee" ? `${Number(v).toLocaleString()}원` : k === "expense_methods" ? (v as string[]).join(" · ") : String(v || "(비어 있음)");

/** 설정 칸 하나 저장. 그사이 다른 분이 설정을 바꿨으면 두 값을 보여 묻는다 */
export async function saveSetting(app: App, k: SetKey, v: number | string | string[], dk = k as string): Promise<void> {
  const go = async (): Promise<void> => {
    const r = await send(app, SET_KO[k], () => api<SetupResp>("dailySettingsSave", { ver: ST.data!.settings.ver, [k]: v }), () => void go());
    if (!r) return;
    if (!r.conflict) { DV.delete(dk); return; }
    const theirs = r.settings[k];
    ST.data = { ...ST.data!, settings: r.settings };
    if (JSON.stringify(theirs) === JSON.stringify(v)) { DV.delete(dk); return; }
    if (await ask("다른 분이 먼저 바꿨습니다", `${SET_KO[k]}을(를) 고치는 사이 다른 분이 설정을 먼저 바꿨습니다. 다른 분 값: ${showSet(k, theirs)} / 내 값: ${showSet(k, v)}. 내 값으로 바꿀까요?`, "내 값으로 바꾸기")) return go();
    DV.delete(dk); app.redraw();
  };
  await go();
}

// ---- 기준값 ----
const C3 = ["regular", "special", "separate"] as const;
const sum = (v: { regular: number; special: number; separate: number }) => v.regular + v.special + v.separate;
export const countsKo = (v: { regular: number; special: number; separate: number }) => `정규 ${v.regular} · 특강 ${v.special} · 별도 ${v.separate} (계 ${sum(v)})`;

/** 그 날부터 바뀌는 기간: 다음 기준값 전날까지, 없으면 오늘까지(그 뒤로도 이어짐) */
export function affected(from: string, skipId?: number): string {
  const next = (ST.data?.baselines ?? []).filter((b) => b.id !== skipId && b.day > from).map((b) => b.day).sort()[0];
  return next ? `${ymd(from)}부터 ${ymd(addDays(next, -1))}까지(${ymd(next)} 기준값부터는 그대로)` : `${ymd(from)}부터 오늘까지(앞으로 넣는 날도)`;
}

/** 그 날 끝 학생수를 지금 자료로 센 값(기준값보다 앞이거나 기준값이 없으면 null) */
export async function countAt(day: string): Promise<Counts | null> {
  const r = await api<DayResp>("dailyDay", { day });
  return r.report.cur;
}

/** 새 기준값(시작 기준값 또는 학생수 보정)을 넣는다. 묻는 것은 창(settings.ts)에서 이미 함 → 넣으면 true */
export async function addBase(app: App, v: BaseVals): Promise<boolean> {
  const r = await send(app, "기준값", () => api<SetupResp>("dailyBaselineSave", v), () => void addBase(app, v));
  if (!r) return false;
  toast(`${ymd(v.day)} 기준값을 넣었습니다. 그 날부터 학생수를 새로 셉니다.`, "ok");
  return true;
}

/** 있는 기준값의 칸 하나를 고친다. 날짜·숫자는 지난 날 학생수가 바뀌므로 먼저 묻는다(취소 → false, 칸은 원래 값으로) */
export async function editBase(app: App, b: Base, patch: Partial<BaseVals>): Promise<boolean> {
  const next: BaseVals = { day: b.day, regular: b.regular, special: b.special, separate: b.separate, memo: b.memo, ...patch };
  const numbers = next.day !== b.day || C3.some((k) => next[k] !== b[k]);
  if (numbers) {
    const from = next.day < b.day ? next.day : b.day;
    const what = next.day !== b.day ? `날짜 ${ymd(b.day)} → ${ymd(next.day)}` : `${countsKo(b)} → ${countsKo(next)}`;
    const msg = `${b.first ? "시작 기준값" : "학생수 보정"}(${what})을 바꾸면 ${affected(from, b.id)}의 모든 일별·주별·월별 학생수가 함께 바뀝니다. 넣은 줄은 그대로입니다. 바꿀까요?`;
    if (!(await ask("지난 날 학생수가 바뀝니다", msg, "바꾸기"))) return false;
  }
  const go = async (): Promise<boolean> => {
    const r = await send(app, "기준값", () => api<SetupResp>("dailyBaselineSave", { id: b.id, ver: b.ver, ...next }), () => void go());
    if (!r) return false;
    if (r.conflict) { ST.data = r; toast("그사이 다른 분이 이 기준값을 바꿨습니다. 새 값을 불러왔으니 확인한 뒤 다시 고치세요.", "bad"); return false; }
    return true;
  };
  return await go();
}

/** 학생수 보정 삭제(시작 기준값은 서버도 거절) */
export async function deleteBase(app: App, b: Base): Promise<void> {
  const msg = `${ymd(b.day)} 학생수 보정(${countsKo(b)})을 삭제합니다. 삭제하면 ${affected(b.day, b.id)}의 학생수를 앞 기준값부터 넣은 줄로 다시 셉니다. 바뀐 내역에 남으니 같은 값을 다시 넣어 되돌릴 수 있습니다. 삭제할까요?`;
  if (!(await ask("학생수 보정 삭제", msg, "삭제"))) return;
  const go = async (): Promise<void> => {
    const r = await send(app, "기준값 삭제", () => api<SetupResp>("dailyBaselineDelete", { id: b.id, ver: b.ver }), () => void go());
    if (r?.conflict) toast("그사이 다른 분이 이 기준값을 바꿨습니다. 새 값을 불러왔으니 확인한 뒤 다시 하세요.", "bad");
    else if (r) toast(`${ymd(b.day)} 학생수 보정을 삭제했습니다.`, "ok");
  };
  await go();
}

/** 마감 풀기(설정 화면의 마감한 달 목록에서) */
export async function openClosed(app: App, month: string, title: string): Promise<void> {
  if (!(await ask("마감 풀기", `${title} 마감을 풉니다. 풀면 입력 권한이 있는 분이 그 달 줄을 다시 고칠 수 있습니다. 다시 마감하려면 월별 보고의 ‘이 달 마감’을 누르세요. 풀까요?`, "마감 풀기"))) return;
  const r = await send(app, "마감 풀기", () => api<SetupResp>("dailyMonthOpen", { month: month.slice(0, 7) }), () => void openClosed(app, month, title));
  if (r) toast(`${title} 마감을 풀었습니다.`, "ok");
}
