// 온라인 진단 › 응시 기록(보기 = 성적·온라인 진단 보기, 고치기·삭제 = 편집). 원본 학생DB 시트 목록 · 학급 지정 · 삭제(표시만, 되살리기 가능).
//   시험지를 고르면 그 시험지만, 안 고르면 모든 시험지. 삭제한 기록은 성적표 모집단·통계·학급 평균에서 빠진다.
//   거르기(원본 applyStudentDBFilters, S-14): 응시 연도(응시일, 없으면 제출·시작일) · 학년(학년 글자를 맞춰 봄 — '중2'='중2학년').
//   여럿 고르기(원본 전체 선택·선택 삭제, B-19·R-14): 줄 앞 칸으로 고르고 [고른 N건 삭제] — 원본과 달리 되살릴 수 있다('삭제한 기록 보기'에서 골라 [고른 N건 되살리기]).
//   고치기 창의 학년·학급은 등록 학급에서 고른다(classpick.ts, B-42).
//   서버: diagAttempts · diagAttemptSave · diagAttemptDelete(여럿은 items)(supabase/functions/api/areas/diag/attempts.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { normGrade } from "../../shared/core/diag_calc";
import { sortRows, table, type Col, type TableState } from "../../shared/ui/table";
import { ask, busyFlag, errMsg, openDialog, savingLeave, toast, ymd, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { S } from "./bank/state";
import { classesOf, classField, gradeField, loadClasses } from "./classpick";
import { type AttemptRow, gradeChip, paperChip, score, SOURCE_KO, STATUS_KO, waiting, ymdIn } from "./common";

type Resp = { rows: AttemptRow[]; conflict?: boolean; done?: number };
const C = { ws: "", key: "", rows: null as AttemptRow[] | null, err: "", deleted: false, year: "", grade: "", sel: new Set<number>() };
const TS: TableState = { sort: "", desc: false };
const bulk = busyFlag();
const MAX_BULK = 200;

async function load(app: App): Promise<void> {
  C.key = `${S.pid}|${C.deleted}`;
  try { C.rows = (await api<Resp>("diagAttempts", { ...(S.pid ? { paper_id: S.pid } : {}), deleted: C.deleted })).rows; C.err = ""; } catch (e) { C.err = errMsg(e); }
  C.sel.clear();
  app.redraw();
}
const CONFLICT = "그사이 다른 분이 이 기록을 고쳤습니다. 목록을 새로 불러왔으니 다시 해 주세요.";

/** 응시 연도(원본은 응시일의 해). 응시일이 없으면 제출·시작 시각을 이 브라우저 날짜로(UTC 앞 4자를 쓰면 1월 1일 새벽이 앞 해로 잡힘) */
const yearOf = (r: AttemptRow): string => {
  if (r.test_date) return String(r.test_date).slice(0, 4);
  const d = new Date(r.submitted_at ?? r.started_at ?? "");
  return isNaN(d.getTime()) ? "" : String(d.getFullYear());
};
/** 받은 목록을 이 화면 조건(고른 시험지)으로 */
const mineOf = (rows: AttemptRow[]): AttemptRow[] => (S.pid ? rows.filter((y) => y.paper_id === S.pid) : rows);

export function attemptsMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, key: "", rows: null, err: "", deleted: false, year: "", grade: "", sel: new Set<number>() });
  if (C.key !== `${S.pid}|${C.deleted}`) { C.rows = null; void load(app); }
  const ed = can(app, "scores_diag", "editor");
  if (ed) void loadClasses(app.ws, app.redraw);
  const all = C.rows;
  const years = [...new Set((all ?? []).map(yearOf).filter((y) => /^\d{4}$/.test(y)))].sort((a, b) => b.localeCompare(a));
  const grades = [...new Set((all ?? []).map((r) => normGrade(r.grade_at)).filter((g) => g))].sort((a, b) => a.localeCompare(b, "ko"));
  const rows = all ? all.filter((r) => (!C.year || yearOf(r) === C.year) && (!C.grade || normGrade(r.grade_at) === C.grade)) : null;
  const picked = rows ? rows.filter((r) => C.sel.has(r.id)) : [];
  const pick = (k: "year" | "grade", v: string) => { C[k] = v; C.sel.clear(); app.redraw(); };
  const hd = head({
    title: "응시 기록", chips: html`${paperChip()}${rows ? html`<span class="chip">${rows.length}건</span>` : nothing}`,
    actions: html`${ed ? html`<button class="btn" aria-pressed=${C.deleted ? "true" : "false"} @click=${() => { C.deleted = !C.deleted; app.redraw(); }}>${C.deleted ? "삭제한 기록 접기" : "삭제한 기록 보기"}</button>` : nothing}
      <button class="btn" @click=${() => void load(app)}>새로 불러오기</button>`,
    cond: html`<label class="cf"><span class="cf-l">응시 연도</span><select class="sel" data-testid="diag-att-year" @change=${(e: Event) => pick("year", (e.target as HTMLSelectElement).value)}>
        <option value="" ?selected=${!C.year}>모든 해</option>${years.map((y) => html`<option value=${y} ?selected=${y === C.year}>${y}년</option>`)}</select></label>
      <label class="cf"><span class="cf-l">학년</span><select class="sel" data-testid="diag-att-grade" @change=${(e: Event) => pick("grade", (e.target as HTMLSelectElement).value)}>
        <option value="" ?selected=${!C.grade}>모든 학년</option>${grades.map((g) => html`<option value=${g} ?selected=${g === C.grade}>${g}</option>`)}</select></label>`,
  });
  if (!rows) return withHead(hd, waiting(C.err, () => void load(app)));
  const cols: Col<AttemptRow>[] = [
    ...(ed ? [{ key: "pick", label: "고르기", value: (r: AttemptRow) => (C.sel.has(r.id) ? 0 : 1), cell: (r: AttemptRow) => html`<input type="checkbox" class="diag-pickcol" aria-label=${`${r.taker_name} 고르기`}
      data-testid="diag-att-pick" .checked=${live(C.sel.has(r.id))} @click=${(e: Event) => e.stopPropagation()} @keydown=${(e: Event) => e.stopPropagation()}
      @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) C.sel.add(r.id); else C.sel.delete(r.id); app.redraw(); }}>` }] : []),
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
  // 한 번에 보내는 기록은 200건까지(서버 diagAttemptDelete items 한도) — 모두 고르기도 위에서 200건만, 넘으면 까닭을 보임(검수 Rv277 낮음 3)
  const cap = Math.min(rows.length, MAX_BULK), allOn = rows.length > 0 && picked.length >= cap, over = picked.length > MAX_BULK;
  const bar = ed && rows.length ? html`<div class="diag-row" data-testid="diag-att-bar">
      <button class="btn sm" data-testid="diag-att-all" @click=${() => { if (allOn) C.sel.clear(); else sortRows(rows, cols, TS).slice(0, MAX_BULK).forEach((r) => C.sel.add(r.id)); app.redraw(); }}>${allOn ? "고르기 풀기" : rows.length > MAX_BULK ? `보이는 줄 위에서 ${MAX_BULK}건 고르기` : `보이는 ${rows.length}건 모두 고르기`}</button>
      ${picked.length ? html`<span class="note">${picked.length}건 고름</span>
        <button class=${C.deleted ? "btn sm" : "btn sm bad"} data-testid="diag-att-bulk" ?disabled=${bulk.busy || over} @click=${() => void bulkGo(app, picked)}>${C.deleted ? `고른 ${picked.length}건 되살리기` : `고른 ${picked.length}건 삭제`}</button>
        ${over ? html`<span class="note bad" role="status">한 번에 ${MAX_BULK}건까지 할 수 있습니다. 고른 것을 줄여 주세요.</span>` : nothing}` : nothing}</div>` : nothing;
  return withHead(hd, html`<div class="content diag">
    <div class="card">${bar ? html`<div class="ch">${bar}</div>` : nothing}<div class="cb flush" data-testid="diag-attempts">${table(rows, cols, TS, { redraw: app.redraw, narrow: ed ? ["pick", "name", "score"] : ["name", "score"], onRow: ed ? (r) => editDialog(app, r) : undefined,
      empty: all?.length ? "고른 연도·학년에 맞는 기록이 없습니다." : C.deleted ? "삭제한 기록이 없습니다." : "아직 응시 기록이 없습니다." })}</div></div>
    ${ed && !C.deleted ? html`<p class="note">줄을 누르면 이름·학년·학급·응시일을 고치거나 기록을 삭제할 수 있습니다. 여럿을 삭제하려면 줄 앞 칸을 고르세요.</p>` : nothing}
  </div>`);
}

