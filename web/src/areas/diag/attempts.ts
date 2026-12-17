// 온라인 진단 › 응시 기록(보기 = 성적·온라인 진단 보기, 고치기·삭제 = 편집). 원본 학생DB 시트 목록 · 학급 지정 · 삭제(표시만, 되살리기 가능).
//   시험지를 고르면 그 시험지만, 안 고르면 모든 시험지. 삭제한 기록은 성적표 모집단·통계·학급 평균에서 빠진다.
//   서버: diagAttempts · diagAttemptSave · diagAttemptDelete(supabase/functions/api/areas/diag/attempts.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { table, type Col, type TableState } from "../../shared/ui/table";
import { ask, busyFlag, errMsg, openDialog, savingLeave, toast, ymd, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { S } from "./bank/state";
import { type AttemptRow, gradeChip, paperChip, score, SOURCE_KO, STATUS_KO, waiting, ymdIn } from "./common";

type Resp = { rows: AttemptRow[]; conflict?: boolean };
const C = { ws: "", key: "", rows: null as AttemptRow[] | null, err: "", deleted: false };
const TS: TableState = { sort: "", desc: false };

async function load(app: App): Promise<void> {
  C.key = `${S.pid}|${C.deleted}`;
  try { C.rows = (await api<Resp>("diagAttempts", { ...(S.pid ? { paper_id: S.pid } : {}), deleted: C.deleted })).rows; C.err = ""; } catch (e) { C.err = errMsg(e); }
  app.redraw();
}
const CONFLICT = "그사이 다른 분이 이 기록을 고쳤습니다. 목록을 새로 불러왔으니 다시 해 주세요.";

export function attemptsMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, key: "", rows: null, err: "", deleted: false });
  if (C.key !== `${S.pid}|${C.deleted}`) { C.rows = null; void load(app); }
  const ed = can(app, "scores_diag", "editor");
  const rows = C.rows;
  const hd = head({
    title: "응시 기록", chips: html`${paperChip()}${rows ? html`<span class="chip">${rows.length}건</span>` : nothing}`,
    actions: html`${ed ? html`<button class="btn" aria-pressed=${C.deleted ? "true" : "false"} @click=${() => { C.deleted = !C.deleted; app.redraw(); }}>${C.deleted ? "삭제한 기록 접기" : "삭제한 기록 보기"}</button>` : nothing}
      <button class="btn" @click=${() => void load(app)}>새로 불러오기</button>`,
  });
  if (!rows) return withHead(hd, waiting(C.err, () => void load(app)));
  const cols: Col<AttemptRow>[] = [
    { key: "name", label: "이름", value: (r) => r.taker_name, left: true, cell: (r) => html`<b>${r.taker_name}</b>` },
    { key: "grade", label: "학년", value: (r) => r.grade_at ?? "" },
    { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
    ...(S.pid ? [] : [{ key: "paper", label: "시험지", value: (r: AttemptRow) => r.paper_title, left: true }]),
    { key: "date", label: "응시일", value: (r) => r.test_date, cell: (r) => ymd(r.test_date) || "-" },
    { key: "st", label: "상태", value: (r) => r.status, cell: (r) => html`${STATUS_KO[r.status] ?? r.status}${r.is_overtime ? html` <span class="chip warn">시간 넘김</span>` : nothing}` },
    { key: "src", label: "출처", value: (r) => SOURCE_KO[r.source] ?? r.source },
    { key: "score", label: "점수", value: (r) => r.total, num: true, cell: (r) => score(r.total, r.max) },
    { key: "gs", label: "채점", value: (r) => r.grade_status, cell: (r) => (r.status === "submitted" ? gradeChip(r.grade_status) : "-") },
    ...(C.deleted ? [{ key: "del", label: "삭제한 때", value: (r: AttemptRow) => r.deleted_at, cell: (r: AttemptRow) => ymdhm(r.deleted_at) }] : []),
  ];
  return withHead(hd, html`<div class="content diag">
    <div class="card"><div class="cb flush" data-testid="diag-attempts">${table(rows, cols, TS, { redraw: app.redraw, narrow: ["name", "score"], onRow: ed ? (r) => editDialog(app, r) : undefined,
      empty: C.deleted ? "삭제한 기록이 없습니다." : "아직 응시 기록이 없습니다." })}</div></div>
    ${ed && !C.deleted ? html`<p class="note">줄을 누르면 이름·학년·학급·응시일을 고치거나 기록을 삭제할 수 있습니다.</p>` : nothing}
  </div>`);
}

