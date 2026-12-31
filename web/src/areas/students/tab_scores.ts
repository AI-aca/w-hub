// 학생 한 명 › [모의고사] 탭 · [내신] 탭 · [온라인 진단] 탭(studentScores 한 번 조회, docs/학생화면_탭_조회.md 2장 — 뼈대 확정 3절: '성적' 탭 하나를 위 띠와 같은 두 탭으로).
// 묶음이 null(볼 수 없음)이면 그 탭이 숨고(detail.ts), 빈 목록이면 탭은 자리를 지키며 흐리고(기록 없음) 본문에 빈 안내.
// 값(석차·환산·백분위)은 서버가 모의고사 화면과 같은 함수로 낸 것 그대로. 내신의 평균·추이만 내신 화면과 같은 naesin_calc 로 계산한다.
// 시험 칸 글 링크로 그 기록이 있는 화면으로: 모의고사 → #/<ws>/mock/<시험>/input, 내신 → #/<ws>/naesin/input?센터·학년도·과목·학교·학년·시험.
// 줄 누르기는 학생 목록에만 둔다(총괄 msg_cf40a2eaba08 1 — 학생 한 명 화면의 두 탭도 시험 칸을 글 링크로).
import { html, nothing, type TemplateResult } from "lit-html";
import { examOrder, examShort, f1, stat } from "../../shared/core/naesin_calc";
import { convGap, f1 as mf1, fp } from "../../shared/core/mock_calc"; // 모의고사 점수·백분위는 순위별 정리와 같은 함수(점수 소수 한 자리 · 백분위 = 석차 ÷ 응시자 수 %)
import { href, withQ } from "../../shared/core/route";
import { kpiGrid } from "../../shared/ui/kpi";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { dt, nw, ymd } from "../../shared/ui/ui";
import { can, type App } from "../../shell/app";
import { type DiagRow, type MockExam, type MockRow, type NaesinRow, S, type Scores } from "./state";

const T = { mock: { sort: "", desc: false } as TableState, naesin: { sort: "", desc: false } as TableState, diag: { sort: "", desc: false } as TableState };
const num = (v: number | null | undefined) => (v == null ? "-" : f1(v));

interface MockLine { ex: MockExam; r: MockRow | undefined }
function mockCard(app: App, m: NonNullable<Scores["mock"]>): TemplateResult {
  const lines: MockLine[] = m.exams.map((ex) => ({ ex, r: m.rows.find((r) => r.exam_id === ex.id) }));
  const cols: Col<MockLine>[] = [
    { key: "date", label: "시행일", value: (l) => l.ex.date, cell: (l) => nw(ymd(l.ex.date)) },
    { key: "exam", label: "시험", left: true, value: (l) => l.ex.school_year * 100 + l.ex.round, cell: (l) => html`<a class="lnk" href=${href(app.ws, "mock", String(l.ex.id), "input")}><span class="nw">${l.ex.school_year}학년도 ${l.ex.round}차</span> ${l.ex.title}</a>${l.ex.in_mock_total ? nothing : html` <span class="chip">모의 평균에서 뺀 시험</span>`}` },
    { key: "mt", label: "수학", num: true, high: true, value: (l) => l.r?.mt ?? null, cell: (l) => mf1(l.r?.mt) },
    { key: "st", label: "과학", num: true, high: true, value: (l) => l.r?.st ?? null, cell: (l) => mf1(l.r?.st) },
    { key: "tot", label: "총점", num: true, high: true, value: (l) => l.r?.tot ?? null, cell: (l) => mf1(l.r?.tot) },
    { key: "conv", label: "환산 총점", num: true, high: true, value: (l) => l.r?.conv ?? null, cell: (l) => mf1(l.r?.conv) },
    { key: "rank", label: "환산 석차", num: true, value: (l) => l.r?.rank ?? null, cell: (l) => (l.r?.rank == null ? convGap(l.r, "-") : nw(`${l.r.rank} / ${l.ex.n}`)) },
    { key: "pct", label: "상위 %", num: true, value: (l) => l.r?.pct ?? null, cell: (l) => fp(l.r?.pct, convGap(l.r, "-")) },
  ];
  return html`<div class="card" data-testid="stu-mock"><div class="ch"><h3>모의고사</h3></div><div class="cb">
    ${table(lines, cols, T.mock, { redraw: app.redraw, empty: "아직 모의고사 기록이 없습니다." })}
    ${lines.length ? html`<p class="note stu-tnote">${rowNote(app, "scores_mock")}</p>` : nothing}
    ${!lines.length ? goNext(app, "scores_mock", href(app.ws, "mock"), "모의고사 성적 입력으로") : nothing}
  </div></div>`;
}

