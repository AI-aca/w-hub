// 온라인 진단(위 메뉴, 영역 scores_diag·bank — 작업공간 B): 왼쪽 화면 목록 세 칸 틀(화면_기준 3장 2번).
//   위 칸 = '시험지' 고르기(메뉴 전체에 걸침, 주소 조건 p=) · 가운데 [평가·채점] 다음 [문제](화면 뼈대 차례) · [문제] = 문항 관리 · 시험지 관리(문제은행)
//   · [평가·채점] = 응시 관리 · 채점 관리 · 점수 직접 넣기(성적·온라인 진단 편집) · 성적표 · 응시 기록 · 통계(성적·온라인 진단 보기)
//   · 아래 칸 = 온라인 진단 설정(탭 '학급 목록' — 문제은행 관리 · '학급 평균' — 성적·온라인 진단 편집, 주소 조건 t=avg · 'AI 지시문' — 성적·온라인 진단 관리, t=ai).
// 주소: #/<작업공간>/diag/<화면>?p=<시험지 번호>
// 서버: supabase/functions/api/areas/bank/* · areas/diag/*. 권한 없는 화면 줄은 숨긴다(흐리게가 아님).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import "./diag.css";
import { href, markQ, qChanged, withQ } from "../../shared/core/route";
import { askLeaveFor } from "../../shared/ui/dialog";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { head, screenNav, type Tab, withHead } from "../../shell/layout";
import { deniedMain, unknownScreen } from "../../shell/denied";
import { papersMain } from "./bank/papers";
import { questionsMain } from "./bank/questions";
import { settingsMain } from "./settings_classes";
import { avgTab } from "./settings_avg";
import { promptsTab } from "./settings_prompts";
import { issueDialog, sessionsMain } from "./sessions";
import { gradingMain } from "./grading";
import { reportMain } from "./report";
import { manualMain } from "./manual";
import { paperGone } from "./common";
import { attemptsMain } from "./attempts";
import { statsMain } from "./stats";
import { loadParts, loadPapers, pickPaper, refreshPapers, resetFor, retryPapers, S } from "./bank/state";
import { wordsTab } from "./bank/words";
import { loadClasses } from "./classpick";
import { entered } from "./bank/fresh";

const QG = "문제", EG = "평가·채점";
export const DIAG_SCREENS = [
  { key: "sessions", label: "응시 관리", icon: "users", group: EG },
  { key: "grading", label: "채점 관리", icon: "pencil", group: EG },
  { key: "report", label: "성적표", icon: "bars", group: EG },
  { key: "manual", label: "점수 직접 넣기", icon: "grid", group: EG },
  { key: "attempts", label: "응시 기록", icon: "history", group: EG },
  { key: "stats", label: "통계", icon: "trend", group: EG },
  { key: "questions", label: "문항 관리", icon: "doc", group: QG },
  { key: "papers", label: "시험지 관리", icon: "list", group: QG },
  { key: "settings", label: "온라인 진단 설정", icon: "gear", group: "" },
] as const;
type Key = (typeof DIAG_SCREENS)[number]["key"];
const DG = "scores_diag";

/** 이 사람이 볼 수 있는 화면(권한 없는 줄은 숨김) */
function shown(app: App): Set<Key> {
  const s = new Set<Key>();
  if (can(app, "bank", "admin")) s.add("questions"); // 문항 만들기·고치기는 문제은행 관리(결정 등록부 56:332 Q-14 — 서버와 같음)
  if (can(app, "bank", "viewer")) s.add("papers");
  if (can(app, DG, "editor")) { s.add("sessions"); s.add("grading"); s.add("manual"); }
  if (can(app, DG, "editor")) { s.add("report"); s.add("stats"); } // 성적표·통계는 온라인 진단 편집(Q-14 — 서버와 같음)
  if (can(app, DG, "viewer")) s.add("attempts");
  if (can(app, "bank", "admin") || can(app, DG, "editor")) s.add("settings");
  return s;
}
/** 시험지를 골라야 내용이 나오는 화면 */
const ONE_PAPER = new Set<Key>(["sessions", "report", "manual", "stats", "questions"]);
/** 고른 시험지에 새로 넣는 화면: 그 시험지가 지워졌으면 본문 대신 알린다(채점 · 성적표 · 기록은 지워진 시험지의 것도 그대로 본다) */
const PUTS = new Set<Key>(["sessions", "manual", "questions"]);
/** 이 화면에 필요한 권한(막힘 안내 글) */
const NEED: Record<Key, string> = {
  questions: "문제은행 관리", papers: "문제은행 열람", sessions: "성적·온라인 진단 입력", grading: "성적·온라인 진단 입력", manual: "성적·온라인 진단 입력",
  report: "성적·온라인 진단 입력", attempts: "성적·온라인 진단 열람", stats: "성적·온라인 진단 입력", settings: "문제은행 관리 또는 성적·온라인 진단 입력",
};

