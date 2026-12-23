// 분석 › 문항 리포트(원본 V-05, renderReport L1636~L1745, C-17·C-22·B-29~B-31): 저장된 시험 하나의 요약·도넛 3·문항 표·총평.
// 수치는 paper_calc.reportView(원본과 대조), 그림은 paper_view(원본 태그 그대로). 이미지(PNG)·PDF 는 흰/검은 배경을 물어 저장(작성자는 저장 그림에서 뺌).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { type Question, reportFileBase, reportView } from "../../shared/core/paper_calc";
import { askTheme } from "../../shared/ui/image_save";
import { openAnalysisPushModal, type PushOutcome } from "../../shared/ui/homepage_push";
import { errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type Band, f1, pc, type Stat } from "../../shared/core/naesin_calc";
import { href, withQ } from "../../shared/core/route";
import { can, type App, wsName } from "../../shell/app";
import { paperMark, scoreMark } from "../../shared/core/naesin_pick";
import { paperSheet } from "../../shared/ui/paper";
import { openPaperOne } from "../../shared/ui/paper_one";
import { A, centerName, codesOf, keyArgs, keyStr, schoolOf } from "./state";
import { type PaperHead, reportExport, reportScreen } from "./paper_view";
import { savePaperPdf, savePaperPng } from "./paper_export";

interface Paper { author: string; comment: string }
interface Scores { linked: boolean; stat: Stat; bands: [Band, number][] }
const R = { key: "", loading: false, err: "", paper: null as Paper | null, qs: [] as Question[], layout: "basic", level: "", busy: false, sc: null as Scores | null };

/** 저장된 시험을 다시 받는다(입력 화면에서 저장한 뒤 돌아오면 새로) */
export const staleReport = (): void => { R.key = ""; };

async function load(app: App, key: string): Promise<void> {
  Object.assign(R, { key, loading: true, err: "", paper: null, qs: [], sc: null });
  try {
    const [r, sc] = await Promise.all([api<{ layout: string; level: string; paper: Paper | null; questions: Question[] }>("anaGet", keyArgs()),
      api<Scores>("anaScores", keyArgs()).catch(() => null)]);
    if (R.key !== key) return;
    Object.assign(R, { paper: r.paper, qs: r.questions, layout: r.layout, level: r.level, loading: false, sc });
  } catch (e) { if (R.key === key) Object.assign(R, { loading: false, err: errMsg(e) }); }
  app.redraw();
}

const view = () => reportView(R.qs, R.layout, R.level, A.year, A.grade, (k) => codesOf(k, A.subject, R.level));
const head = (): PaperHead => ({ school: schoolOf()?.name ?? "", grade: A.grade, sem: A.sem, period: A.period, year: A.year, subject: A.subject, center: centerName(),
  comment: R.paper?.comment ?? "", author: R.paper?.author ?? "" });

/** [홈페이지로 보내기](항목 99): 작업공간 A · 분석 관리 이상만 보임, 저장된 문항이 있고 수학·과학일 때 누를 수 있다. 서버가 저장본으로 다시 조립한다(화면 값은 확인용) */
const canPush = (app: App): boolean => app.ws === "weiz" && can(app, "analysis", "admin");
const PUSH_SUBJECTS = ["수학", "과학"];
function push(): void {
  const h = head();
  openAnalysisPushModal({ center: h.center, school: h.school, grade: `${A.grade}학년`, year: A.year, semester: `${A.sem}학기`, exam: `${A.period}고사`, subject: A.subject,
    questions: R.qs.length, comment: h.comment }, () => api<PushOutcome>("anaPushHomepage", keyArgs()));
}

async function save(app: App, kind: "png" | "pdf"): Promise<void> {
  if (R.busy) return;
  const t = await askTheme(kind === "png" ? "이미지로 저장" : "PDF로 저장");
  if (!t) return;
  R.busy = true; app.redraw();
  const h = head(), base = reportFileBase(A.year, h.school, A.grade, A.sem, A.period, A.subject);
  const paper = html`<div class="ana-paper">${reportExport(view(), R.qs, h)}</div>`;
  try {
    if (kind === "png") { const n = await savePaperPng(paper, t, base); toast(n > 1 ? `리포트가 길어 이미지 ${n}장으로 나눠 저장했습니다.` : "이미지를 저장했습니다.", "ok"); }
    else { const n = await savePaperPdf(paper, t, base); toast(`PDF를 저장했습니다. (${n}쪽)`, "ok"); }
  } catch (e) { toast(errMsg(e), "bad"); } finally { R.busy = false; app.redraw(); }
}

/** [보기·인쇄](공용 틀, paper-rest-117): 저장 그림(흰 배경, rp-* 그대로)을 공용 종이(머리 로고·기관 이름·꼬리) 안에 담아 보기 창으로.
 *  이미지·PDF 저장(흰/검은 배경)은 그대로 둔다(총괄 결정 — 바꾸지 않고 나란히). 길면 이어지는 종이 한 장(인쇄는 표 줄 사이에서 쪽이 넘어감) */
