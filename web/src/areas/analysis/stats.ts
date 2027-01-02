// 기출 분석 › 출제 통계(V-06, 조건은 위 공용 조건 줄 한 곳) · 기출 시험 목록(V-07, 공용 table.t, 범위는 조건 줄 A.listScope).
import { html, type TemplateResult } from "lit-html";
import { api, saveCount } from "../../shared/core/api";
import { type StatsArgs, statsFileBase, statsImageView, type StatsResult } from "../../shared/core/paper_calc";
import { kpiGrid } from "../../shared/ui/kpi";
import { failHere } from "../../shared/ui/net";
import { table, type Col, type TableState } from "../../shared/ui/table";
import { errMsg, nw, ymd } from "../../shared/ui/ui";
import { type App, wsName } from "../../shell/app";
import { A, centerName, codesOf, layoutOf, loadList, type PaperItem, schoolsOf, statsLevel } from "./state";
import { blankBox, blankLine } from "./blank";
import { restT, statsKpis, statsPanels, statsPaper } from "./paper_view";
import { notFresh, outReady } from "./out_ready";
import { paperBtns, paperSet } from "./paper_export";
import { cameBack, newSeen } from "../../shell/fresh";

const ST = { key: "", f: null as null | StatsArgs, r: null as StatsResult | null, err: "", seq: 0, busy: false, at: 0 };

/** 다시 열면 새로 센다(그사이 넣은 문항) */
const SEEN = newSeen();
function ensure(app: App): StatsArgs {
  // 학년도를 바꾸면 시험지 목록이 조금 뒤에 와서 학교급이 바뀌기도 한다 — 묻는 열쇠에 보이는 학교급을 넣어 그때 다시 묻는다(전에는 "고등학교 전체"인데 숫자는 중학교 것이 남았다)
  const lv = statsLevel(), key = `${A.center}|${A.subject}|${A.year}|${lv}|${A.school}|${A.grade}|${A.sem}|${A.period}`; // lv = 조건 줄 학교급 칸에 보이는 값과 같은 규칙(보이는 학교 = 쓰는 학교 + 이 학년도 시험지가 있는 사용 안 함 학교 + 고른 학교)
  if (cameBack(SEEN) || ST.key !== key || !ST.f) {
    ST.key = key;
    ST.f = { year: A.year, level: lv, school_id: A.school || null, grade: A.grade || null, semester: A.sem || null, term: A.period || null };
    void load(app);
  } else if (ST.r && ST.at !== saveCount()) void load(app, true);
  return ST.f;
}
/** again = 읽기 시작한 뒤에 끝난 저장이 있어 한 번 더 읽음(문항 입력의 저장이 끝나기 전에 열면 옛 수가 그대로 남았다 — 틀69). 보이던 것은 두고 바꾼다 */
let last: Promise<string> = Promise.resolve("");
const load = (app: App, again = false): Promise<string> => (last = read(app, again));
/** 돌려줌 = 받지 못한 까닭(빈 글 = 받음). 뒤에 시작한 읽기가 있으면 그것의 답 */
async function read(app: App, again: boolean): Promise<string> {
  const my = ++ST.seq, f = ST.f!;
  ST.at = saveCount();
  if (!again) { ST.r = null; ST.err = ""; }
  try {
    const r = await api<StatsResult>("anaStats", { center_id: A.center, subject: A.subject, school_year: f.year, level: f.level, school_id: f.school_id ?? "",
      grade: f.grade ?? "", semester: f.semester ?? "", term: f.term ?? "" });
    if (my !== ST.seq) return last;
    ST.r = r;
  } catch (e) { if (my !== ST.seq) return last; if (!again) ST.err = errMsg(e); app.redraw(); return errMsg(e); }
  app.redraw(); return "";
}
/** 내보내기 바로 앞: 내 저장이 끝난 뒤의 수로 새로 센다(틀320). null = 그만둠 · 못 받음 · 그사이 조건을 바꿈 */
async function fresh(app: App, what: "보기" | "저장"): Promise<ReturnType<typeof paper> | null> {
  const key = ST.key;
  if (!await outReady(what, true) || ST.key !== key) return null;
  const why = await load(app, true);
  if (ST.key !== key || !ST.r) return null;
  if (why) { notFresh(what, why); return null; }
  return paper(app);
}

const school = (f: StatsArgs): string => (f.school_id ? schoolsOf().find((s) => s.id === f.school_id)?.name ?? "" : "");
const view = (r: StatsResult, f: StatsArgs) => statsImageView(r, f, layoutOf(), A.subject, school(f), centerName(), (k) => codesOf(k, A.subject, f.level));
/** 종이 한 벌(paper_export): [보기·인쇄] · [이미지로 저장]이 같은 것을 쓴다 */
function paper(app: App) {
  const r = ST.r!, f = ST.f!, sv = view(r, f), subject = A.subject, info = [sv.title, centerName()].filter(Boolean).join(" · ");
  return { title: "출제 통계", info, base: statsFileBase(f, school(f), centerName(), subject),
    sheets: () => paperSet({ ws: app.ws, org: wsName(app), title: "출제 통계", info }, (part) => statsPaper(sv, r, f.year, subject, part)) };
}
/** 기록이 없어 꺼진 단추: 까닭은 본문 빈 상자에 글로도(WHY_ID) */
const WHY_ID = "ana-stats-why", none = (): boolean => !!ST.r && !ST.r.total;
/** 출제 통계 머리 단추([보기·인쇄] · [이미지로 저장] — 문항 리포트와 같은 부품) */
export function statsActions(app: App): TemplateResult {
  ensure(app);
  return html`<span class="pbtns">${paperBtns(app, ST, (what) => fresh(app, what), none() ? "기록이 없어 만들 것이 없습니다" : "", WHY_ID, !ST.r?.total)}</span>`;
}

export function statsMain(app: App): TemplateResult {
  const f = ensure(app), r = ST.r;
  if (ST.err) return failHere(ST.err, () => { ST.err = ""; void load(app); });
  if (!r) return html`<div class="loading">불러오는 중…</div>`;
  const sv = view(r, f);
  return html`
    ${kpiGrid(statsKpis(sv, r).map(([k, v, u]) => ({ k, v: `${v}${u}` })))}
    ${r.total ? html`<div class="rs" data-testid="stats-charts">${statsPanels(sv, r)}${restT(sv.panels)}</div>`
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
  { key: "author", label: "작성자", value: (p) => p.author || null, cell: (p) => p.author || "-" },
  { key: "updated_at", label: "마지막 저장", value: (p) => p.updated_at, cell: (p) => nw(ymd(p.updated_at)) },
  { key: "by", label: "저장한 사람", value: (p) => p.by_name || null, cell: (p) => p.by_name || "-" },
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
