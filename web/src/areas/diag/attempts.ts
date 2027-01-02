// 온라인 진단 › 응시 기록(보기 = 성적·온라인 진단 보기, 고치기·삭제 = 편집). 원본 학생DB 시트 목록 · 학급 지정 · 삭제(표시만, 되살리기 가능).
//   시험지를 고르면 그 시험지만, 안 고르면 모든 시험지. 삭제한 기록은 성적표 모집단·통계·학급 평균에서 빠진다.
//   거르기(원본 applyStudentDBFilters, S-14): 응시 연도(응시일, 없으면 제출·시작일) · 학년(학년 글자를 맞춰 봄 — '중2'='중2학년').
//   여럿 고르기(원본 전체 선택·선택 삭제, B-19·R-14): 줄 앞 칸으로 고르고 [고른 N건 삭제] — 원본과 달리 되살릴 수 있다('삭제한 기록 보기'에서 골라 [고른 N건 되살리기]).
//   고치기 창의 학년·학급은 등록 학급에서 고른다(classpick.ts, B-42).
//   삭제한 기록: 한 번에 지운 것(여럿 삭제·문제은행의 학생 기록 비우기)은 묶음 한 줄 — 펼치면 낱낱, [묶음 되살리기] 또는 하나씩 [되살리기].
//     하나만 되살려도 남은 수가 줄고 그 응시의 입장 코드가 응시 관리에 다시 보인다. 학생 기록 비우기 묶음은 문제은행 관리 + 성적·온라인 진단 관리만.
//   서버: diagAttempts · diagAttemptSave · diagAttemptDelete(여럿은 items) · diagAttemptBatchRestore(supabase/functions/api/areas/diag/attempts.ts · lib/diag_delete.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { normGrade } from "../../shared/core/diag_calc";
import { refused } from "../../shared/ui/save_state";
import { sortRows, table, type Col, type TableState } from "../../shared/ui/table";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, busyFlag, errMsg, nw, openDialog, savingLeave, toast, ymd, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { condBar, head, withHead } from "../../shell/layout";
import { S } from "./bank/state";
import { classesOf, classField, gradeField, loadClasses } from "./classpick";
import { type AttemptRow, gradeChip, paperChip, score, SOURCE_KO, STATUS_KO, waiting, ymdIn } from "./common";
import { diagYear, diagYears } from "./dates";
import { cell3, enterNo, newest } from "./bank/fresh";
import { type LinkAsk, sendRename } from "./link_ask";
import { batchAsk } from "./reach";

interface Batch { id: number; kind: "attempts" | "records"; label: string; deleted_at: string; deleted_by_name: string; paper_id: number; paper_title: string; left: number; total: number; /** 이 묶음이 아직 숨겨 둔 입장 코드 수(학생 기록 비우기 묶음만) */ codes?: number }
type Resp = { rows: AttemptRow[]; /** 한 번에 주는 수를 넘어 더 오래된 기록이 빠짐 */ more?: boolean; batches?: Batch[]; conflict?: boolean; done?: number; restored?: number; same?: boolean; ask_link?: LinkAsk };
const C = { ws: "", key: "", rows: null as AttemptRow[] | null, more: false, batches: [] as Batch[], open: new Set<number>(), err: "", deleted: false, year: "", grade: "", sel: new Set<number>(), at: 0 }, turn = newest();
const TS: TableState = { sort: "", desc: false };
const bulk = busyFlag();
const MAX_BULK = 200;

/** 지금 보는 목록(시험지 · 삭제한 기록 보기) */
const keyNow = (): string => `${S.pid}|${C.deleted}`;
async function load(app: App): Promise<void> {
  C.key = keyNow(); C.at = enterNo();
  const on = turn();
  try { const x = await api<Resp>("diagAttempts", { ...(S.pid ? { paper_id: S.pid } : {}), deleted: C.deleted }); if (!on()) return; take(x); C.err = ""; } catch (e) { if (!on()) return; C.err = errMsg(e); }
  keepSel(); // 받는 사이 고른 줄은 남긴다
  app.redraw();
}
const keepSel = (): void => { C.sel = new Set((C.rows ?? []).filter((r) => C.sel.has(r.id)).map((r) => r.id)); };
const CONFLICT = "그사이 다른 분이 이 기록을 고쳤습니다. 목록을 다시 불러왔으니 다시 해 주세요.";

