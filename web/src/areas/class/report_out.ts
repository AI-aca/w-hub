// 학생 리포트를 종이로 내보내기: 고른 학생 · 반 전체 · 보기 창의 [인쇄] · [PDF로 저장](repJob)과 리포트 전체 인쇄(printAll). 종이 한 장의 모양은 report.ts · report_paper.ts
import type { TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, toast } from "../../shared/ui/ui";
import { type PaperJob, printJob, printPapers } from "../../shared/ui/paper";
import type { App } from "../../shell/app";
import { freshNames, type Kept, outReady } from "./out_ready";
import { askRatio } from "./ratio_bad";
import { extraLate, extraFresh, extraWhy, madeSheets } from "./report_extra";
import type { RSet } from "./report_make";
import { hasK, type Rep, repClass, type Resp } from "./report_paper";
import { dupName, S } from "./state";

/** 학생 하나의 종이 */
export type Draw = (app: App, r: Rep, cname: string, d: Resp) => TemplateResult;
/** 지금 반의 리포트: 받아 둔 것 · 앞것인지 · 아직 그 반을 보고 있는지 */
export interface Now { kept: Kept & { data: Resp | null }; stale: () => boolean; here: () => boolean; /** 지금 반 이름(새로 받은 뒤에 부름) */ cname: () => string; draw: Draw }

/** 고른 학생 리포트 종이(한 학생 3쪽)들. [인쇄]와 [PDF로 저장]이 같은 종이 · 같은 이름을 쓴다. 적어 둔 실행 계획을 받지 못했으면 내보내지 않는다 */
export async function repJob(app: App, x: Now, ids: string[], what: "인쇄" | "저장"): Promise<(PaperJob & { name: string }) | null> {
  const term = S.termId;
  if (!(await outReady(what, x.here, x.kept, x.stale))) return null;
  const d = x.kept.data, reps = ids.flatMap((id) => d?.reports.find((r) => r.student_id === id) ?? []);
  const cname = x.cname();
  if (!d || !reps.length) { toast(`${what === "인쇄" ? "인쇄" : "저장"}할 리포트가 없습니다.`, "bad"); return null; }
  extraLate(app, d.k);
  if (hasK(d) && !(await extraFresh(app, d.k, term))) { toast(extraWhy(term, what), "bad"); return null; }
  if (!(await askRatio([{ reports: reps, bad: d.bad_rounds }], what))) return null;
  return { t: madeSheets(reps.map((r) => x.draw(app, r, cname, d))),
    name: `[학습 성취 분석 리포트] ${reps.length === 1 ? `${dupName(reps[0])}(${repClass(reps[0], cname)})` : `${cname} ${reps.length}명`}` };
}
export const printReps = async (app: App, x: Now, ids: string[]): Promise<void> => { const j = await repJob(app, x, ids, "인쇄"); if (j) await printJob(j); };

/** 이 리포트의 모든 반을 한 번에 인쇄(반 차례대로, 학생마다 새 쪽) */
export const ALL = { busy: false };
export async function printAll(app: App, s: RSet, draw: Draw): Promise<void> {
  if (ALL.busy) return;
  ALL.busy = true; app.redraw();
  const term = S.termId;
  try {
    if (!(await outReady("인쇄", () => S.termId === term))) return;
    // 반 목록과 이름도 새로: 열어 둔 것으로 돌면 그사이 다른 분이 범위 · 대상을 바꿔 저장해 새로 든 반이 빠지고, 바꾼 반 이름이 옛 이름으로 나갔다
    const ds: [Resp, string][] = [], [now] = await Promise.all([api<{ sets: RSet[] }>("reportSets", { term_id: s.term_id }), freshNames()]), set = now.sets.find((x) => x.term_id === s.term_id && x.no === s.no);
    if (!set) { toast("이 리포트는 그사이 삭제되어 인쇄하지 않았습니다.", "bad"); return; }
    for (const c of set.classes) ds.push([await api<Resp>("reportData", { term_id: s.term_id, class_id: c.id, k: s.no }), c.name]);
    extraLate(app, s.no);
    if (!(await extraFresh(app, s.no, s.term_id))) { toast(extraWhy(s.term_id, "인쇄"), "bad"); return; }
    const n = ds.reduce((a, [d]) => a + d.reports.length, 0);
    if (!n) { toast("인쇄할 리포트가 없습니다.", "bad"); return; }
    const none = ds.reduce((a, [d]) => a + d.students.length, 0) - n; if (none) toast(`리포트가 없는 학생 ${none}명은 빼고 ${n}명을 인쇄합니다.`);
    if (!(await askRatio(ds.map(([d]) => ({ reports: d.reports, bad: d.bad_rounds }))))) return;
    await printPapers(madeSheets(ds.map(([d, cn]) => d.reports.map((r) => draw(app, r, cn, d)))), undefined, `[학습 성취 분석 리포트] ${set.name} ${n}명`);
  } catch (e) { toast(errMsg(e), "bad"); } finally { ALL.busy = false; app.redraw(); }
}
