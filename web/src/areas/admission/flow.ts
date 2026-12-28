// 입시 화면의 여러 건 차례로 돌리기 도구(일괄 올리기·진단 6-5, 합격 사례 올리기·추출 6-6 이 같이 씀). 원본 생기부분석 bulkPool·bulkRetry·stopFlow·uiAlert·sb 와 같은 규칙.
//   타이머는 공용 every·loopAlive 만 쓴다(화면 기준: 타이머는 shared/ui/ui.ts 한 곳).
import { html, nothing } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { ask, errMsg, every, hm, inBackground, loopAlive, openChoice } from "../../shared/ui/ui";
import type { Job } from "./state";
import { josa } from "../../shared/core/josa";

/** 다시 그리기(화면이 그릴 때마다 app.redraw 로 맞춘다) */
export const flow = { redraw: (): void => {} };
/** 기다리기(공용 every 한 번). 로그인 만료 등으로 공용 주기 작업이 모두 멈추면(stopLoops) 다음 그리기 때 풀어 준다 — 일괄 작업이 '진행 중'에 묶이지 않게 */
const SLEEPS = new Map<() => void, () => void>();
export const sleep = (ms: number) => new Promise<void>((r) => {
  const stop = every(ms, () => { SLEEPS.delete(stop); r(); return false; });
  SLEEPS.set(stop, r);
});
export function wakeStopped(): void { for (const [stop, r] of [...SLEEPS]) if (!loopAlive(stop)) { SLEEPS.delete(stop); r(); } }
export const fmtDur = (s: number) => (s > 0 ? (s >= 60 ? Math.floor(s / 60) + "분 " + (s % 60) + "초" : s + "초") : "");
export interface Timed { t0?: number; dur?: number }
export const elapsed = (o: Timed | undefined) => (o && o.t0 ? (o.dur || Math.round((Date.now() - o.t0) / 1000)) : 0);
export const tEnd = (o: Timed) => { if (o.t0 && !o.dur) o.dur = Math.max(1, Math.round((Date.now() - o.t0) / 1000)); };
export type LogLine = { t: string; msg: string; kind: "" | "o" | "x" | "w" };

/** 상태 표시(원본 sb·BM): 종류 → [모양, 글자, 단계] */
const CHIP: Record<string, string> = { wait: "chip", run: "chip info", done: "chip ok", fail: "chip bad", warn: "chip warn", skip: "chip" };
export const sb = (k: string, lab: string, step?: string) => html`<span class=${CHIP[k]}>${lab}</span>${step ? html` <span class="note">${step}</span>` : nothing}`;

export function addLog(to: LogLine[], msg: string, kind: LogLine["kind"] = ""): void { to.push({ t: hm(new Date()), msg, kind }); flow.redraw(); }

/** 네트워크·서버 오류만 두 번 더(8초 뒤, 원본 bulkRetry). 쉬운 말로 막힌 것(권한·이미 진행 중 등)은 바로 실패 */
export async function retry<T>(fn: () => Promise<T>, what: string, logs: LogLine[]): Promise<T> {
  for (let k = 0; ; k++) {
    try { return await fn(); } catch (e) {
      const soft = e instanceof ApiError && (e.status === 0 || e.status >= 500);
      if (!soft || k >= 2) throw e;
      addLog(logs, `${what} 재시도 ${k + 1}/2: ${errMsg(e)}`, "w"); await sleep(8000);
    }
  }
}
/** 작업이 끝날 때까지 3초마다 진행 확인(이 물음이 다음 단계를 연다). 진행 중 단계 글자를 onStep 으로 알린다.
 *  action = 생기부 작업(admJobGet) · 합격 사례 작업(admExJobGet) */
export async function waitJob(id: string, onStep: (j: Job) => void, action = "admJobGet", ws = ""): Promise<Job> {
  let bad = 0;
  for (;;) {
    let j: Job;
    // 진행 확인은 배경 요청: 화면을 그리며 이어 돌릴 때(쉬던 작업 이어 보기) 방금 누른 링크·단추의 요청으로 잡히면 작업 확인(저장 동작)이 그것을 다시 누름 막음으로 묶었다
    try { j = (await inBackground(() => api<{ job: Job }>(action, { ...(ws ? { ws } : {}), job_id: id }))).job; bad = 0; } catch (e) {
      if (++bad >= 4 || !(e instanceof ApiError && (e.status === 0 || e.status >= 500))) throw e;
      await sleep(3000); continue;
    }
    if (j.status === "done" || j.status === "failed" || j.status === "stopped") return j;
    onStep(j);
    await sleep(3000);
  }
}
/** n 개씩 차례로(원본 bulkPool). 중지되면 남은 것은 onSkip */
export async function pool<T>(list: T[], n: number, fn: (x: T) => Promise<void>, stopped: () => boolean, onSkip: (x: T) => void): Promise<void> {
  let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < list.length) { const it = list[k++]; if (stopped()) { onSkip(it); continue; } await fn(it); } }));
}
/** 알림 창(확인 하나, 원본 uiAlert) */
export function notice(title: string, msg: string): Promise<void> {
  return new Promise((res) => { openChoice(title, (close) => html`<div class="db" style="white-space:pre-line">${msg}</div>
    <div class="df"><button class="btn pri" @click=${() => { close(); res(); }}>확인</button></div>`, { leave: null }); });
}
export const logBox = (logs: LogLine[], name: string, title = "진행 로그") => html`<h3 style="margin:18px 0 6px;font-size:var(--fs-l)">${title}</h3>
  <div role="log" aria-label=${name} style="background:var(--bg);border:1px solid var(--line);color:var(--ink2);border-radius:10px;padding:10px 14px;height:170px;overflow:auto;font-size:var(--fs-s);line-height:1.8">
    ${logs.length ? logs.map((l) => html`<div style=${l.kind === "o" ? "color:var(--ok)" : l.kind === "x" ? "color:var(--bad);font-weight:600" : l.kind === "w" ? "color:var(--warn)" : ""}>${l.t} ${l.msg}</div>`)
      : html`<div class="note">아직 진행 내용이 없습니다.</div>`}</div>`;
/** 중지(원본 stopFlow): 진행 중인 건은 끝까지 마치고, 시작 전인 건은 건너뛴다 */
export async function stopFlow(what: string, a: { run: string[]; wait: number; done: number }, setFlag: () => void, logs: LogLine[]): Promise<void> {
  const names = a.run.slice(0, 6).join(", ") + (a.run.length > 6 ? " 외 " + (a.run.length - 6) + "건" : "");
  const msg = `${josa(what, "을")} 중지할까요? 지금 진행 중: ${a.run.length}건${a.run.length ? " (" + names + ")" : ""} · 시작 전: ${a.wait}건 · 이미 끝난 건: ${a.done}건. ` +
    "진행 중인 건은 끝까지 마치고 멈추기 때문에 최대 몇 분 걸릴 수 있습니다. 시작 전인 건은 건너뛰며, 건너뛴 건은 목록에 남아 나중에 다시 골라 진행할 수 있습니다. 목록은 초기화되지 않습니다.";
  if (!await ask("중지", msg, "중지하기")) return;
  setFlag();
  addLog(logs, `중지 요청 접수 — 진행 중인 ${a.run.length}건이 끝나면 멈춥니다`);
}
