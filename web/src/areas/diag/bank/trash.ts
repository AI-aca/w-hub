// 온라인 진단 › 시험지 하나의 되살리기(문항·묶음 = 관리, 시험지 비우기·학생 기록 비우기 = 관리)와 학생 기록 비우기 창(대조서 S-18 · 문항·묶음 되살리기).
//   되살리기 창은 시험지 창과 문항 관리 머리에서 연다. 되살리면 문항·묶음 목록과 시험지 목록(문항 수)을 바로 바꾼다.
//   학생 기록 비우기는 시험지 이름을 그대로 다시 적어야 단추가 켜진다. 열 때 비울 수(응시·입장 코드·쓰는 중인 코드)를 먼저 보여 준다.
//     창을 연 사이 학생이 시작 · 제출했으면 비우지 않고 지금 수를 알린 뒤 이름을 다시 적게 한다(틀378).
// 서버: bankTrash · bankTrashRestore · bankRecordsClear(dry 로 수만 세기).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../../shared/core/api";
import { table } from "../../../shared/ui/table";
import { busyFlag, errMsg, openDialog, savingLeave, toast, ymdhm } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { loadPapers, type Parts, S, setParts } from "./state";

interface TrashRow { id: number; kind: "question" | "bundle" | "clear" | "records"; label: string; deleted_at: string; deleted_by_name: string }
const KIND: Record<TrashRow["kind"], string> = { question: "문항", bundle: "묶음", clear: "시험지 비우기", records: "학생 기록" };
const ADMIN_ONLY = new Set(["clear", "records"]);
/** 학생 기록(비우기·되살리기)은 문제은행 관리에 더해 성적·온라인 진단 관리도(서버 bankRecordsClear · bankTrashRestore 와 같음) */
const recordsOk = (app: App) => can(app, "bank", "admin") && can(app, "scores_diag", "admin");
const DONE: Record<TrashRow["kind"], string> = { question: "문항을", bundle: "묶음을", clear: "비웠던 문항·묶음을", records: "응시 기록을" };

/** 되살리기 창 */
export function trashDialog(app: App, paperId: number, paperName: string): void {
  const admin = can(app, "bank", "admin"), recAdmin = recordsOk(app);
  let rows: TrashRow[] | null = null, err = "";
  const b = busyFlag();
  const load = async (redraw: () => void) => {
    try { rows = (await api<{ rows: TrashRow[] }>("bankTrash", { paper_id: paperId })).rows; err = ""; } catch (e) { err = errMsg(e); }
    redraw();
  };
  const restore = async (t: TrashRow, redraw: () => void) => {
    try {
      const r = await b.run(redraw, async () => api<Parts & { rows: TrashRow[]; same?: boolean; restored?: number }>("bankTrashRestore", { id: t.id }));
      if (!r) return;
      rows = r.rows;
      if (S.partsFor === paperId) setParts(paperId, r);
      toast(r.same ? "이미 되살린 항목입니다." : t.kind === "records" ? `응시 기록 ${r.restored ?? 0}건을 되살렸습니다.` : `${DONE[t.kind]} 되살렸습니다.`, r.same ? "" : "ok");
      void loadPapers(app);
      app.redraw();
    } catch (e) { toast(errMsg(e), "bad"); }
    redraw();
  };
  const h = openDialog(`되살리기 · ${paperName}`, (_close, redraw) => html`<div class="db" data-testid="diag-trash">
    <p class="note">삭제한 문항·묶음과 비운 내용을 원래 자리로 되돌립니다. 하나씩, 한 번만 되살릴 수 있습니다.${recAdmin ? nothing : admin ? " 학생 기록은 성적·온라인 진단 관리 권한도 있어야 되살릴 수 있습니다." : " 시험지 비우기·학생 기록은 관리 권한이 있어야 되살릴 수 있습니다."}</p>
    ${err ? html`<div class="diag-err" role="alert">${err}</div>` : nothing}
    ${rows ? table(rows, [
      { key: "kind", label: "종류", value: (t) => KIND[t.kind] },
      { key: "label", label: "내용", value: (t) => t.label, left: true },
      { key: "at", label: "삭제한 때", value: (t) => t.deleted_at, cell: (t) => html`${ymdhm(t.deleted_at)} <span class="note">${t.deleted_by_name}</span>` },
      { key: "act", label: "되살리기", value: () => null, cell: (t) => html`<button class="btn sm" data-testid="diag-trash-restore"
        ?disabled=${b.busy || (ADMIN_ONLY.has(t.kind) && !admin) || (t.kind === "records" && !recAdmin)} @click=${() => void restore(t, redraw)}>되살리기</button>` },
    ], { sort: "", desc: false }, { redraw, narrow: ["label", "act"], empty: "되살릴 것이 없습니다." }) : html`<div class="loading">불러오는 중…</div>`}
  </div>`, { leave: savingLeave(() => b.busy) });
  void load(h.redraw);
}