function editDialog(app: App, r: AttemptRow): void {
  const f = { taker_name: r.taker_name, grade: r.grade_at ?? "", class_name: r.class_name, test_date: ymdIn(r.test_date) };
  const sv = busyFlag();
  let err = "";
  const took = (x: Resp, msg: string, close: () => void) => {
    C.rows = x.rows; C.key = `${S.pid}|${C.deleted}`;
    if (S.pid) C.rows = x.rows.filter((y) => y.paper_id === S.pid);
    app.redraw();
    if (x.conflict) toast(CONFLICT, "bad"); else toast(msg, "ok");
    close();
  };
  const send = async (redraw: () => void, close: () => void, action: string, body: Record<string, unknown>, msg: string) => {
    err = "";
    try { const x = await sv.run(redraw, () => api<Resp>(action, body)); if (x) took(x, msg, close); }
    catch (e) { err = errMsg(e); redraw(); }
  };
  const gone = !!r.deleted_at;
  openDialog(gone ? "삭제한 응시 기록" : "응시 기록 고치기", (close, redraw) => html`<div class="db"><div class="form">
    <p class="fld full note">${r.paper_title} · ${STATUS_KO[r.status] ?? r.status} · 점수 ${score(r.total, r.max)}</p>
    <label class="fld"><span>이름</span><input data-testid="diag-att-name" maxlength="40" ?disabled=${gone} .value=${live(f.taker_name)} @input=${(e: Event) => { f.taker_name = (e.target as HTMLInputElement).value; redraw(); }}></label>
    <label class="fld"><span>학년</span><input maxlength="10" ?disabled=${gone} .value=${live(f.grade)} @input=${(e: Event) => { f.grade = (e.target as HTMLInputElement).value; }}></label>
    <label class="fld"><span>학급</span><input data-testid="diag-att-class" maxlength="40" ?disabled=${gone} .value=${live(f.class_name)} @input=${(e: Event) => { f.class_name = (e.target as HTMLInputElement).value; }}></label>
    <label class="fld"><span>응시일</span><input type="date" ?disabled=${gone} .value=${live(f.test_date)} @input=${(e: Event) => { f.test_date = (e.target as HTMLInputElement).value; }}></label>
    ${err ? html`<div class="fld full diag-err" role="alert">${err}</div>` : nothing}
  </div></div><div class="df">
    ${gone ? html`<button class="btn" ?disabled=${sv.busy} @click=${() => send(redraw, close, "diagAttemptDelete", { id: r.id, ver: r.ver, restore: true }, "되살렸습니다.")}>되살리기</button>`
      : html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => {
        if (await ask("응시 기록 삭제", `${r.taker_name} 학생의 응시 기록을 삭제할까요? 성적표 모집단·통계·학급 평균에서 빠집니다. ‘삭제한 기록 보기’에서 되살릴 수 있습니다.`, "삭제")) {
          await send(redraw, close, "diagAttemptDelete", { id: r.id, ver: r.ver }, "삭제했습니다.");
        }
      }}>삭제</button>`}
    <div class="sp"></div><button class="btn" @click=${close}>${gone ? "닫기" : "취소"}</button>
    ${gone ? nothing : html`<button class="btn pri" data-testid="diag-att-save" ?disabled=${sv.busy || !f.taker_name.trim()}
      @click=${() => send(redraw, close, "diagAttemptSave", { id: r.id, ver: r.ver, values: { taker_name: f.taker_name.trim(), grade: f.grade.trim(), class_name: f.class_name.trim(), test_date: f.test_date } }, "저장했습니다.")}>저장</button>`}
  </div>`, { leave: savingLeave(() => sv.busy) });
}