/** 표 아래 안내: 그 영역 입력 권한이면 입력 화면으로 간다고, 열람이면 그 시험 성적을 본다고 */
const rowNote = (app: App, area: string) =>
  `최근 시험부터 · ${can(app, area, "editor") ? "시험 이름을 누르면 그 시험의 성적 입력 화면으로" : "시험 이름을 누르면 그 시험 성적을 봅니다."}`;

/** 빈 자리의 다음 할 일(2절 표 8): 그 영역 입력 권한이면 입력 화면 링크 하나, 아니면 없음(#211 둘러보기 6 과 같은 꼴) */
const goNext = (app: App, area: string, to: string, label: string) => (can(app, area, "editor")
  ? html`<p class="stu-next"><a class="btn sm" href=${to}>${label}</a></p>` : nothing);

const toInput = (app: App, r: NaesinRow) => withQ(href(app.ws, "naesin", "input"), {
  c: r.center_id, y: r.school_year, s: r.subject, l: r.level, sc: r.school_id ?? "", g: r.grade, e: `${r.semester}-${r.period}`,
});
const toTrend = (app: App, r: NaesinRow) => withQ(href(app.ws, "naesin", "student"), { c: r.center_id, y: r.school_year, s: r.subject, st: S.detailId });
const scoreText = (r: NaesinRow) => (r.score != null && (r.status || "정상") === "정상" ? f1(r.score) : r.status && r.status !== "정상" ? r.status : "-"); // 점수를 아직 안 넣은 '정상' 줄은 '-'(점수 자리에 '정상'이라고 나왔다)
/** 시험 수: 고등은 한 시험에 상세 과목마다 줄이 있어 줄 수가 시험 수보다 많다 */
const exams = (rows: NaesinRow[]) => new Set(rows.map((r) => r.exam_id)).size;
const scored = (rows: NaesinRow[]) => exams(rows.filter((r) => r.score != null && (r.status || "정상") === "정상"));