const SEEN = newSeen();
export function diagView(app: App): View {
  resetFor(app.ws);
  S.bankOk = can(app, "bank", "viewer");
  const want = app.route.parts[0] ?? "";
  const ok = shown(app);
  const first = DIAG_SCREENS.find((s) => ok.has(s.key))?.key;
  const scr = (want || first || "papers") as Key;
  if (qChanged("diag", app.route.q)) {
    const p = Number(app.route.q.p) || 0;
    if (p !== S.pid) { S.pid = p; S.parts = null; S.partsFor = 0; }
  }
  // 시험지가 하나뿐이면 고를 것이 없으므로 바로 그 시험지로(시험지를 골라야 하는 화면만)
  //   보던 시험지가 지워져 하나만 남은 때는 말없이 그것으로 넘어가지 않는다
  if (S.pid && S.gone && S.pid !== S.gone.id) S.gone = null;
  const gone = !!S.gone && S.pid === S.gone.id;
  if (!S.pid && !S.gone && S.papers?.length === 1 && ONE_PAPER.has(scr)) S.pid = S.papers[0].id;
  const pickOk = ok.has("papers") || ok.has("report");
  const back = cameBack(SEEN); // 다른 메뉴에 다녀옴([시험지 관리]는 들어올 때마다 스스로 받는다)
  if (pickOk && S.papers === null && !S.err) void loadPapers(app);
  else if (pickOk && S.papers && back && scr !== "papers") void refreshPapers(app);
  if (S.pid && S.partsFor !== S.pid && can(app, "bank", "viewer")) { S.partsFor = S.pid; void loadParts(app); }
  // 설정 탭: 학급 목록(문제은행 관리) · 학급 평균(성적·온라인 진단 편집) · AI 지시문(성적·온라인 진단 관리)
  const tabsOk = { classes: can(app, "bank", "admin"), words: can(app, "bank", "admin"), avg: can(app, DG, "editor"), ai: can(app, DG, "admin") };
  const tab = app.route.q.t === "avg" && tabsOk.avg ? "avg" : app.route.q.t === "ai" && tabsOk.ai ? "ai" : app.route.q.t === "words" && tabsOk.words ? "words" : tabsOk.classes ? "classes" : "avg";
  const q: Record<string, number | string> = S.pid ? { p: S.pid } : {};
  markQ("diag", scr === "settings" && tab !== "classes" ? { ...q, t: tab } : scr === "stats" && app.route.q.t === "students" ? { ...q, t: "students" } : q); // 통계 탭(학생 통계 t=students)
  const item = (s: (typeof DIAG_SCREENS)[number]) => ({ href: withQ(href(app.ws, "diag", s.key), q), label: s.label, icon: s.icon, on: s.key === scr });
  const group = (g: string) => DIAG_SCREENS.filter((s) => s.group === g && ok.has(s.key)).map(item);
  const nav = screenNav([{ title: EG, items: group(EG) }, { title: QG, items: group(QG) }], {
    top: pickOk ? paperPick(app, scr !== "sessions", scr !== "papers" && !(ONE_PAPER.has(scr) && !S.pid)) : undefined,
    bottom: ok.has("settings") ? DIAG_SCREENS.filter((s) => s.key === "settings").map(item) : [],
    label: "온라인 진단 화면",
  });
  const missing = unknownScreen("온라인 진단", want, DIAG_SCREENS.map((s) => s.key), { href: href(app.ws, "diag"), label: "‘온라인 진단’ 첫 화면으로 가기" });
  if (missing) return { side: nav, main: missing };
  if (!ok.has(scr)) {
    const msg = ok.size
      ? `‘${DIAG_SCREENS.find((s) => s.key === scr)?.label}’ 화면은 ${NEED[scr]} 권한이 있어야 열 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.`
      : "온라인 진단 화면은 문제은행 또는 성적·온라인 진단 권한이 있어야 열 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.";
    return { side: nav, main: deniedMain({ kind: "perm", msg, go: first ? { href: withQ(href(app.ws, "diag", first), q), label: "볼 수 있는 화면으로 가기" } : { href: href(app.ws, "home"), label: "홈으로 가기" } }) };
  }
  // 화면(설정 · 통계는 탭)을 옮겨 들어오면 목록을 다시 받게 번호를 올린다(bank/fresh.ts). 여러 화면이 같이 쓰는 문항 · 등록 학급은 여기서 다시 받는다
  if (entered(`${app.ws}|${scr}|${scr === "settings" ? tab : scr === "stats" ? app.route.q.t ?? "" : ""}`)) {
    if ((scr === "questions" || scr === "manual") && S.pid && S.parts && S.partsFor === S.pid && can(app, "bank", "viewer")) void loadParts(app);
    if ((scr === "manual" || scr === "sessions" || scr === "attempts") && can(app, DG, "editor")) void loadClasses(app.ws, app.redraw, true);
  }
  const base = href(app.ws, "diag", "settings");
  const tabs: Tab[] = [
    ...(tabsOk.classes ? [{ key: "classes", label: "학급 목록", href: withQ(base, q) }] : []),
    ...(tabsOk.words ? [{ key: "words", label: "세부영역·같은 이름으로 볼 낱말", href: withQ(base, { ...q, t: "words" }) }] : []),
    ...(tabsOk.avg ? [{ key: "avg", label: "학급 평균", href: withQ(base, { ...q, t: "avg" }) }] : []),
    ...(tabsOk.ai ? [{ key: "ai", label: "AI 지시문", href: withQ(base, { ...q, t: "ai" }) }] : []),
  ];
  const main: TemplateResult = scr === "settings" ? (tab === "avg" ? avgMain(app, tabs) : tab === "ai" ? aiMain(app, tabs) : tab === "words" ? wordsMain(app, tabs) : settingsMain(app, tabs))
    : gone && PUTS.has(scr) ? withHead(head({ title: DIAG_SCREENS.find((s) => s.key === scr)!.label }), paperGone())
    : scr === "questions" ? questionsMain(app) : scr === "papers" ? papersMain(app)
    : scr === "sessions" ? sessionsMain(app) : scr === "grading" ? gradingMain(app) : scr === "report" ? reportMain(app)
    : scr === "manual" ? manualMain(app) : scr === "attempts" ? attemptsMain(app) : statsMain(app);
  return { side: nav, main };
}