// 응시 연도 = 한국 날짜 기준 공용 규칙(dates.ts — 채점 관리·성적표와 같음)
/** 받은 목록을 이 화면 조건(고른 시험지)으로 */
const mineOf = (rows: AttemptRow[]): AttemptRow[] => (S.pid ? rows.filter((y) => y.paper_id === S.pid) : rows);
/** 서버 답(목록·묶음)을 받아 둠 */
function take(x: Resp): void {
  turn(); // 앞서 보낸 목록 답이 늦게 와도 이 목록을 덮지 않게
  C.rows = mineOf(x.rows);
  C.more = !!x.more;
  C.batches = (x.batches ?? []).filter((b) => !S.pid || b.paper_id === S.pid);
  C.key = keyNow();
}
/** 저장 답의 목록을 받는다. at = 누를 때의 keyNow() — 답을 기다리는 사이 다른 시험지 · 다른 보기로 옮겼으면 앞 화면의 목록이므로 버리고 지금 것을 다시 받는다.
 *  고른 것은 보낸 줄(ids)과 목록에서 없어진 줄만 푼다(기다리는 사이 고른 줄은 그대로) */
function got(app: App, x: Resp, at: string, ids: number[]): void {
  for (const id of ids) C.sel.delete(id);
  if (at === keyNow()) { take(x); keepSel(); } else void load(app);
}
/** 고쳐 저장한 기록이 지금 고른 해 · 학년에서 벗어나 표에 없으면 저장 알림 뒤에 붙이는 말(틀316 — 말없이 사라지면 저장이 안 된 줄 안다) */
function unseen(r: AttemptRow | undefined): string {
  const why = r ? [C.year && diagYear(r) !== C.year ? `${C.year}년` : "", C.grade && normGrade(r.grade_at) !== C.grade ? C.grade : ""].filter(Boolean) : [];
  return why.length ? ` 지금은 ${why.join(" · ")}만 보고 있어 표에 없습니다.` : "";
}
/** 학생 기록 비우기 묶음을 다룰 권한(서버 recordsAdmin 과 같음) */
const recordsOk = (app: App) => can(app, "bank", "admin") && can(app, "scores_diag", "admin");

