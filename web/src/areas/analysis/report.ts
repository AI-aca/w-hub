// 분석 › 문항 리포트(원본 V-05, renderReport L1636~L1745, C-17·C-22·B-29~B-31): 저장된 시험 하나의 요약·도넛 3·문항 표·총평.
// 수치는 paper_calc.reportView(원본과 대조), 그림은 paper_view(원본 태그 그대로). [보기·인쇄]·이미지(PNG)·PDF 는 같은 종이 하나(paper_export).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, saveCount } from "../../shared/core/api";
import { publicContent, type Question, reportFileBase, reportView } from "../../shared/core/paper_calc";
import { openAnalysisPushModal, PUSH_AREA, pushNo, type PushOutcome, type PushQuestion } from "../../shared/ui/homepage_push";
import { errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { leftScreen } from "../../shared/ui/leave_wait";
import { type Band, f1, pc, type Stat } from "../../shared/core/naesin_calc";
import { href, withQ } from "../../shared/core/route";
import { kpiGrid } from "../../shared/ui/kpi";
import { can, type App, wsName } from "../../shell/app";
import { blankBox, paperHref } from "./blank";
import { A, centerName, codesOf, keyArgs, keyStr, schoolOf } from "./state";
import { offCount } from "./offlist";
import { type PaperHead, reportPaper, reportScreen } from "./paper_view";
import { notFresh, outReady, type OutTo } from "./out_ready";
import { paperBtns, paperSet } from "./paper_export";
import { savePapers } from "../../shared/ui/paper_pdf";
import { krFontCss } from "../../shared/core/font_kr";
import { cameBack, newSeen } from "../../shell/fresh";

interface Paper { author: string; comment: string }
interface Scores { linked: boolean; stat: Stat; bands: [Band, number][] }
const R = { key: "", loading: false, err: "", paper: null as Paper | null, qs: [] as Question[], layout: "basic", level: "", busy: false, sc: null as Scores | null };

/** 저장된 시험을 다시 받는다(입력 화면에서 저장한 뒤 돌아오면 새로) */
export const staleReport = (): void => { R.key = ""; };

const SEEN = newSeen();
let readAt = 0, seq = 0, last: Promise<string> = Promise.resolve("");
/** again = 읽기 시작한 뒤에 끝난 저장이 있어 한 번 더 읽음(문항 입력의 저장이 끝나기 전에 열면 옛 문항이 그대로 남았다 — 틀69). 보이던 것은 두고 바꾼다 */
const load = (app: App, key: string, again = false): Promise<string> => (last = read(app, key, again));
/** 돌려줌 = 받지 못한 까닭(빈 글 = 받음). 뒤에 시작한 읽기가 있으면 그것의 답 */
async function read(app: App, key: string, again: boolean): Promise<string> {
  const my = ++seq;
  readAt = saveCount();
  if (!again) Object.assign(R, { key, loading: true, err: "", paper: null, qs: [], sc: null });
  try {
    const [r, sc] = await Promise.all([api<{ layout: string; level: string; paper: Paper | null; questions: Question[] }>("anaGet", keyArgs()),
      api<Scores>("anaScores", keyArgs()).catch(() => null)]);
    if (my !== seq) return last;
    if (R.key !== key) return "";
    Object.assign(R, { paper: r.paper, qs: r.questions, layout: r.layout, level: r.level, loading: false, sc });
  } catch (e) { if (my !== seq) return last; if (R.key === key && !again) Object.assign(R, { loading: false, err: errMsg(e) }); app.redraw(); return errMsg(e); }
  app.redraw(); return "";
}
/** 내보내기 바로 앞: 내 저장이 끝난 뒤의 저장본을 새로 받는다(틀320). false = 그만둠 · 못 받음 · 그사이 다른 시험으로 옮김 */
async function fresh(app: App, what: OutTo): Promise<boolean> {
  const key = R.key;
  if (!await outReady(what)) return false;
  const why = await load(app, key, true);
  if (R.key !== key || keyStr() !== key) return false;
  if (why) notFresh(what, why);
  return !why;
}

const view = () => reportView(R.qs, R.layout, R.level, A.year, A.grade, (k) => codesOf(k, A.subject, R.level));
const head = (): PaperHead => ({ school: schoolOf()?.name ?? "", grade: A.grade, sem: A.sem, period: A.period, year: A.year, subject: A.subject, center: centerName(),
  comment: publicContent(R.paper?.comment ?? ""), author: R.paper?.author ?? "" });

/** [홈페이지로 보내기](항목 99): 작업공간 A · 분석 관리 이상만 보임, 저장된 문항이 있고 수학·과학일 때 누를 수 있다. 서버가 저장본으로 다시 조립한다(화면 값은 확인용) */
/** 보내기 단추: 작업공간 A 에서 모두에게 보이고, 홈페이지 보내기 권한이나 서버 설정이 없으면 꺼 두고 까닭을 글로(원장님 12-24) */
const pushWhy = (app: App): string => pushNo(can(app, PUSH_AREA, "admin"), A.pushReady), PUSH_WHY = "ana-push-why";
const PUSH_SUBJECTS = ["수학", "과학"];
async function push(app: App): Promise<void> {
  if (R.busy) return;
  const at = keyArgs(), key = R.key; // 누른 때의 시험(기다린 뒤에 읽지 않는다)
  R.busy = true; app.redraw();
  // 문항별 표도 보내도록 켰으면(서버 설정) 나갈 표를 받아 창에서 읽게 한다. 막힐 것이 있으면 여기서 까닭이 온다
  const pre = await (async () => (await fresh(app, "보내기") && R.qs.length ? await api<{ detail: boolean; questions?: PushQuestion[]; seen?: string }>("anaPushPreview", at) : null))()
    .catch((e) => { toast(errMsg(e), "bad"); return null; }).finally(() => { R.busy = false; app.redraw(); });
  if (!pre || R.key !== key || keyStr() !== key) return; // 그사이 다른 시험으로 옮김
  if (leftScreen("save")) return;
  const h = head();
  openAnalysisPushModal({ center: h.center, school: h.school, grade: `${A.grade}학년`, year: A.year, semester: `${A.sem}학기`, exam: `${A.period}고사`, subject: A.subject,
    questions: R.qs.length, comment: h.comment, mark: JSON.stringify([R.qs, h.comment]), ...(pre.detail ? { rows: pre.questions } : {}) },
  () => api<PushOutcome>("anaPushHomepage", pre.detail ? { ...at, seen: pre.seen } : at));
}

/** 종이 한 벌(paper_export): [보기·인쇄] · [이미지로 저장] · [PDF로 저장]이 모두 이것을 쓴다 */
const paper = (app: App) => {
  const h = head(), v = view(), qs = R.qs, info = [`${h.school} ${A.grade}학년 ${A.sem}학기 ${A.period}고사`, A.subject, h.center].filter(Boolean).join(" · ");
  return { title: "문항 리포트", info, base: reportFileBase(A.year, h.school, A.grade, A.sem, A.period, A.subject),
    sheets: () => paperSet({ ws: app.ws, org: wsName(app), title: "문항 리포트", info }, (p) => reportPaper(v, qs, h, p), h.comment) };
};
async function savePdf(app: App): Promise<void> {
  if (R.busy) return;
  R.busy = true; app.redraw();
  try { if (!await fresh(app, "저장")) return; const p = paper(app), sheets = await p.sheets(); await savePapers({ t: () => html`${sheets}`, name: p.base, css: krFontCss }); }
  catch (e) { toast(errMsg(e), "bad"); } finally { R.busy = false; app.redraw(); }
}

/** 문항이 없으면 만들 것이 없어 저장 · 인쇄 · 보내기를 모두 끈다. 까닭은 본문 빈 상자에 글로도(WHY_ID — 꺼진 단추가 가리킴) */
const WHY_ID = "ana-blank-why", NO_Q = "문항이 없어 만들 것이 없습니다";
/** 머리 단추(짜임 글 Zj4Wq8Rt2Kp6Ym3 5 — 본문 도구 줄을 없애고 머리로): 리포트를 다 받은 뒤에만 */
const ready = (): boolean => R.key === keyStr() && !R.loading && !R.err;
export const reportPrimary = (app: App): TemplateResult | undefined => (ready() ? paperBtns(app, R, async (what) => (await fresh(app, what) ? paper(app) : null), R.qs.length ? "" : NO_Q, WHY_ID, !R.qs.length, () => savePdf(app)) : undefined);
export const reportActions = (app: App): TemplateResult | typeof nothing => (ready() ? html`${app.ws === "weiz" ? html`<button class="btn" ?disabled=${R.busy || !!pushWhy(app) || !R.qs.length || !PUSH_SUBJECTS.includes(A.subject)}
        aria-describedby=${pushWhy(app) ? PUSH_WHY : R.qs.length ? nothing : WHY_ID} title=${pushWhy(app) || (!R.qs.length ? NO_Q : PUSH_SUBJECTS.includes(A.subject) ? "홈페이지 검토 대기로 보냅니다" : "홈페이지에는 수학·과학만 보낼 수 있습니다")} @click=${() => void push(app)}>홈페이지로 보내기</button>` : nothing}` : nothing);

export function reportMain(app: App): TemplateResult {
  const key = keyStr();
  if (cameBack(SEEN) || R.key !== key) void load(app, key);
  else if (!R.loading && !R.err && readAt !== saveCount()) void load(app, key, true);
  if (R.err) return failHere(R.err, () => { R.key = ""; R.err = ""; app.redraw(); });
  if (R.loading || R.key !== key) return html`<div class="loading">불러오는 중…</div>`;
  const off = offCount(R.layout, R.level, R.qs); // 분포에 목록 밖 값이 섞여 나감을 화면에서만 알림(종이 · 그림에는 없음)
  // '정리본'이라는 말이 없어 이 화면인 줄 모르고 문항 입력까지 다시 열어 봄(찾기 시험 일곱째 B04). 머리에 두면 1280 에서 단추가 둘째 줄로 밀려 본문 첫 줄에
  return html`<p class="note"><span data-testid="rep-what">문항 정리본 · 인쇄용</span>${app.ws === "weiz" && pushWhy(app) ? html` · <span id=${PUSH_WHY}>${pushWhy(app)}.</span>` : nothing}</p>${off ? html`<div class="callout al-in" role="note" data-testid="rep-odd"><span><b>목록에 없는 값이 든 문항 ${off}개</b> — 분포와 형태 수에 그 값 그대로 셉니다. 문항 입력의 빨간 칸에서 고칠 수 있습니다.</span></div>` : nothing}${reportScreen(view(), R.qs, head(), noQuestions(app))}${scoresCard(app)}`;
}

/** 문항이 없는 시험: 빈 상자 대신 까닭 + [문항 입력으로 가기] + 이 학교에서 리포트가 있는 시험(같은 학년도 · 과목, 모든 학년 — 누르면 그 리포트).
 *  목록은 조건 줄이 이미 받은 기록(naesinPick marks.papers 의 문항 수) — 새로 부르지 않는다. 처음 열린 시험이 비어 시험을 바꿔야 하는 줄 몰랐던 것(셋째 찾기 시험 A14)도 이 목록으로 */
function noQuestions(app: App): TemplateResult | undefined {
  if (R.qs.length) return undefined;
  const all = A.marks?.papers;
  const has = (all ?? []).filter((p) => p.school_id === A.school && p.n > 0)
    .sort((a, b) => a.grade - b.grade || a.semester - b.semester || (a.period === b.period ? 0 : a.period === "중간" ? -1 : 1));
  const scope = `${A.year}학년도 ${A.subject}`;
  return blankBox(app, "이 시험은 아직 입력된 문항이 없습니다.", html`
    <p class="note full" id=${WHY_ID}>문항이 없어 만들 것이 없으므로 위의 저장 · 인쇄 · 보내기 단추는 꺼져 있습니다.</p>
    ${!all ? nothing : has.length ? html`<div class="full an-reps" role="group" aria-label="이 학교에서 리포트가 있는 시험"><b>이 학교에서 리포트가 있는 시험</b><span class="note">${scope}</span>
      <div>${has.map((p) => html`<a class="btn sm" href=${paperHref(app, "qreport", { g: p.grade, e: `${p.semester}-${p.period}` })}>${p.grade}학년 ${p.semester}학기 ${p.period} · ${p.n}문항</a>`)}</div></div>`
      : html`<p class="note full">이 학교에는 ${scope} 리포트가 아직 없습니다.</p>`}`);
}

/** 이 시험에 응시(점수가 있고 상태 정상)한 우리 학생이 있는지 — 성적 통계로 가는 단추는 이때만(점수 없는 줄만 있으면 가도 응시 0명) */
export const hasTakers = (): boolean => (R.sc?.stat.n ?? 0) > 0;

/** 우리 학생 점수(X-11): 같은 학교·학년·시험의 내신 성적 요약. 이름은 없고, 성적이 없으면 그리지 않는다 */
function scoresCard(app: App): TemplateResult | typeof nothing {
  const c = R.sc;
  if (!c?.linked) return nothing;
  const s = c.stat;
  return html`<div class="card an-scores" aria-label="우리 학생 점수"><div class="ch"><h3>우리 학생 점수</h3><span class="note">내신 › 성적 · 같은 학교·학년·시험 · 상태 정상만</span></div><div class="cb">
    ${kpiGrid([{ k: `응시(입력 ${s.all}명)`, v: String(s.n) }, { k: "평균", v: f1(s.avg) }, { k: `90점 이상 (${pc(s.p90, s.n)})`, v: String(s.p90) }, { k: "최고 / 최저", v: `${f1(s.max)} / ${f1(s.min)}` }])}
    <div class="an-scores-f"><span class="note">${c.bands.map(([b, n]) => `${b} ${n}명`).join(" · ")}</span>
    ${hasTakers() ? html`<a class="btn sm" href=${withQ(href(app.ws, "naesin", "stats"), { c: A.center, y: A.year, s: A.subject, l: A.level, sc: A.school, g: A.grade, e: `${A.sem}-${A.period}`, h: 1 })}>이 시험의 성적 통계 보기</a>` : nothing}</div></div></div>`;
}