function avgMain(app: App, tabs: Tab[]): TemplateResult {
  const t = avgTab(app);
  return withHead(head({ title: "온라인 진단 설정", tabs, tab: "avg", primary: t.primary, actions: t.actions }), t.body);
}

function wordsMain(app: App, tabs: Tab[]): TemplateResult {
  const t = wordsTab(app);
  return withHead(head({ title: "온라인 진단 설정", tabs, tab: "words", save: t.save }), t.body);
}

function aiMain(app: App, tabs: Tab[]): TemplateResult {
  return withHead(head({ title: "온라인 진단 설정", tabs, tab: "ai" }), promptsTab(app));
}

/** 시험지 고르기: 바꾸면 사라질 고친 것(점수 직접 넣기 등 — guardLeave 가 p= 바뀜을 본다)이 있으면 먼저 묻고, [머무르기]면 칸을 원래 시험지로 되돌린다.
 *  고르기는 주소를 바꿔 적기만 해서(keepQ) hashchange 물음을 거치지 않으므로 여기서 같은 물음을 부른다 */
async function pickGuarded(app: App, el: HTMLSelectElement): Promise<void> {
  const id = Number(el.value) || 0, old = location.hash || "#", at = old.indexOf("?");
  const q = new URLSearchParams(at < 0 ? "" : old.slice(at + 1));
  if (id) q.set("p", String(id)); else q.delete("p");
  const now = withQ(at < 0 ? old : old.slice(0, at), Object.fromEntries(q));
  if (!(await askLeaveFor(old, now, "시험지를 바꿀까요?"))) { el.value = String(S.pid || ""); return; }
  pickPaper(app, id);
}

/** 왼쪽 위 칸: 시험지 고르기(메뉴 전체에 걸침) */
// side = 왼쪽 위 [+ 입장 코드 발급]을 보일지(응시 관리는 머리에 같은 단추가 있어 숨김 — 총괄 msg_da223386d3d5)
// again = 시험지 목록을 못 받았을 때 여기에도 [다시 불러오기]를 둘지(본문에 같은 단추가 있는 화면이면 두지 않음). 이때 까닭을 알리는 곳은 여기뿐이라 role=alert 를 둔다. 맨 위 붉은 줄은 bank/state.ts loadPapers 가 거둔다
function paperPick(app: App, side: boolean, again: boolean): TemplateResult {
  const rows = S.papers ?? [];
  return html`<label class="diag-pick"><span class="cf-l">시험지</span>
    <select class="sel" aria-label="시험지 고르기" data-testid="diag-paper-pick" .value=${live(String(S.pid || ""))}
      @change=${(e: Event) => void pickGuarded(app, e.target as HTMLSelectElement)}>
      <option value="">${S.papers === null ? S.err ? "불러오지 못했습니다" : "불러오는 중…" : rows.length ? "시험지를 고르세요" : "시험지가 없습니다"}</option>
      ${rows.map((p) => html`<option value=${String(p.id)} ?selected=${p.id === S.pid}>${p.name}</option>`)}
    </select>${S.err ? html`<span class="note bad" role=${again ? "alert" : nothing}>${S.err}</span>` : nothing}</label>
    ${again && S.err && !S.papers ? html`<button class="btn sm diag-gap" @click=${() => retryPapers(app)}>다시 불러오기</button>` : nothing}
    ${side && S.pid && S.pid !== S.gone?.id && can(app, DG, "editor") ? html`<button class="btn sm diag-gap" data-testid="diag-issue-side" @click=${() => issueDialog(app)}>+ 입장 코드 발급</button>` : nothing}`;
}