export function attemptsMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, key: "", rows: null, more: false, batches: [], open: new Set<number>(), err: "", deleted: false, year: "", grade: "", sel: new Set<number>() });
  if (C.key !== keyNow()) { C.rows = null; C.sel.clear(); void load(app); } else if (C.at !== enterNo()) void load(app);
  const ed = can(app, "scores_diag", "editor");
  if (ed) void loadClasses(app.ws, app.redraw);
  const all = C.rows;
  // 고른 해 · 학년은 그 기록이 하나도 남지 않아도 목록에 둔다(빠지면 거름이 걸린 채 칸만 비어 보임)
  const years = [...new Set([...diagYears(all ?? []), ...(C.year ? [C.year] : [])])].sort((a, b) => b.localeCompare(a));
  const grades = [...new Set([...(all ?? []).map((r) => normGrade(r.grade_at)), C.grade].filter((g) => g))].sort((a, b) => a.localeCompare(b, "ko"));
  const fit = (r: AttemptRow) => (!C.year || diagYear(r) === C.year) && (!C.grade || normGrade(r.grade_at) === C.grade);
  // 삭제한 기록: 묶음에 든 줄은 묶음 카드에서(펼치면 낱낱), 표에는 하나씩 지운 줄만
  const rows = all ? all.filter((r) => fit(r) && !(C.deleted && r.batch != null && C.batches.some((b) => b.id === r.batch))) : null;
  const picked = rows ? rows.filter((r) => C.sel.has(r.id)) : [];
  const pick = (k: "year" | "grade", v: string) => { C[k] = v; C.sel.clear(); app.redraw(); };
  const hd = head({
    title: "응시 기록", chips: html`${paperChip()}${rows ? html`<span class="chip">${rows.length}건</span>` : nothing}`,
    actions: html`${ed ? html`<button class="btn" aria-pressed=${C.deleted ? "true" : "false"} @click=${() => { C.deleted = !C.deleted; app.redraw(); }}>${C.deleted ? "삭제한 기록 접기" : "삭제한 기록 보기"}</button>` : nothing}
      <button class="btn" @click=${() => void load(app)}>다시 불러오기</button>`,
    cond: condBar(app, { summary: [C.year ? `${C.year}년` : "모든 해", C.grade || "모든 학년"].join(" · "), body: html`<div class="diag-row"><label class="cf"><span class="cf-l">응시 연도</span><select class="sel" data-testid="diag-att-year" .value=${live(C.year)} @change=${(e: Event) => pick("year", (e.target as HTMLSelectElement).value)}>
        <option value="" ?selected=${!C.year}>모든 해</option>${years.map((y) => html`<option value=${y} ?selected=${y === C.year}>${y}년</option>`)}</select></label>
      <label class="cf"><span class="cf-l">학년</span><select class="sel" data-testid="diag-att-grade" .value=${live(C.grade)} @change=${(e: Event) => pick("grade", (e.target as HTMLSelectElement).value)}>
        <option value="" ?selected=${!C.grade}>모든 학년</option>${grades.map((g) => html`<option value=${g} ?selected=${g === C.grade}>${g}</option>`)}</select></label></div>` }),
  });
  if (!rows) return withHead(hd, waiting(C.err, () => void load(app)));
  // 고르기 칸 머리의 체크 하나로 모두 고르기·풀기(모의고사 성적표와 같은 꼴 — 총괄 msg_50e8bd75bd03). 한 번에 보내는 기록은 200건까지(서버 diagAttemptDelete items 한도) — 위에서 200건만, 넘으면 까닭을 보임(검수 Rv277 낮음 3)
  const cap = Math.min(rows.length, MAX_BULK), allOn = rows.length > 0 && picked.length >= cap, over = picked.length > MAX_BULK;
  const allBox = html`<input type="checkbox" class="diag-pickcol" data-testid="diag-att-all" aria-label=${rows.length > MAX_BULK ? `보이는 줄 위에서 ${MAX_BULK}건 고르기` : "모두 고르기"} .checked=${live(allOn)} ?disabled=${!rows.length}
    @change=${(e: Event) => { if (!(e.target as HTMLInputElement).checked) C.sel.clear(); else sortRows(rows, cols, TS).slice(0, MAX_BULK).forEach((r) => C.sel.add(r.id)); app.redraw(); }}>`;
  const cols: Col<AttemptRow>[] = [
    ...(ed ? [{ key: "pick", label: "고르기", head: allBox, value: (r: AttemptRow) => (C.sel.has(r.id) ? 0 : 1), cell: (r: AttemptRow) => html`<input type="checkbox" class="diag-pickcol" aria-label=${`${r.taker_name} 고르기`}
      data-testid="diag-att-pick" .checked=${live(C.sel.has(r.id))}
      @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) C.sel.add(r.id); else C.sel.delete(r.id); app.redraw(); }}>` }] : []),
    { key: "name", label: "이름", value: (r) => r.taker_name, left: true, cell: (r) => html`<b>${r.taker_name}</b>` },
    { key: "grade", label: "학년", value: (r) => r.grade_at ?? "" },
    { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
    ...(S.pid ? [] : [{ key: "paper", label: "시험지", value: (r: AttemptRow) => r.paper_title, left: true }]),
    { key: "date", label: "응시일", value: (r) => r.test_date, cell: (r) => nw(ymd(r.test_date)) || "-" },
    { key: "st", label: "상태", value: (r) => r.status, cell: (r) => html`<span class=${r.status === "submitted" ? "chip ok" : r.status === "in_progress" ? "chip warn" : "chip"}>${STATUS_KO[r.status] ?? r.status}</span>` },
    { key: "ot", label: "시간 넘김", value: (r) => (r.is_overtime ? 1 : null), cell: (r) => (r.is_overtime ? html`<span class="chip warn">넘김</span>` : "") },
    { key: "src", label: "출처", value: (r) => SOURCE_KO[r.source] ?? r.source },
    { key: "score", label: "점수", value: (r) => r.total, num: true, high: true, cell: (r) => nw(score(r.total, r.max)) },
    { key: "gs", label: "채점", value: (r) => r.grade_status, cell: (r) => (r.status === "submitted" ? gradeChip(r.grade_status) : "-") },
    ...(C.deleted ? [{ key: "del", label: "삭제한 때", value: (r: AttemptRow) => r.deleted_at, cell: (r: AttemptRow) => ymdhm(r.deleted_at) }] : []),
    // 줄 누르기 대신 칸 단추(항목 117 짜임 글 17)
    ...(ed ? [{ key: "edit", label: "고치기", act: true, value: () => null, cell: (r: AttemptRow) => html`<button class="btn sm" aria-label=${`${r.taker_name} 고치기`} @click=${() => editDialog(app, r)}>고치기</button>` }] : []),
  ];
  // 고른 줄이 있을 때만 카드 머리에 한꺼번에 하는 단추(없으면 머리 자체를 그리지 않음)
  const bar = ed && picked.length ? html`<div class="diag-row" data-testid="diag-att-bar">
      <span class="note">${picked.length}건 고름</span>
        <button class=${C.deleted ? "btn sm" : "btn sm bad"} data-testid="diag-att-bulk" ?disabled=${bulk.busy || over} @click=${() => void bulkGo(app, picked)}>${C.deleted ? `고른 ${picked.length}건 되살리기` : `고른 ${picked.length}건 삭제`}</button>
        ${over ? html`<span class="note bad" role="status">한 번에 ${MAX_BULK}건까지 할 수 있습니다. 고른 것을 줄여 주세요.</span>` : nothing}</div>` : null;
  return withHead(hd, html`<div class="content diag">
    ${C.more ? html`<p class="note" role="status" data-testid="diag-att-more">기록이 많아 최근 기록만 보입니다. 더 오래된 기록도 그대로 남아 있습니다.${S.pid ? "" : " 시험지를 고르면 그 시험지의 기록을 볼 수 있습니다."}</p>` : nothing}
    ${C.deleted && C.batches.length ? batchCard(app, (all ?? []).filter(fit)) : nothing}
    <div class="card">${bar ? html`<div class="ch">${bar}</div>` : nothing}<div class="cb flush" data-testid="diag-attempts">${table(rows, cols, TS, { redraw: app.redraw, narrow: ed ? ["pick", "name", "score", "edit"] : ["name", "score"],
      empty: all?.length ? "고른 연도·학년에 맞는 기록이 없습니다." : C.deleted ? "삭제한 기록이 없습니다." : "아직 응시 기록이 없습니다." })}</div></div>
    ${ed && !C.deleted ? html`<p class="note">[고치기]로 이름·학년·학급·응시일을 고치거나 기록을 삭제합니다. 여럿을 삭제하려면 줄 앞 칸을 고르세요.</p>` : nothing}
  </div>`);
}

