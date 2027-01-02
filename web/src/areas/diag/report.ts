// 온라인 진단 › 성적표(성적·온라인 진단 보기): 제출한 응시 목록(연도·학년으로 거름) → 줄을 누르면 출력물 보기 창(앞·뒤 학생 · 인쇄 · PDF).
//   연도·학년·최근 1개월 고르기(원본 onReportYearChange 8216 · onReportGradeChange 8242 · chk-report-recent-1m 8118 — 처음 켜짐)는 목록만 거른다.
//   백분위·전체 평균은 늘 이 시험지의 채점이 끝난 학생 기준(백분위는 0점을 빼고 셈 — 원본과 같음). 날짜는 응시일(없으면 제출 시각을 한국 날짜로).
//   종이 = report_sheet.ts, 종이 아래(평균 보이기·인쇄 모양·등록 학급·코멘트) = report_below.ts.
//   인쇄 · PDF 는 누를 때마다 성적표를 새로 받아 만든다(창을 열어 둔 사이 다른 분이 고친 점수 · 학급 · 코멘트가 앞 값으로 나가지 않게, 못 받으면 나가지 않고 알림).
//   인쇄(원본 printReport 9572): 세로·가로 · 등록 학급이 비었으면 알리고 학급 칸으로(인쇄 안 함) · 고치던 코멘트가 있거나 학습 TIP 이 없으면 먼저 묻는다.
//   서버: diagReport · diagCommentSave · diagCommentAi · diagAttemptSave(supabase/functions/api/areas/diag/report.ts·comments.ts·attempts.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { normGrade } from "../../shared/core/diag_calc";
import { printPapers } from "../../shared/ui/paper";
import { mySaves } from "../../shared/ui/cell_queue";
import { openViewer, reloadViewer, viewerKey, type ViewerSpec } from "../../shared/ui/paper_viewer";
import { ask } from "../../shared/ui/dialog";
import { sortRows, table, type Col, type TableState } from "../../shared/ui/table";
import { errMsg, nw, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { condBar, head, withHead } from "../../shell/layout";
import { href, withQ } from "../../shared/core/route";
import { S } from "./bank/state";
import { type AttemptRow, gradeChip, paperChip, pickFirst, score, waiting } from "./common";
import { diagRecent as recent, diagYear as yearOf, diagYears, recentOn } from "./dates";
import { enterNo, newest } from "./bank/fresh";
import { below, clearBelow, commentDirty, hooks, R } from "./report_below";
import { commentOf, type Rep, V, OVERALL_KO } from "./report_data";
import { fitPages, sheet } from "./report_sheet";

const C = { ws: "", pid: -1, rows: null as AttemptRow[] | null, more: false, err: "", year: "", grade: "", recent: true, mine: false, cols: [] as Col<AttemptRow>[], want: 0, at: 0 }, turn = newest();
const TS: TableState = { sort: "", desc: false };
// 응시 연도·최근 1개월 = 한국 날짜 기준 공용 규칙(dates.ts — 채점 관리·응시 기록과 같음)

async function load(app: App): Promise<void> {
  C.pid = S.pid; C.at = enterNo();
  const on = turn();
  try { const d = await api<{ rows: AttemptRow[]; more?: boolean }>("diagAttempts", { paper_id: S.pid }); if (!on()) return; C.more = !!d.more; C.rows = d.rows.filter((r) => r.status === "submitted"); C.err = ""; if (!C.mine) C.recent = recentOn(C.rows); } catch (e) { if (!on()) return; C.err = errMsg(e); }
  app.redraw();
}

/** 연도·학년으로 거른 줄 */
const shownRows = (): AttemptRow[] => (C.rows ?? []).filter((r) => (!C.recent || recent(r)) && (!C.year || yearOf(r) === C.year) && (!C.grade || normGrade(r.grade_at) === C.grade));

function filters(app: App, rows: AttemptRow[]): TemplateResult {
  const years = diagYears(rows);
  const grades = [...new Set(rows.filter((r) => !C.year || yearOf(r) === C.year).map((r) => normGrade(r.grade_at)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  const sel = (label: string, all: string, v: string, opts: [string, string][], set: (v: string) => void) => html`<label class="diag-inline"><span class="cf-l">${label}</span>
    <select class="sel" aria-label=${label} .value=${live(v)} @change=${(e: Event) => { set((e.target as HTMLSelectElement).value); app.redraw(); }}>
      <option value="">${all}</option>${opts.map(([k, t]) => html`<option value=${k} ?selected=${k === v}>${t}</option>`)}</select></label>`;
  return html`<div class="diag-row" data-testid="diag-report-filter">
    ${sel("응시 연도", "모든 해", C.year, years.map((y) => [y, `${y}년`]), (v) => { C.year = v; if (C.grade && !rows.some((r) => (!v || yearOf(r) === v) && normGrade(r.grade_at) === C.grade)) C.grade = ""; })}
    ${sel("학년", "모든 학년", C.grade, grades.map((g) => [g, /^\d+$/.test(g) ? `${g}학년` : g]), (v) => { C.grade = v; })}
    <label class="diag-inline"><input type="checkbox" data-testid="diag-report-recent" .checked=${live(C.recent)} @change=${(e: Event) => { C.recent = (e.target as HTMLInputElement).checked; C.mine = true; app.redraw(); }}>최근 1개월만</label></div>`;
}

export function reportMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, pid: -1, rows: null, err: "", year: "", grade: "", recent: true, mine: false });
  // 학생 화면 › 온라인 진단에서 온 주소(?p=<시험지>&a=<응시>): 목록을 받으면 그 응시의 성적표를 바로 연다('최근 1개월만'은 끔). a 는 처음 그릴 때만 주소에 있어 받아 둔다
  if (/^\d+$/.test(app.route.q.a ?? "")) C.want = Number(app.route.q.a);
  if (!S.pid) return withHead(head({ title: "성적표" }), pickFirst("이 시험지의 성적표", app));
  if (C.pid !== S.pid) { C.rows = null; C.year = ""; C.grade = ""; void load(app); } else if (C.at !== enterNo()) void load(app);
  const all = C.rows;
  const rows = shownRows();
  const hd = head({ title: "성적표", chips: html`${paperChip()}${all ? html`<span class="chip">${rows.length === all.length ? `${all.length}명` : `${rows.length} / ${all.length}명`}</span>` : ""}`,
    actions: html`<button class="btn" @click=${() => void load(app)}>다시 불러오기</button>`,
    // 거름은 공용 조건 줄 한 곳(항목 117)
    cond: all ? condBar(app, { summary: [C.year ? `${C.year}년` : "모든 해", C.grade || "모든 학년", C.recent ? "최근 1개월만" : ""].filter(Boolean).join(" · "), body: filters(app, all) }) : undefined });
  if (!all) return withHead(hd, waiting(C.err, () => void load(app)));
  const cols: Col<AttemptRow>[] = [
    { key: "name", label: "이름", value: (r) => r.taker_name, left: true, cell: (r) => html`<b>${r.taker_name}</b>` },
    { key: "grade", label: "학년", value: (r) => r.grade_at ?? "" },
    { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
    { key: "date", label: "응시일", value: (r) => r.test_date, cell: (r) => nw(ymd(r.test_date)) || "-" },
    { key: "score", label: "점수", value: (r) => r.total, num: true, high: true, cell: (r) => nw(score(r.total, r.max)) },
    { key: "gs", label: "채점", value: (r) => r.grade_status, cell: (r) => gradeChip(r.grade_status) },
    // 보기는 글 링크 꼴(항목 117 짜임 글 15 — 줄 누르기 없앰)
    { key: "go", label: "성적표", act: true, value: () => null, cell: (r) => html`<button class="lnk pv-open" aria-label=${`${r.taker_name} 성적표 보기`} @click=${() => open(app, r.id)}>보기</button>` },
  ];
  if (C.want) {
    const hit = all.find((r) => r.id === C.want);
    C.want = 0;
    if (hit) { Object.assign(C, { recent: false, mine: true, year: "", grade: "" }); queueMicrotask(() => { app.redraw(); open(app, hit.id); }); }
    else toast("그 응시를 찾을 수 없습니다. 삭제한 기록일 수 있습니다.", "bad");
  }
  C.cols = cols; // 보기 창의 앞·뒤 학생 = 표에 보이는 차례(고른 정렬·거름 그대로)
  return withHead(hd, html`<div class="content diag">${C.more ? html`<p class="note" role="status" data-testid="diag-report-more">이 시험지의 기록이 5,000건을 넘어 최근 5,000건 안에서만 보입니다. 이전 · 다음 학생 넘기기도 그 안에서 됩니다.</p>` : nothing}<div class="card"><div class="cb flush" data-testid="diag-report-list">${table(rows, cols, TS,
    { redraw: app.redraw, narrow: ["name", "go"], empty: all.length ? `고른 조건에 맞는 응시가 없습니다.${C.recent ? " ‘최근 1개월만’을 끄면 지난 응시도 보입니다." : ""}` : "아직 제출한 응시가 없습니다." })}</div></div>
    <p class="note">고르기는 목록만 거릅니다. 백분위·전체 평균은 이 시험지의 채점이 끝난 학생 모두가 기준입니다(백분위는 0점을 빼고 셈).</p></div>`);
}

/** 인쇄하려고 방금 받은 성적표: 창의 종이를 다시 그릴 때 또 받지 않고 이것으로 */
const got = new Map<string, Rep>();
type Way = "인쇄" | "PDF";
/** 할 때 · 하지 않음 */
const WAY: Record<Way, [string, string]> = { 인쇄: ["인쇄합니다", "인쇄하지"], PDF: ["PDF로 저장합니다", "저장하지"] };
/** 인쇄 · PDF 로 나갈 성적표: 가는 저장(코멘트 · 학급)을 기다리고 새로 받는다. 못 받았거나 그사이 다른 학생으로 옮겼으면 알리고 null */
async function freshRep(app: App, key: string, what: Way): Promise<Rep | null> {
  const [go, not] = WAY[what], no = (why: string): null => { toast(why, "bad", { away: true }); return null; };
  if (R.busy) { toast(`방금 고친 것을 저장한 뒤 ${go}.`); await mySaves(() => (R.busy ? 1 : 0)); }
  const was = JSON.stringify(R.cache.get(key));
  let r: Rep;
  try { r = await fetchRep(key); } catch (e) { return no(`새 값을 받지 못해 ${not} 않았습니다. 다시 눌러 주세요. ${errMsg(e)}`); }
  if (viewerKey() !== key) return no(`기다리는 사이 다른 학생으로 옮기거나 창을 닫아 ${not} 않았습니다. 다시 눌러 주세요.`);
  if (JSON.stringify(r) !== was) { // 창의 종이 · 창 위 이름 줄 · 뒤 목록도 나가는 것과 같게
    const { taker_name, class_name, total, max, grade_status, ver } = r.attempt, x = C.rows?.find((v) => String(v.id) === key);
    if (x) { Object.assign(x, { taker_name, class_name, total, max, grade_status, ver }); app.redraw(); }
    got.set(key, r);
    reloadViewer();
  }
  return r;
}
async function fetchRep(key: string): Promise<Rep> {
  const cls = R.cls.get(key);
  const r = await api<Rep>("diagReport", { attempt_id: Number(key), ...(cls != null ? { cls } : {}), lowest: V.lowest });
  R.cache.set(key, r);
  return r;
}

/** 등록 학급이 비어 있으면 알리고 학급 칸으로(원본 9587 ~ 9592 — 인쇄하지 않음). 종이의 '배정 반'은 저장한 학급이라, 고르기만 한 것도 저장해야 한다 */
function noClass(r: Rep): boolean {
  if (r.attempt.class_name) return false;
  const picked = R.cls.get(String(r.attempt.id)) ?? r.chosen, box = document.querySelector<HTMLElement>("[data-testid=diag-report-class]");
  toast(picked ? `학급이 아직 저장되지 않아 인쇄할 수 없습니다. ‘${picked}’ 옆 [학급 저장]을 누른 뒤 인쇄하세요.` : "학급이 비어 있어 인쇄할 수 없습니다. 학급을 고르고 [학급 저장]을 누른 뒤 인쇄하세요.", "bad");
  box?.scrollIntoView({ block: "center" });
  box?.focus();
  return true;
}

function open(app: App, id: number): void {
  hooks.classSaved = (aid, cls, ver) => { const x = C.rows?.find((r) => r.id === aid); if (x) { x.class_name = cls; x.ver = ver; } app.redraw(); }; // 창 뒤 목록 줄도 바로
  const list = () => sortRows(shownRows(), C.cols, TS).map((r) => ({ key: String(r.id), label: `${r.taker_name}${r.class_name ? ` (${r.class_name})` : ""}` }));
  const print = async (key: string, what: Way) => {
    const r = await freshRep(app, key, what);
    if (!r || noClass(r)) return;
    if (what === "PDF") toast("인쇄 창이 열리면 대상(프린터)에서 ‘PDF로 저장’을 고르세요.");
    if (commentDirty() && !(await ask("인쇄", "저장하지 않고 고치던 코멘트가 있습니다. 저장한 글로 인쇄할까요?", "인쇄"))) return;
    if (!commentOf(r, "overall")?.body && !(await ask("인쇄", `${OVERALL_KO} 글이 아직 없습니다. 이 글 없이 인쇄할까요?`, "인쇄"))) return;
    return printPapers(() => sheet(app, r), fitPages, `${r.attempt.taker_name} 성적표`);
  };
  const spec: ViewerSpec = {
    title: "진단 성적표", list, print: (key) => print(key, "인쇄"),
    load: async (key) => { const r = got.get(key) ?? await fetchRep(key); got.delete(key); spec.width = V.land ? 1123 : 794; return sheet(app, r); },
    pdf: (key) => print(key, "PDF"),
    edit: can(app, "scores_diag", "editor") ? (key) => { location.hash = withQ(href(app.ws, "diag", "grading"), { p: S.pid, a: key }); } : undefined, // 그 학생 채점 창까지
    below: (key) => below(app, key), dirty: () => commentDirty(true), moved: clearBelow, onClose: clearBelow,
    width: V.land ? 1123 : 794,
  };
  openViewer(spec, String(id));
}
