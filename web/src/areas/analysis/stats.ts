// 기출 분석 › 출제 통계(V-06, 조건은 위 공용 조건 줄 한 곳) · 기출 시험 목록(V-07, 공용 table.t, 범위는 조건 줄 A.listScope).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, saveCount } from "../../shared/core/api";
import { LEVEL_NAME, type StatsArgs, statsCharts, statsFileBase, statsImageView, type StatsResult } from "../../shared/core/paper_calc";
import { askTheme } from "../../shared/ui/image_save";
import { kpiGrid } from "../../shared/ui/kpi";
import { failHere } from "../../shared/ui/net";
import { table, type Col, type TableState } from "../../shared/ui/table";
import { errMsg, nw, toast, ymd } from "../../shared/ui/ui";
import { type App, wsName } from "../../shell/app";
import { paperSheet } from "../../shared/ui/paper";
import { openPaperOne } from "../../shared/ui/paper_one";
import { krFontCss } from "../../shared/core/font_kr";
import { A, centerName, codesOf, layoutOf, loadList, type PaperItem, schoolsOf, statsLevel } from "./state";
import { blankBox, blankLine } from "./blank";
import { statsChart, statsImage } from "./paper_view";
import { savePaperPng } from "./paper_export";
import { cameBack, newSeen } from "../../shell/fresh";

const ST = { key: "", f: null as null | StatsArgs, r: null as StatsResult | null, err: "", seq: 0, busy: false, at: 0 };

/** 다시 열면 새로 센다(그사이 넣은 문항) */
const SEEN = newSeen();
function ensure(app: App): StatsArgs {
  const key = `${A.center}|${A.subject}|${A.year}|${A.level}|${A.school}|${A.grade}|${A.sem}|${A.period}`;
  if (cameBack(SEEN) || ST.key !== key || !ST.f) {
    const lv = statsLevel(); // 조건 줄 학교급 칸에 보이는 값과 같은 규칙(보이는 학교 = 쓰는 학교 + 이 학년도 시험지가 있는 사용 안 함 학교 + 고른 학교)
    ST.key = key;
    ST.f = { year: A.year, level: lv, school_id: A.school || null, grade: A.grade || null, semester: A.sem || null, term: A.period || null };
    void load(app);
  } else if (ST.r && ST.at !== saveCount()) void load(app, true);
  return ST.f;
}
/** again = 읽기 시작한 뒤에 끝난 저장이 있어 한 번 더 읽음(문항 입력의 저장이 끝나기 전에 열면 옛 수가 그대로 남았다 — 틀69). 보이던 것은 두고 바꾼다 */
async function load(app: App, again = false): Promise<void> {
  const my = ++ST.seq, f = ST.f!;
  ST.at = saveCount();
  if (!again) { ST.r = null; ST.err = ""; }
  try {
    const r = await api<StatsResult>("anaStats", { center_id: A.center, subject: A.subject, school_year: f.year, level: f.level, school_id: f.school_id ?? "",
      grade: f.grade ?? "", semester: f.semester ?? "", term: f.term ?? "" });
    if (my === ST.seq) ST.r = r;
  } catch (e) { if (my === ST.seq && !again) ST.err = errMsg(e); }
  app.redraw();
}