/** 묶음 카드: 한 번에 지운 기록 묶음마다 한 줄(남은 수) · 펼치면 낱낱과 [되살리기] · [묶음 되살리기] */
function batchCard(app: App, rows: AttemptRow[]): TemplateResult {
  const rec = recordsOk(app);
  const one = async (r: AttemptRow) => {
    const at = keyNow();
    try {
      const x = await bulk.run(app.redraw, () => api<Resp>("diagAttemptDelete", { id: r.id, ver: r.ver, restore: true }));
      if (!x) return;
      got(app, x, at, [r.id]);
      if (x.conflict) toast(saidAs(CONFLICT), "bad"); else toast(`${r.taker_name} 학생의 기록을 되살렸습니다.`, "ok");
    } catch (e) { toast(errMsg(e), "bad"); }
    app.redraw();
  };
  const all = async (b: Batch) => {
    if (!(await ask("묶음 되살리기", batchAsk(b, !!C.year || !!C.grade), "되살리기"))) return;
    const at = keyNow();
    try {
      const x = await bulk.run(app.redraw, () => api<Resp>("diagAttemptBatchRestore", { id: b.id }));
      if (!x) return;
      got(app, x, at, []); C.open.delete(b.id);
      toast(x.same ? "이미 되살린 묶음입니다." : `${x.restored ?? 0}건 되살렸습니다.`, x.same ? "" : "ok");
    } catch (e) { toast(errMsg(e), "bad"); }
    app.redraw();
  };
  return html`<div class="card" data-testid="diag-att-batches"><div class="ch"><h3>한 번에 삭제한 묶음</h3></div><div class="cb">
    <ul class="diag-batches">${C.batches.map((b) => {
      const mine = rows.filter((r) => r.batch === b.id), open = C.open.has(b.id), ok = b.kind !== "records" || rec;
      return html`<li class="diag-batch" data-testid="diag-att-batch">
        <div class="diag-row">
          <button class="btn sm" data-testid="diag-att-batch-open" aria-expanded=${open ? "true" : "false"} @click=${() => { if (open) C.open.delete(b.id); else C.open.add(b.id); app.redraw(); }}>${open ? "접기" : "펼치기"}</button>
          <b>${b.label}</b><span class="chip" data-testid="diag-att-batch-left">남은 ${b.left}건${b.total && b.total !== b.left ? ` / ${b.total}건` : ""}${b.codes ? ` · 입장 코드 ${b.codes}개` : ""}</span>
          <span class="note">${S.pid ? "" : `${b.paper_title} · `}${ymdhm(b.deleted_at)} ${b.deleted_by_name}</span>
          <div class="sp"></div>
          <button class="btn sm" data-testid="diag-att-batch-restore" ?disabled=${bulk.busy || !ok} @click=${() => void all(b)}>묶음 되살리기</button>
        </div>
        ${ok ? nothing : html`<p class="note">학생 기록 비우기 묶음은 문제은행 관리와 성적·온라인 진단 관리 권한이 모두 있어야 되살릴 수 있습니다.</p>`}
        ${open ? html`<ul class="diag-batch-rows">${mine.length ? mine.map((r) => html`<li data-testid="diag-att-batch-row"><span><b>${r.taker_name}</b> · ${r.grade_at ?? "-"} · ${r.class_name || "-"} · ${score(r.total, r.max)}</span>
            <button class="btn sm" data-testid="diag-att-one-restore" ?disabled=${bulk.busy || !ok} @click=${() => void one(r)}>되살리기</button></li>`)
          : html`<li class="note">${b.left ? "고른 연도·학년에 맞는 기록이 없습니다." : "남은 응시 기록이 없습니다(입장 코드만 숨겨 둔 묶음)."}</li>`}</ul>` : nothing}
      </li>`;
    })}</ul></div></div>`;
}