interface Count { attempts: number; sessions: number; live: number }
/** 창에서 본 수 → 지금 수(달라진 것만) */
function moved(a: Count, b: Count): string {
  const one = (what: string, x: number, y: number, unit: string) => x === y ? "" : `${what} ${x}${unit} → ${y}${unit}`;
  return [one("응시 기록", a.attempts, b.attempts, "건"), one("입장 코드", a.sessions, b.sessions, "개"), one("다시 쓸 수 없게 될 코드", a.live, b.live, "개")].filter(Boolean).join(" · ") || "수는 같지만 다른 기록입니다";
}
/** 학생 기록 비우기 창(문제은행 관리 + 성적·온라인 진단 관리) */
export function recordsDialog(app: App, paper: { id: number; name: string }): void {
  const sv = busyFlag();
  let typed = "", err = "", seen = "", n: Count | null = null;
  const h = openDialog("학생 기록 비우기", (close, redraw) => {
    const okName = typed.trim() === paper.name.trim();
    const run = async () => {
      err = "";
      try {
        const r = await sv.run(redraw, async () => api<{ attempts: number; same?: boolean; need_ack?: boolean; ask_now?: Count; seen?: string }>("bankRecordsClear", { id: paper.id, name: typed.trim(), seen }));
        if (!r) return;
        if (r.need_ack && r.ask_now && n) { // 못 본 기록은 비우지 않는다: 지금 수를 보이고 이름부터 다시
          err = `창을 연 사이 기록이 바뀌어 비우지 않았습니다. ${moved(n, r.ask_now)}. 확인하고 시험지 이름을 다시 적은 뒤 누르세요.`;
          n = r.ask_now; seen = r.seen ?? ""; typed = "";
          return redraw();
        }
        toast(r.same ? "비울 기록이 없습니다." : `응시 기록 ${r.attempts}건을 비웠습니다. ‘되살리기’에서 되돌릴 수 있습니다.`, r.same ? "" : "ok");
        app.redraw();
        close();
      } catch (e) { err = errMsg(e); redraw(); }
    };
    return html`<div class="db"><div class="form" data-testid="diag-records-clear">
      <div class="fld full"><p class="diag-lead">${n ? html`‘${paper.name}’의 응시 기록 <b>${n.attempts}건</b>과 입장 코드 <b>${n.sessions}개</b>를 목록에서 뺍니다.` : html`<span class="loading">세는 중…</span>`}</p></div>
      ${n?.live ? html`<div class="fld full diag-err"><b>아직 쓰지 않았거나 시험 중인 코드 ${n.live}개는 다시 쓸 수 없게 됩니다.</b></div>` : nothing}
      <div class="fld full note">성적표·통계·학급 평균에서도 빠집니다. 문항은 그대로이고, 이 시험지의 ‘되살리기’에서 응시 기록을 되돌릴 수 있습니다.</div>
      <label class="fld full"><span>확인하려면 시험지 이름을 그대로 적으세요</span>
        <input data-testid="diag-records-name" data-max="80" autocomplete="off" placeholder=${paper.name} .value=${live(typed)}
          @input=${(e: Event) => { typed = (e.target as HTMLInputElement).value; redraw(); }}></label>
      ${err ? html`<div class="fld full diag-err" role="alert">${err}</div>` : nothing}
    </div></div><div class="df"><div class="sp"></div><button class="btn" @click=${close}>취소</button>
      <button class="btn bad" data-testid="diag-records-go" ?disabled=${sv.busy || !okName || !n} @click=${() => void run()}>학생 기록 비우기</button></div>`;
  }, { leave: savingLeave(() => sv.busy), lock: () => sv.busy });
  void api<Count & { seen?: string }>("bankRecordsClear", { id: paper.id, dry: true })
    .then((r) => { n = r; seen = r.seen ?? ""; }, (e) => { toast(errMsg(e), "bad"); }).then(() => h.redraw());
}

/** 시험지 창 아래 줄에 붙는 단추(되살리기 · 학생 기록 비우기). go = 시험지 창을 닫고 다음 창을 여는 길(창 위에 보통 창을 열지 않음 — 화면 기준 '겹침') */
export function paperExtraButtons(app: App, p: { id: number; name: string }, busy: boolean, go: (open: () => void) => void): TemplateResult {
  const ed = can(app, "bank", "admin"), admin = recordsOk(app); // 되살리기도 문제은행 관리(Q-14 — 서버와 같음)
  return html`${ed ? html`<button class="btn" data-testid="diag-trash-open" ?disabled=${busy} @click=${() => go(() => trashDialog(app, p.id, p.name))}>되살리기</button>` : nothing}
    ${admin ? html`<button class="btn" data-testid="diag-records-open" ?disabled=${busy} @click=${() => go(() => recordsDialog(app, p))}>학생 기록 비우기</button>` : nothing}`;
}