async function saveImg(app: App): Promise<void> {
  const r = ST.r, f = ST.f!;
  if (!r || !r.total) { toast("이 조건에는 저장할 기록이 없습니다.", "bad"); return; }
  const t = await askTheme("출제 통계 이미지로 저장");
  if (!t) return;
  ST.busy = true; app.redraw();
  const school = f.school_id ? schoolsOf().find((s) => s.id === f.school_id)?.name ?? "" : "";
  const sv = statsImageView(r, f, layoutOf(), A.subject, school, centerName(), (k) => codesOf(k, A.subject, f.level));
  try {
    await savePaperPng(html`<div class="ana-paper">${statsImage(sv, r, f.year, A.subject, centerName())}</div>`, t, statsFileBase(f, school, centerName(), A.subject));
    toast("이미지를 저장했습니다.", "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { ST.busy = false; app.redraw(); }
}

/** [보기·인쇄](공용 틀, paper-rest-117): 저장 그림(흰 배경, rp-* 그대로)을 공용 종이 안에 담아 보기 창으로. 이미지 저장은 그대로(나란히) */
function openPaper(app: App): void {
  const r = ST.r, f = ST.f!;
  if (!r || !r.total) return;
  const school = f.school_id ? schoolsOf().find((s) => s.id === f.school_id)?.name ?? "" : "";
  const sv = statsImageView(r, f, layoutOf(), A.subject, school, centerName(), (k) => codesOf(k, A.subject, f.level));
  const info = [sv.title, centerName()].filter(Boolean).join(" · "); // 센터는 머리 사실 줄에 한 번(안쪽 머리·꼬리는 종이에서 뺌)
  const pages = () => paperSheet({ ws: app.ws, org: wsName(app), title: "출제 통계", info }, html`<div class="ana-paper light">${statsImage(sv, r, f.year, A.subject, centerName())}</div>`, { page: 1, pages: 1, cls: "ana-sheet flow" });
  openPaperOne({ title: "출제 통계", label: info, pages, file: statsFileBase(f, school, centerName(), A.subject), css: krFontCss });
}
/** 기록이 없어 꺼진 단추: 까닭은 본문 빈 상자에 글로도(WHY_ID) */
const WHY_ID = "ana-stats-why", none = (): boolean => !!ST.r && !ST.r.total;
/** 출제 통계 머리 보조 단추(보기·인쇄) */
export const statsPaperBtn = (app: App): TemplateResult => html`<button class="btn" ?disabled=${ST.busy || !ST.r?.total} title=${none() ? "기록이 없어 만들 것이 없습니다" : nothing} aria-describedby=${none() ? WHY_ID : nothing} @click=${() => openPaper(app)}>보기·인쇄</button>`;

/** 출제 통계 머리 주 단추(이미지로 저장) */
export function statsPrimary(app: App): TemplateResult | undefined {
  if (!A.subject) return undefined;
  ensure(app);
  return html`<button class="btn pri" ?disabled=${ST.busy || !ST.r?.total} title=${none() ? "기록이 없어 만들 것이 없습니다" : nothing} aria-describedby=${none() ? WHY_ID : nothing} @click=${() => void saveImg(app)}>이미지로 저장</button>`;
}

export function statsMain(app: App): TemplateResult {
  const f = ensure(app), r = ST.r;
  const charts = r ? statsCharts(r, layoutOf(), f.level, (k) => codesOf(k, A.subject, f.level)) : [];
  if (ST.err) return failHere(ST.err, () => { ST.err = ""; void load(app); });
  if (!r) return html`<div class="loading">불러오는 중…</div>`;
  return html`
    ${kpiGrid([
      { k: "시험 수", v: String(r.exams) },
      { k: "총 문항 수", v: String(r.total) },
      { k: `${centerName()} · ${f.year}학년도 · ${LEVEL_NAME(f.level)}`, v: A.subject },
    ])}
    ${r.total ? html`<div class="an-charts">${charts.map((c) => html`<div class="an-chart"><h4>${c.title}</h4>${statsChart(c.t, c.data, r.total)}</div>`)}</div>`
      : blankBox(app, noRecord(A.school, A.grade, A.sem ? `${A.sem}학기 ${A.period}` : ""), html`<p class="note full" id=${WHY_ID}>기록이 없어 만들 것이 없으므로 위의 저장 · 인쇄 단추는 꺼져 있습니다.</p>`)}`; // 기록이 없으면 그림 칸마다 같은 글을 되풀이하지 않고 한 번만
}

/** 기출 시험 목록: 공용 table.t, 범위는 조건 줄(A.listScope). 시험 칸 글을 누르면 문항이 있는 시험은 문항 리포트로, 없으면 문항 입력으로.
 *  문항 입력은 줄 끝 [문항 입력] 단추로 따로(찾기 시험 A14 · B04 — 정리본을 보려고 누른 줄이 입력 화면을 열었음) */
const LST: TableState = { sort: "updated_at", desc: true };
/** 줄 누르기는 학생 목록에만(총괄 결정 msg_cf40a2eaba08 1) — 시험 칸 글 링크가 그 시험을 연다 */
export type OpenTo = "report" | "input";
const listCols = (open: (p: PaperItem, to: OpenTo) => void): Col<PaperItem>[] => [
  { key: "school", label: "학교", left: true, value: (p) => p.school },
  { key: "grade", label: "학년", value: (p) => p.grade, cell: (p) => `${p.grade}학년` },
  { key: "exam", label: "시험", value: (p) => `${p.semester}학기 ${p.period}`, cell: (p) => html`<button class="lnk" title=${p.n ? "이 시험의 문항 리포트(정리본)" : "문항이 아직 없어 문항 입력으로"} @click=${() => open(p, p.n ? "report" : "input")}>${p.semester}학기 ${p.period}</button>` },
  { key: "n", label: "문항", value: (p) => p.n, num: true },
  { key: "comment", label: "총평", value: (p) => (p.has_comment ? "있음" : "-") },
  { key: "author", label: "작성자", value: (p) => p.author },
  { key: "updated_at", label: "마지막 저장", value: (p) => p.updated_at, cell: (p) => html`${nw(ymd(p.updated_at))}${p.by_name ? ` (${p.by_name})` : ""}` },
  { key: "go", label: "문항 입력", value: () => "", act: true, cell: (p) => html`<button class="btn sm" aria-label=${`${p.school} ${p.grade}학년 ${p.semester}학기 ${p.period} 문항 입력`} @click=${() => open(p, "input")}>문항 입력</button>` },
];

export function listMain(app: App, open: (p: PaperItem, to: OpenTo) => void): TemplateResult {
  const all = A.list;
  // 실패하면 '불러오는 중'으로 남지 않고 까닭과 [다시 시도](화면_기준 4-10)
  if (!all && A.err) return failHere(A.err, () => { A.err = ""; void loadList(app, true); app.redraw(); });
  if (!all) return html`<div class="loading">불러오는 중…</div>`;
  const scope = A.school ? A.listScope : "all";
  const rows = all.filter((p) => scope === "all" || (p.school_id === A.school && (scope === "school_all" || !A.grade || p.grade === A.grade)));
  return html`<div class="card"><div class="cb flush">${table(rows, listCols(open), LST, {
    redraw: () => app.redraw(),
    empty: html`<div class="blank-in">${blankLine(app, noRecord(scope === "all" ? 0 : A.school, scope === "school" ? A.grade : 0))}</div>`,
  })}</div></div>`;
}
/** 기록 없음 글: 거른 조건(학교 · 학년 · 시험)까지 적는다 — 고른 학교에만 없는데 센터 전체에 없는 것처럼 보이지 않게 */
function noRecord(school: number, grade: number, exam = ""): string {
  const sc = school ? schoolsOf().find((s) => s.id === school)?.name ?? "" : "";
  return `${[`${A.year}학년도`, centerName(), A.subject, sc, grade ? `${grade}학년` : "", exam].filter(Boolean).join(" ")} 기록이 없습니다.`;
}