/** 고른 기록 여럿 삭제·되살리기 — 모두 되거나 하나도 안 됨(그사이 바뀐 기록이 있으면 새 목록) */
async function bulkGo(app: App, picked: AttemptRow[]): Promise<void> {
  const restore = C.deleted, n = picked.length, at = keyNow();
  const names = picked.slice(0, 10).map((r) => r.taker_name).join(", ") + (n > 10 ? ` 외 ${n - 10}명` : "");
  const ok = restore
    ? await ask("고른 기록 되살리기", `고른 ${n}건(${names})을 되살릴까요? 성적표 모집단·통계·학급 평균에 다시 들어갑니다.`, "되살리기")
    : await ask("고른 기록 삭제", `고른 ${n}건(${names})을 삭제할까요? 성적표 모집단·통계·학급 평균에서 빠집니다. ‘삭제한 기록 보기’에서 되살릴 수 있습니다.`, "삭제");
  if (!ok) return;
  try {
    const x = await bulk.run(app.redraw, () => api<Resp>("diagAttemptDelete", { items: picked.map((r) => ({ id: r.id, ver: r.ver })), restore }));
    if (!x) return;
    got(app, x, at, picked.map((r) => r.id));
    if (x.conflict) toast(saidAs(CONFLICT), "bad"); else toast(restore ? `${x.done ?? n}건 되살렸습니다.` : `${x.done ?? n}건 삭제했습니다.`, "ok");
  } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
}

