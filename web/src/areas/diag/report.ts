// 온라인 진단 › 성적표(성적·온라인 진단 보기): 제출한 응시 목록(연도·학년으로 거름) → 줄을 누르면 출력물 보기 창(앞·뒤 학생 · 인쇄 · PDF).
//   연도·학년·최근 1개월 고르기(원본 onReportYearChange 8216 · onReportGradeChange 8242 · chk-report-recent-1m 8118 — 처음 켜짐)는 목록만 거른다.
//   백분위·전체 평균은 늘 이 시험지를 본 전체 학생 기준(원본과 같음). 날짜는 응시일(없으면 제출 시각을 한국 날짜로).
//   종이 = report_sheet.ts, 종이 아래(평균 보이기·인쇄 모양·등록 학급·코멘트) = report_below.ts.
//   인쇄(원본 printReport 9572): 세로·가로 · 고치던 코멘트가 있거나 종합 코멘트가 없으면 먼저 묻는다.
//   서버: diagReport · diagCommentSave · diagCommentAi · diagAttemptSave(supabase/functions/api/areas/diag/report.ts·comments.ts·attempts.ts).
import { html, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { normGrade } from "../../shared/core/diag_calc";
import { printPapers } from "../../shared/ui/paper";
import { openViewer, type ViewerSpec } from "../../shared/ui/paper_viewer";
import { ask } from "../../shared/ui/dialog";
import { sortRows, table, type Col, type TableState } from "../../shared/ui/table";
import { errMsg, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { href, withQ } from "../../shared/core/route";
import { S } from "./bank/state";
import { type AttemptRow, gradeChip, paperChip, pickFirst, score, waiting } from "./common";
import { below, clearBelow, commentDirty, hooks, R } from "./report_below";
import { commentOf, type Rep, sheet, V } from "./report_sheet";

const C = { ws: "", pid: -1, rows: null as AttemptRow[] | null, err: "", year: "", grade: "", recent: true, cols: [] as Col<AttemptRow>[] };
const TS: TableState = { sort: "", desc: false };
const SEOUL = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" });
/** 한국 날짜 'YYYY-MM-DD': 응시일(날짜 글자) 그대로, 없으면 제출 시각을 한국 시각으로(1월 1일 0~9시 제출이 앞 해로 잡히지 않게) */
const dayOf = (r: AttemptRow): string => {
  if (r.test_date && /^\d{4}-\d{2}-\d{2}/.test(r.test_date)) return r.test_date.slice(0, 10);
  const d = r.submitted_at ? new Date(r.submitted_at) : null;
  return d && !Number.isNaN(d.getTime()) ? SEOUL.format(d) : "";
};
const yearOf = (r: AttemptRow) => dayOf(r).slice(0, 4);
/** 응시일이 한 달 안(원본: 오늘에서 달을 하나 뺀 날 이후, 날짜가 없으면 뺌) */
const recent = (r: AttemptRow): boolean => {
  const d = dayOf(r), ago = new Date();
  ago.setMonth(ago.getMonth() - 1);
  return !!d && d >= SEOUL.format(ago);
};

async function load(app: App): Promise<void> {
  C.pid = S.pid;
  try { C.rows = (await api<{ rows: AttemptRow[] }>("diagAttempts", { paper_id: S.pid })).rows.filter((r) => r.status === "submitted"); C.err = ""; } catch (e) { C.err = errMsg(e); }
  app.redraw();
}

/** 연도·학년으로 거른 줄 */
const shownRows = (): AttemptRow[] => (C.rows ?? []).filter((r) => (!C.recent || recent(r)) && (!C.year || yearOf(r) === C.year) && (!C.grade || normGrade(r.grade_at) === C.grade));

function filters(app: App, rows: AttemptRow[]): TemplateResult {
  const years = [...new Set(rows.map(yearOf).filter((y) => /^\d{4}$/.test(y)))].sort((a, b) => b.localeCompare(a));
  const grades = [...new Set(rows.filter((r) => !C.year || yearOf(r) === C.year).map((r) => normGrade(r.grade_at)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  const sel = (label: string, v: string, opts: [string, string][], set: (v: string) => void) => html`<label class="diag-inline"><span class="cf-l">${label}</span>
    <select class="sel" aria-label=${label} .value=${live(v)} @change=${(e: Event) => { set((e.target as HTMLSelectElement).value); app.redraw(); }}>
      <option value="">전체</option>${opts.map(([k, t]) => html`<option value=${k} ?selected=${k === v}>${t}</option>`)}</select></label>`;
  return html`<div class="diag-row" data-testid="diag-report-filter">
    ${sel("응시 연도", C.year, years.map((y) => [y, `${y}년`]), (v) => { C.year = v; if (C.grade && !rows.some((r) => (!v || yearOf(r) === v) && normGrade(r.grade_at) === C.grade)) C.grade = ""; })}
    ${sel("학년", C.grade, grades.map((g) => [g, /^\d+$/.test(g) ? `${g}학년` : g]), (v) => { C.grade = v; })}
    <label class="diag-inline"><input type="checkbox" data-testid="diag-report-recent" .checked=${live(C.recent)} @change=${(e: Event) => { C.recent = (e.target as HTMLInputElement).checked; app.redraw(); }}>최근 1개월만</label>
    <span class="note">고르기는 목록만 거릅니다. 백분위·전체 평균은 이 시험지를 본 전체 학생 기준입니다.</span></div>`;
}

export function reportMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, pid: -1, rows: null, err: "", year: "", grade: "", recent: true });
  if (!S.pid) return withHead(head({ title: "성적표" }), pickFirst("이 시험지의 성적표", app.ws));
  if (C.pid !== S.pid) { C.rows = null; C.year = ""; C.grade = ""; void load(app); }
  const all = C.rows;
  const rows = shownRows();
  const hd = head({ title: "성적표", chips: html`${paperChip()}${all ? html`<span class="chip">${rows.length === all.length ? `${all.length}명` : `${rows.length} / ${all.length}명`}</span>` : ""}`,
    actions: html`<button class="btn" @click=${() => void load(app)}>새로 불러오기</button>` });
  if (!all) return withHead(hd, waiting(C.err, () => void load(app)));
  const cols: Col<AttemptRow>[] = [
    { key: "name", label: "이름", value: (r) => r.taker_name, left: true, cell: (r) => html`<b>${r.taker_name}</b>` },
    { key: "grade", label: "학년", value: (r) => r.grade_at ?? "" },
    { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
    { key: "date", label: "응시일", value: (r) => r.test_date, cell: (r) => ymd(r.test_date) || "-" },
    { key: "score", label: "점수", value: (r) => r.total, num: true, cell: (r) => score(r.total, r.max) },
    { key: "gs", label: "채점", value: (r) => r.grade_status, cell: (r) => gradeChip(r.grade_status) },
    { key: "go", label: "성적표", value: () => null, cell: (r) => html`<button class="btn sm pv-open" @click=${(e: Event) => { e.stopPropagation(); open(app, r.id); }}>보기</button>` },
  ];
  C.cols = cols; // 보기 창의 앞·뒤 학생 = 표에 보이는 차례(고른 정렬·거름 그대로)
  return withHead(hd, html`<div class="content diag">${filters(app, all)}<div class="card"><div class="cb flush" data-testid="diag-report-list">${table(rows, cols, TS,
    { redraw: app.redraw, narrow: ["name", "go"], onRow: (r) => open(app, r.id), empty: all.length ? `고른 조건에 맞는 응시가 없습니다.${C.recent ? " ‘최근 1개월만’을 끄면 지난 응시도 보입니다." : ""}` : "아직 제출한 응시가 없습니다." })}</div></div></div>`);
}

async function fetchRep(key: string): Promise<Rep> {
  const cls = R.cls.get(key);
  const r = await api<Rep>("diagReport", { attempt_id: Number(key), ...(cls != null ? { cls } : {}), lowest: V.lowest });
  R.cache.set(key, r);
  return r;
}

function open(app: App, id: number): void {
  hooks.classSaved = (aid, cls, ver) => { const x = C.rows?.find((r) => r.id === aid); if (x) { x.class_name = cls; x.ver = ver; } app.redraw(); }; // 창 뒤 목록 줄도 바로
  const list = () => sortRows(shownRows(), C.cols, TS).map((r) => ({ key: String(r.id), label: `${r.taker_name}${r.class_name ? ` (${r.class_name})` : ""}` }));
  const print = async (key: string) => {
    const r = R.cache.get(key);
    if (!r) return;
    if (commentDirty() && !(await ask("인쇄", "저장하지 않고 고치던 코멘트가 있습니다. 저장한 글로 인쇄할까요?", "인쇄"))) return;
    if (!commentOf(r, "overall")?.body && !(await ask("인쇄", "종합 코멘트가 아직 없습니다. 코멘트 없이 인쇄할까요?", "인쇄"))) return;
    return printPapers(() => sheet(app, r), undefined, `${r.attempt.taker_name} 성적표`);
  };
  const spec: ViewerSpec = {
    title: "진단 성적표", list, print,
    load: async (key) => { const r = await fetchRep(key); spec.width = V.land ? 1123 : 794; return sheet(app, r); },
    pdf: (key) => { toast("인쇄 창이 열리면 대상(프린터)에서 ‘PDF로 저장’을 고르세요."); return print(key); },
    edit: can(app, "scores_diag", "editor") ? (key) => { location.hash = withQ(href(app.ws, "diag", "grading"), { p: S.pid, a: key }); } : undefined, // 그 학생 채점 창까지
    below: (key) => below(app, key), dirty: commentDirty, moved: clearBelow, onClose: clearBelow,
    width: V.land ? 1123 : 794,
  };
  openViewer(spec, String(id));
}