function naesinCard(app: App, n: NonNullable<Scores["naesin"]>): TemplateResult {
  const rows = n.rows;
  if (!rows.length) return html`<div class="card" data-testid="stu-naesin"><div class="ch"><h3>내신</h3></div><div class="cb"><div class="empty">아직 내신 기록이 없습니다.</div>${goNext(app, "scores_naesin", href(app.ws, "naesin", "input"), "내신 성적 입력으로")}</div></div>`;
  const ord = (r: NaesinRow) => examOrder(r.school_year, r.semester, r.period);
  const all = stat(rows);
  const last = [...rows].sort((a, b) => ord(b) - ord(a))[0];
  // 과목별 추이(오래된 시험부터) — 과목 하나에 한 줄
  const subjects = [...new Set(rows.map((r) => r.subject))];
  const trend = subjects.map((sj) => {
    const mine = rows.filter((r) => r.subject === sj).sort((a, b) => ord(a) - ord(b));
    const st = stat(mine);
    return html`<li><b>${sj}</b> <span class="note">평균 ${num(st.avg)} · ${scored(mine)}회</span><br>
      ${mine.map((r, i) => html`${i ? " → " : ""}<span class="nw">${examShort(r.school_year, r.semester, r.period)}${r.detail_subject ? ` ${r.detail_subject}` : ""} ${scoreText(r)}</span>`)}
      <a class="lnk stu-trend" href=${toTrend(app, mine[mine.length - 1])}>학생별 점수 변화</a></li>`;
  });
  const cols: Col<NaesinRow>[] = [
    { key: "exam", label: "시험", left: true, value: ord, cell: (r) => html`<a class="lnk" href=${toInput(app, r)}>${nw(examShort(r.school_year, r.semester, r.period))}</a>` },
    { key: "subject", label: "과목", value: (r) => r.subject },
    ...(rows.some((r) => r.detail_subject) ? [{ key: "detail", label: "상세 과목", value: (r: NaesinRow) => r.detail_subject || null }] : []),
    { key: "center", label: "센터", center: true, value: (r) => r.center },
    { key: "school", label: "학교", left: true, value: (r) => r.school_name, cell: (r) => nw(r.school_name) },
    { key: "grade", label: "학년", value: (r) => `${r.level}${r.grade}`, cell: (r) => nw(`${r.level}${r.grade}`) },
    { key: "score", label: "점수", num: true, high: true, value: (r) => r.score, cell: scoreText },
    { key: "ach", label: "성취도", value: (r) => r.achievement || null, cell: (r) => r.achievement || "-" },
    { key: "rg", label: "등급", value: (r) => r.rank_grade || null, cell: (r) => r.rank_grade || "-" },
    { key: "teacher", label: "담당 선생님", value: (r) => r.teacher_name },
  ];
  return html`<div class="card" data-testid="stu-naesin"><div class="ch"><h3>내신</h3></div><div class="cb">
    ${kpiGrid([
      { k: "본 시험", v: `${exams(rows)}번`, s: all.n !== all.all ? `점수 넣은 시험 ${scored(rows)}번` : undefined },
      { k: "모든 과목 평균", v: num(all.avg) },
      { k: "가장 높은 점수", v: num(all.max) },
      { k: "최근 시험", v: scoreText(last), s: dt(`${examShort(last.school_year, last.semester, last.period)} · ${last.subject}${last.detail_subject ? ` ${last.detail_subject}` : ""}`) },
    ])}
    <ul class="stu-trends">${trend}</ul>
    ${table(rows, cols, T.naesin, { redraw: app.redraw })}
    <p class="note stu-tnote">${rowNote(app, "scores_naesin")}</p>
  </div></div>`;
}

/** 시험지 이름 링크 = 진단 성적표(성적표 화면은 편집 권한부터 — 보기만 있으면 글자로) */
function diagCard(app: App, g: NonNullable<Scores["diag"]>): TemplateResult {
  const rep = can(app, "scores_diag", "editor");
  const cols: Col<DiagRow>[] = [
    { key: "date", label: "응시일", value: (r) => r.date, cell: (r) => nw(ymd(r.date) || "-") },
    { key: "paper", label: "시험지", left: true, value: (r) => r.paper, cell: (r) => (rep ? html`<a class="lnk" href=${withQ(href(app.ws, "diag", "report"), { p: r.paper_id, a: r.id })}>${r.paper}</a>` : r.paper) },
    { key: "grade", label: "응시 때 학년", value: (r) => r.grade || "-" },
    { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
    { key: "score", label: "점수", num: true, high: true, value: (r) => r.total, cell: (r) => (r.total == null ? "-" : nw(`${f1(r.total)}${r.max == null ? "" : ` / ${f1(r.max)}`}`)) },
  ];
  return html`<div class="card" data-testid="stu-diag"><div class="ch"><h3>온라인 진단</h3></div><div class="cb">
    ${table(g.rows, cols, T.diag, { redraw: app.redraw, empty: "이 학생과 이은 온라인 진단 기록이 없습니다." })}
    ${g.rows.length ? html`<p class="note stu-tnote">최근 응시부터${rep ? " · 시험지 이름을 누르면 그 응시의 성적표로" : ""}</p>` : nothing}
  </div></div>`;
}

/** [온라인 진단] 본문. 묶음이 null 이면 null */
export const diagTab = (app: App, d: Scores): TemplateResult | null => (d.diag ? diagCard(app, d.diag) : null);
/** [모의고사] 본문. 묶음이 null 이면 null(탭이 숨는 경우) */
export const mockTab = (app: App, d: Scores): TemplateResult | null => (d.mock ? mockCard(app, d.mock) : null);
/** [내신] 본문. 묶음이 null 이면 null */
export const naesinTab = (app: App, d: Scores): TemplateResult | null => (d.naesin ? naesinCard(app, d.naesin) : null);