function editDialog(app: App, r: AttemptRow): void {
  const f = { taker_name: r.taker_name, grade: r.grade_at ?? "", class_name: r.class_name, test_date: ymdIn(r.test_date) };
  const sv = busyFlag(), from = keyNow();
  let err = "", at = r;
  /** 보냈는데 답을 못 받은 값들. 목록의 지금 줄이 그 가운데 하나와 같으면 내 앞 저장이 들어간 것이다 — 다른 분이 고쳤다고 하지 않고 그 판에서 이어 저장한다 */
  const unsure: string[] = [], sigOf = (n: string, g: string, c: string, d: string) => JSON.stringify([n.trim(), normGrade(g.trim()), c.trim(), d]);
  const mineNow = (x: Resp): boolean => {
    const now = x.rows.find((y) => y.id === r.id);
    if (!now || !unsure.includes(sigOf(now.taker_name, now.grade_at ?? "", now.class_name, ymdIn(now.test_date)))) return false;
    at = now;
    return true;
  };
  /** 그사이 다른 분이 고침: 창을 닫지 않고, 내가 고친 칸은 그대로 · 나머지는 새 값으로 바꿔 다시 저장할 수 있게(그 기록이 없어졌으면 false) */
  const again = (x: Resp): boolean => {
    got(app, x, from, [r.id]); app.redraw();
    const now = x.rows.find((y) => y.id === r.id);
    if (!now) return false;
    const lost: string[] = [], one = (k: keyof typeof f, a: string, b: string) => { f[k] = cell3(a, f[k], b, (m) => lost.push(m || "빈 칸")); };
    one("taker_name", at.taker_name, now.taker_name); one("grade", at.grade_at ?? "", now.grade_at ?? ""); one("class_name", at.class_name, now.class_name); one("test_date", ymdIn(at.test_date), ymdIn(now.test_date));
    at = now;
    err = `그사이 다른 분이 이 기록을 고쳐 저장하지 않았습니다. 새로 고친 값을 함께 보였으니 확인하고 다시 저장해 주세요.${lost.length ? ` 같은 칸을 둘 다 고쳐 새 값을 보인 것 — 내가 쓴 값: ${lost.join(", ")}` : ""}`;
    return true;
  };
  const took = (x: Resp, msg: string, close: () => void) => {
    got(app, x, from, [r.id]);
    app.redraw();
    if (x.conflict) toast(saidAs(CONFLICT), "bad"); else toast(msg + (gone ? "" : unseen(x.rows.find((y) => y.id === r.id))), "ok");
    close();
  };
  const send = async (redraw: () => void, close: () => void, action: string, body: Record<string, unknown>, msg: string) => {
    err = "";
    const edit = action === "diagAttemptSave", sig = sigOf(f.taker_name, f.grade, f.class_name, f.test_date);
    const put = (more?: Record<string, unknown>) => sv.run(redraw, () => api<Resp>(action, { ...body, ...more }));
    const go = () => (edit ? sendRename(f.taker_name.trim(), (link) => put({ link, ver: at.ver })) : put());
    try {
      let x = await go();
      if (edit && x?.conflict && mineNow(x)) x = await go();
      if (x?.conflict && edit && again(x)) redraw(); else if (x) took(x, msg, close);
    } catch (e) { if (edit && !refused(e)) unsure.push(sig); err = errMsg(e); redraw(); }
  };
  const gone = !!r.deleted_at;
  let rd: (() => void) | null = null;
  if (!gone) void loadClasses(app.ws, () => rd?.()); // 등록 학급을 받는 중에 열었으면 받은 뒤 창도 다시 그림
  openDialog(gone ? "삭제한 응시 기록" : "응시 기록 고치기", (close, redraw) => { rd = redraw; return html`<div class="db"><div class="form">
    <p class="fld full note">${r.paper_title} · ${STATUS_KO[r.status] ?? r.status} · 점수 ${score(r.total, r.max)}</p>
    <label class="fld"><span>이름</span><input data-testid="diag-att-name" data-max="40" ?disabled=${gone} .value=${live(f.taker_name)} @input=${(e: Event) => { f.taker_name = (e.target as HTMLInputElement).value; redraw(); }}></label>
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
      @click=${() => send(redraw, close, "diagAttemptSave", { id: r.id, ver: at.ver, values: { taker_name: f.taker_name.trim(), grade: f.grade.trim(), class_name: f.class_name.trim(), test_date: f.test_date } }, "저장했습니다.")}>저장</button>`}
  </div>`; }, { leave: savingLeave(() => sv.busy), lock: () => sv.busy });
}