/** 고른 기록 여럿 삭제·되살리기 — 모두 되거나 하나도 안 됨(그사이 바뀐 기록이 있으면 새 목록) */
async function bulkGo(app: App, picked: AttemptRow[]): Promise<void> {
  const restore = C.deleted, n = picked.length;
  const names = picked.slice(0, 10).map((r) => r.taker_name).join(", ") + (n > 10 ? ` 외 ${n - 10}명` : "");
  const ok = restore
    ? await ask("고른 기록 되살리기", `고른 ${n}건(${names})을 되살릴까요? 성적표 모집단·통계·학급 평균에 다시 들어갑니다.`, "되살리기")
    : await ask("고른 기록 삭제", `고른 ${n}건(${names})을 삭제할까요? 성적표 모집단·통계·학급 평균에서 빠집니다. ‘삭제한 기록 보기’에서 되살릴 수 있습니다.`, "삭제");
  if (!ok) return;
  try {
    const x = await bulk.run(app.redraw, () => api<Resp>("diagAttemptDelete", { items: picked.map((r) => ({ id: r.id, ver: r.ver })), restore }));
    if (!x) return;
    C.rows = mineOf(x.rows); C.key = `${S.pid}|${C.deleted}`; C.sel.clear();
    if (x.conflict) toast(CONFLICT, "bad"); else toast(restore ? `${x.done ?? n}건 되살렸습니다.` : `${x.done ?? n}건 삭제했습니다.`, "ok");
  } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
}

function editDialog(app: App, r: AttemptRow): void {
  const f = { taker_name: r.taker_name, grade: r.grade_at ?? "", class_name: r.class_name, test_date: ymdIn(r.test_date) };
  const sv = busyFlag();
  let err = "";
  const took = (x: Resp, msg: string, close: () => void) => {
    C.rows = mineOf(x.rows); C.key = `${S.pid}|${C.deleted}`; C.sel.clear();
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
    ${gone ? html`<p class="fld note">학년 ${f.grade || "-"} · 학급 ${f.class_name || "-"}</p>` : html`
      ${gradeField({ value: f.grade, testid: "diag-att-grade-in", onPick: (v) => { f.grade = v; if (f.class_name && !classesOf(v).some((c) => c.name === f.class_name)) f.class_name = ""; redraw(); } })}
      ${classField({ grade: f.grade, value: f.class_name, testid: "diag-att-class", onPick: (v) => { f.class_name = v; redraw(); } })}`}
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