function openPaper(app: App): void {
  const h = head(), info = [`${h.school} ${A.grade}학년 ${A.sem}학기 ${A.period}고사`, A.subject, h.center].filter(Boolean).join(" · "); // 센터는 머리 사실 줄에 한 번(안쪽 머리·꼬리는 종이에서 뺌)
  const pages = () => paperSheet({ ws: app.ws, org: wsName(app), title: "문항 리포트", info }, html`<div class="ana-paper light">${reportExport(view(), R.qs, h)}</div>`, { page: 1, pages: 1, cls: "ana-sheet flow" });
  openPaperOne({ title: "문항 리포트", label: info, pages });
}

/** 머리 단추(짜임 글 Zj4Wq8Rt2Kp6Ym3 5 — 본문 도구 줄을 없애고 머리로): 리포트를 다 받은 뒤에만 */
const ready = (): boolean => R.key === keyStr() && !R.loading && !R.err;
export const reportPrimary = (app: App): TemplateResult | undefined => (ready() ? html`<button class="btn pri" ?disabled=${R.busy} @click=${() => void save(app, "pdf")}>PDF로 저장</button>` : undefined);
export const reportActions = (app: App): TemplateResult | typeof nothing => (ready() ? html`${canPush(app) ? html`<button class="btn" ?disabled=${R.busy || !R.qs.length || !PUSH_SUBJECTS.includes(A.subject)}
        title=${!R.qs.length ? "저장된 문항이 없습니다" : PUSH_SUBJECTS.includes(A.subject) ? "홈페이지 검토 대기로 보냅니다" : "홈페이지에는 수학·과학만 보낼 수 있습니다"} @click=${push}>홈페이지로 보내기</button>` : nothing}
      <button class="btn" ?disabled=${R.busy || !R.qs.length} @click=${() => openPaper(app)}>보기·인쇄</button>
      <button class="btn" ?disabled=${R.busy} @click=${() => void save(app, "png")}>이미지로 저장</button>` : nothing);

export function reportMain(app: App): TemplateResult {
  const key = keyStr();
  if (R.key !== key) void load(app, key);
  if (R.err) return failHere(R.err, () => { R.key = ""; R.err = ""; app.redraw(); });
  if (R.loading || R.key !== key) return html`<div class="loading">불러오는 중…</div>`;
  return html`${reportScreen(view(), R.qs, head())}${otherPapers()}${scoresCard(app)}`;
}

/** 문항이 없는 시험 아래: 같은 학교·학년의 다른 시험에 저장된 문항 수(셋째 찾기 시험 A14 — 처음 열린 시험이 비어 시험을 바꿔야 하는 줄 몰랐음.
 *  내신 성적의 빈 명단(scores/naesin/honor.ts otherExams, A07)과 같은 말). 시험은 위 시험 탭에서 고른다 */
function otherPapers(): TemplateResult | typeof nothing {
  if (R.qs.length) return nothing;
  const o = ([[1, "중간"], [1, "기말"], [2, "중간"], [2, "기말"]] as [number, string][])
    .filter(([sem, p]) => !(sem === A.sem && p === A.period))
    .map(([sem, p]) => [`${sem}학기 ${p}`, paperMark(A.marks, { sem, period: p, school: A.school, grade: A.grade, exact: true })?.n ?? 0] as const).filter(([, n]) => n > 0);
  return o.length ? html`<p class="note" data-testid="ana-other-papers">위 시험 탭에서 다른 시험을 골라 보세요(문항이 있는 시험: ${o.map(([l, n]) => `${l} ${n}문항`).join(" · ")}).</p>` : nothing;
}

/** 우리 학생 점수(X-11): 같은 학교·학년·시험의 내신 성적 요약. 이름은 없고, 성적이 없으면 그리지 않는다 */
function scoresCard(app: App): TemplateResult | typeof nothing {
  const c = R.sc;
  if (!c?.linked) return nothing;
  const s = c.stat;
  return html`<div class="card an-scores" aria-label="우리 학생 점수"><h3>우리 학생 점수 <small class="note">내신 › 성적 · 같은 학교·학년·시험 · 상태 정상만</small></h3>
    <div class="kpis"><div class="kpi"><div class="k">응시(입력 ${s.all}명)</div><div class="v num">${s.n}</div></div><div class="kpi"><div class="k">평균</div><div class="v num">${f1(s.avg)}</div></div><div class="kpi"><div class="k">90점 이상 (${pc(s.p90, s.n)})</div><div class="v num">${s.p90}</div></div><div class="kpi"><div class="k">최고 / 최저</div><div class="v num">${f1(s.max)} / ${f1(s.min)}</div></div></div>
    <div class="note">${c.bands.map(([b, n]) => `${b} ${n}명`).join(" · ")}</div>
    ${(scoreMark(A.marks, { sem: A.sem, period: A.period, school: A.school, grade: A.grade }) ?? 0) > 0 ? html`<a class="btn sm" href=${withQ(href(app.ws, "naesin", "stats"), { c: A.center, y: A.year, s: A.subject, l: A.level, sc: A.school, g: A.grade, e: `${A.sem}-${A.period}` })}>이 시험의 성적 통계 보기</a>` : nothing}</div>`;
}
