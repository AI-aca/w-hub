// 내신 › [기출 분석](영역 analysis): 왼쪽 = 내신 화면 목록(shell/naesin.ts), 머리 조건 줄 = 센터·학년도·과목·학교급·학교·학년·시험 4개 — [성적] 묶음과 같이 씀(shell/naesin.ts),
// 본문 = 고른 화면 [문항 입력 | 문항 리포트 | 출제 통계 | 기출 시험 목록 | 내신 설정(관리)].
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { thisSchoolYear } from "../../shared/core/naesin_calc";
import { pickYear } from "../../shared/core/year_pick";
import { href, onlyHere, withQ } from "../../shared/core/route";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { goneCenter, goneNote, naesinNeed } from "../../shell/denied";
import { paperHref } from "./blank";
import { A, activeSubjects, centerGone, centerName, keyStr, layoutOf, loadBoot, loadList, loadMarks, type PaperItem, picked, reloadCodes, resetA, savePick, schoolOf, schoolsOf, shownSchools, subjectGone } from "./state";
import "./leave"; // 저장되지 않은 글이 있으면 옮기기 전에 묻기
import { askLeaveFor } from "../../shared/ui/dialog";
import { clearPaperQueue, E, ensureStamp, openEditor, paperSave } from "./editor";
import { openPaperLog } from "./log";
import { inputMain } from "./input";
import { deletePaper, restoreBar } from "./restore";
import { uploadButton, uploadGuard } from "./upload";
import { spellCheck } from "./spell";
import { hasTakers, reportActions, reportMain, reportPrimary, staleReport } from "./report";
import { listMain, type OpenTo, statsMain, statsActions } from "./stats";
import { settingsMain, settingsSave, staleSettings } from "./settings";
import { failHere } from "../../shared/ui/net";
import { qtip } from "../../shared/ui/qtip";
import { aiCard, draftLeft } from "./ai_view";
import { cameBack, newSeen } from "../../shell/fresh";
import { openAiStart } from "./ai_start";
import { againReady, AIS, backToRun, findRun, inReview, loadReady, subjectOff } from "./ai_state";
import { downloadHwpx, HX } from "./ai_hwpx";
import "./analysis.css";

/** 화면 이름(왼쪽 [기출 분석] 묶음과 같은 순서). key = 이 파일의 탭 키, 주소 키는 route.ts PAPER_KEYS(q…) */
export const PAPER_SCREENS = [{ key: "input", label: "문항 입력" }, { key: "report", label: "문항 리포트" }, { key: "stats", label: "출제 통계" }, { key: "list", label: "기출 시험 목록" },
  { key: "settings", label: "내신 설정", admin: true }];

const SEEN = newSeen(), SEEN_IN = newSeen(); // SEEN_IN = 문항 입력만(문항 리포트 같은 내신 안의 탭에 다녀와도 진행 중 분석을 다시 확인하게)
/** 다른 메뉴나 [내신 성적]에 다녀옴: 시험 목록 · 과목 · 학교 · 선택 목록 · AI 준비 상태를 뒤에서 새로 받는다(보이던 것은 두고 바꿈 — 새로 고칠 때까지 옛것이 남던 것) */
function again(app: App, key: string): void {
  if (A.list && A.listKey === key) void loadList(app, true);
  if (A.marks && A.marksKey === key) void loadMarks(app, true, true);
  void reloadCodes(app); void againReady(app);
}
/** want = 이 파일의 탭 키(shell/naesin.ts 가 주소에서 바꿔 넘김), cond = 조건 줄(shell/naesin.ts 가 그림), why = 고른 시험을 따라오지 않은 까닭 한 줄(문항 리포트) */
export function analysisView(app: App, want: string, cond: (tab: string) => TemplateResult, why?: TemplateResult): View {
  if (A.ws !== app.ws) { if (A.ws) clearPaperQueue("작업공간을 바꿔"); resetA(app.ws); }
  const back = cameBack(SEEN); // 다른 조건보다 먼저(그릴 때마다)
  const empty = (msg: string) => ({ main: html`${head({ title: "기출 분석" })}<div class="content"><div class="card"><div class="empty">${msg}</div></div></div>` });
  // 시작 자료(naesinPick·anaCodes)를 받지 못함: 까닭 + [다시 시도](항목 117 누름 점검 내신 — 글만 보이고 다시 받을 길이 없었다)
  if (A.err && !A.boot) return { main: html`${head({ title: "기출 분석" })}<div class="content">${failHere(A.err, () => { A.err = ""; app.redraw(); })}</div>` };
  if (!A.boot) { void loadBoot(app); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  const b = A.boot;
  if (!b.centers.length) return empty("볼 수 있는 센터가 없습니다. 관리자에게 담당 센터를 요청하세요.");
  if (centerGone()) return { main: html`${head({ title: PAPER_SCREENS.find((x) => x.key === want)?.label ?? "문항 입력", cond: cond(want) })}<div class="content">${goneCenter(A.cname)}</div>` };
  if (!A.year) A.year = pickYear(thisSchoolYear(), b.filled); // 올해 자료(성적 줄 · 문항 분석)가 있으면 올해, 없으면 가장 최근 해(1월 1일 빈 화면 막기 — shared/core/year_pick.ts)
  const gone = subjectGone();
  if (A.school && !schoolOf()) A.school = 0;
  if (A.school && schoolOf()) A.level = schoolOf()!.level;
  if (back) again(app, `${A.center}|${A.year}|${A.subject}`);
  if (A.subject && A.listKey !== `${A.center}|${A.year}|${A.subject}`) void loadList(app);
  if (A.subject && A.marksKey !== `${A.center}|${A.year}|${A.subject}`) void loadMarks(app);
  const tab = PAPER_SCREENS.some((x) => x.key === want) ? want : "input";
  if (tab === "input") void loadReady(app); // 시험을 고르기 전에도 [시험지 사진·PDF 올려 분석]을 누를 수 있게(학교 · 시험은 그 창에서 고름)
  if (tab === "input" && picked()) { if (E.key !== keyStr()) void openEditor(app); else ensureStamp(app); if (cameBack(SEEN_IN)) void backToRun(app, () => draftLeft(true).length > 0); void findRun(app); }
  return { main: main(app, tab, cond(tab), why, gone && tab !== "settings") };
}
export const paperLevels = (): string[] => ["중", "고"].filter((l) => schoolsOf().some((s) => s.active && s.level === l));

/** 조건 줄 고르기(shell/naesin.ts): 자동 저장이므로 바로 바꾼다 */
export function paperPick(app: App, fn: () => void): void {
  fn(); savePick(); staleReport(); app.redraw();
}

/** 덜 골랐을 때 본문 안내 한 가지 모양 */
function guide(app: App, tab = ""): TemplateResult {
  const need = naesinNeed(app, !!activeSubjects().length, !!shownSchools().length, A.center); // 없는 것(과목 · 학교)을 상자 하나에 모아
  if (need) return need;
  return html`<div class="card"><div class="empty"><p style="margin:0">조건 줄에서 학교·학년·시험을 고르세요.</p>${tab === "input" || tab === "report" ? paperPicks(app, tab) : nothing}</div></div>`;
}
/** 고르기 전: 문항이 있는 시험(지금 센터 · 학년도 · 과목)을 단추로 — 학교 · 학년 · 시험을 하나씩 고르지 않고 바로 연다(찾기 시험 12-26). 고른 학교 · 학년이 있으면 그것만 */
function paperPicks(app: App, tab: "input" | "report"): TemplateResult | typeof nothing {
  if (A.marksAt !== `${A.center}|${A.year}|${A.subject}`) return nothing;
  const sc = new Map(schoolsOf().map((x) => [x.id, x]));
  const all = (A.marks?.papers ?? []).filter((p) => p.n > 0 && sc.has(p.school_id)), mine = all.filter((p) => !A.school || p.school_id === A.school), rows = mine.length ? mine : all;
  if (!rows.length) return nothing;
  return html`<div class="ana-picks" data-testid="ana-picks"><span class="note">문항이 있는 시험 바로 열기</span>${rows.slice(0, 12).map((p) => html`<a class="btn" href=${paperHref(app, tab === "report" ? "qreport" : "qinput",
    { sc: p.school_id, l: sc.get(p.school_id)!.level, g: p.grade, e: `${p.semester}-${p.period}` })}>${sc.get(p.school_id)!.name} ${p.grade}학년 ${p.semester}학기 ${p.period} · ${p.n}문항</a>`)}${rows.length > 12
    ? html`<a class="lnk" href=${paperHref(app, "qlist")}>기출 시험 목록에서 모두 보기 (${rows.length}개)</a>` : nothing}</div>`;
}

function main(app: App, tab: string, cond: TemplateResult, why?: TemplateResult, gone = false): TemplateResult {
  uploadGuard(); // 어느 화면을 그리든 먼저: 엑셀 창이 연 뒤 시험이 바뀌었으면 닫는다(입력 화면이 아닌 곳으로 옮겨도)
  const ed = can(app, "analysis", "editor"), adm = can(app, "analysis", "admin");
  const isPicked = picked();
  const savedCount = E.rows.filter((r) => r.id > 0).length;
  // 문항 리포트 → 이 시험의 성적 통계 보기 (응시한 학생이 있을 때만 — report.ts hasTakers)
  const toStats = tab === "report" && isPicked && hasTakers() ? html`<a class="btn" href=${withQ(href(app.ws, "naesin", "stats"), {
    c: A.center, y: A.year, s: A.subject, l: A.level, sc: A.school, g: A.grade, e: `${A.sem}-${A.period}`, h: 1,
  })} title="이 시험의 성적 통계 화면으로 갑니다">성적 통계</a>` : nothing; // 문항 리포트 머리 단추 이름을 줄임(뜻은 title — 항목 117 총괄 msg_55b547242b48)

  const inputOk = tab === "input" && isPicked && !E.loading && !E.err;
  // [엑셀로 넣기] · [한글 내려받기]는 짝으로 줄인 이름(긴 이름은 title): 1366 머리 한 줄에 들게 — CI 리눅스 글꼴에서 꺾여 조건 줄이 48px 내려갔다(항목 117 총괄 msg_a953abe0f29f)
  const inputActions = inputOk ? html`
    ${ed ? uploadButton(app, "엑셀로 넣기", E.busy, "엑셀로 문항 모두 바꾸기 — 이 시험에 있던 문항이 엑셀 파일의 문항으로 모두 바뀝니다(미리 보기에서 확인한 뒤)") : nothing}
    ${savedCount ? html`<button class="btn" ?disabled=${E.busy} @click=${() => void downloadHwpx(app)} title="한글 내려받기 — 시험지 한글 파일(.hwpx)을 만들어 내려받습니다">한글 내려받기</button>` : nothing}` : nothing;
  // [시험 삭제]는 자주 쓰는 단추와 떨어뜨려 문항 표 아래 따로(둘러보기 Wk150 — 권한·지우기 전 확인은 그대로)
  const delBtn = tab === "input" && isPicked && !E.loading && !E.err && adm && E.paper
    ? html`<div class="an-danger"><button class="btn bad" ?disabled=${E.busy} @click=${() => void deletePaper(app)}>시험 삭제</button></div>` : nothing;
  // 바뀐 내역은 머리 보조 단추 맨 뒤(항목 117 390 결정). [사용법 안내]는 위 띠 [사용 안내]의 내신 사용법 글로 옮김(msg_7f6aa2614db5)
  const inputLog = tab === "input" && isPicked && !E.loading && !E.err ? html`<button class="btn" ?disabled=${E.busy} @click=${() => openPaperLog(app)}>바뀐 내역</button>` : nothing;

  if (tab !== "settings") staleSettings();
  const aiOn = tab === "input" && ed && (inputOk || !isPicked && !!A.subject && schoolsOf().length > 0), aiNote = aiOn ? aiWhyLine() : nothing;
  const hd = head({
    title: PAPER_SCREENS.find((t) => t.key === tab)?.label ?? "기출 분석",
    cond,
    chips: tab === "input" && isPicked && !E.loading && !E.err ? html`<span class="chip">${savedCount}문항</span>`
      // 내신 설정: 어느 센터에 들어가는지 안내는 본문 위가 아니라 제목 옆 [설명](항목 117 총괄 판정 msg_d25bb3d6a1a7)
      : tab === "settings" && adm && A.boot!.centers.length > 1 && app.ws !== "yonsei" ? qtip(`과목·가져오기·학원 표시 이름은 제목 옆에서 고른 센터(${centerName()})에 들어갑니다. 선택 목록은 전체 센터 공통입니다.`) : undefined,
    // 저장 표시는 내신 성적 입력 · 모의고사와 같은 자리(머리 단추들 바로 앞 — 요구 12). 문항 입력은 표시가 없을 때도 그 자리를 비워 둔다: 표시가 뜨는 순간 단추가 밀리거나 둘째 줄로 꺾이지 않게(전에는 그 때문에 표 위 줄에 두었음 — msg_8d4680aa2bfc)
    save: tab === "settings" && adm ? settingsSave(app) : inputOk && ed && !inReview() ? html`${paperSave(app)}` : undefined,
    // 문항 입력의 주된 일 = [시험지 사진·PDF 올려 분석](짜임 글 Zj4Wq8Rt2Kp6Ym3 4 — 승인 msg_cf40a2eaba08)
    // 문항 리포트는 단추가 넷 · 다섯이라 모두 보조 단추 줄에: 넓은 화면은 맨 뒤 셋, 휴대폰은 한 줄을 밀어서 보고 [보기·인쇄]가 맨 앞(frame.css) — 줄을 나누면 머리가 200px 를 넘음
    primary: gone ? undefined : tab === "stats" && A.subject ? statsActions(app) : aiOn ? aiButton(app) : undefined,
    actions: gone ? undefined : html`${tab === "report" && isPicked ? reportActions(app) : nothing}${toStats}${inputActions}${inputLog}${tab === "report" && isPicked ? reportPrimary(app) : nothing}`,
  });
  // 보던 과목이 꺼졌으면 보던 표를 두되 잠근다(치거나 저장하지 못하게)
  const body = (t: TemplateResult) => html`${hd}<div class="content ana">${gone ? html`${goneNote(A.subject)}<div inert>${t}</div>` : html`${why ?? nothing}${t}`}</div>`;
  if (tab === "settings") return body(adm ? settingsMain(app)
    : html`<div class="card"><div class="empty">내신 설정은 관리 권한이 있는 분만 쓸 수 있습니다.</div></div>`);
  if (!A.subject || !schoolsOf().length) return body(guide(app)); // 학교가 하나라도 있으면(사용 안 함 포함) 목록 · 통계는 그대로 — 남은 시험지가 사라지지 않게
  if (tab === "stats") return body(statsMain(app));
  if (tab === "list") return body(listMain(app, (p: PaperItem, to: OpenTo) => void openFromList(app, p, to)));
  if (!isPicked) return body(html`${aiNote}${guide(app, tab)}`);
  // AI 검수 중에는 아래 문항 표를 접고 한 줄만(어느 표를 고치는지 헷갈리지 않게 — 둘러보기 Wk150)
  // 한글 파일 [단원·난이도 표시]는 머리가 아니라 표 위 줄(짜임 글 4)
  const tags = inputOk && savedCount ? html`<label class="chk" title="켜면 한글 파일의 문항 번호 옆에 확정한 단원·난이도를 적습니다(학생용은 끈 채로)"><input type="checkbox" data-testid="ana-hwpx-tags" .checked=${live(HX.tags)} @change=${(e: Event) => { HX.tags = (e.target as HTMLInputElement).checked; }}>단원·난이도 표시</label>` : nothing;
  // [존칭·오타 검사]도 표 위 줄: 주된 단추 이름이 길어진 뒤(원장님 12-29) 1366 에서 머리가 두 줄로 꺾여 조건 줄이 48px 내려갔다
  const spell = inputOk && ed ? html`<button class="btn" ?disabled=${E.busy} @click=${() => void spellCheck(app)}>존칭·오타 검사</button>` : nothing;
  const top = tags === nothing && spell === nothing ? nothing : html`<div class="an-tools an-tags">${tags}${spell}</div>`;
  return body(tab === "report" ? reportMain(app) : inReview() ? html`${aiCard(app)}<p class="note an-folded">확정하면 여기로 들어갑니다.</p>` : html`${aiCard(app)}${aiNote}${top}${restoreBar(app)}${inputMain(app)}${delBtn}`);
}

/** 따라 보는 분석이 있음(단추를 숨김) */
const aiBusy = (): boolean => !!AIS.runId && !!AIS.got && !["confirmed", "cancelled"].includes(AIS.got.run.status);
function aiState() {
  const full = AIS.ready ? AIS.ready[(picked() ? E.layout : layoutOf()) === "english" ? "english" : "basic"] : null;
  const off = subjectOff(A.subject), hx = AIS.ready?.hwpx ?? null, b = off ? hx : full && hx ? full : null; // 대상 과목이 아니어도 한글 변환만은 됨 — 그것도 못 하면(키·지시문) 끔
  return { off, hx, b };
}
/** 단추가 꺼진 까닭(대상 과목이 아닌 까닭은 단추 옆 글이 따로 말함) */
function aiWhy(): string {
  const { off, b } = aiState();
  return off ? "" : b?.msg ?? (AIS.readyBad ? "AI 준비 상태를 받지 못했습니다. 잠시 뒤 다시 확인합니다." : "");
}
const aiWhyLine = () => (aiWhy() && !aiBusy() ? html`<p class="note" id="ai-why" data-testid="ai-why">[시험지 사진·PDF 올려 분석] ${aiWhy()}</p>` : nothing);

/** [시험지 사진·PDF 올려 분석]: 이 과목 형식의 AI 키·지시문이 없으면(한글 변환 전용도 못 하면) 꺼 두고 까닭을 본문 첫 줄에 글로(aiWhy — 머리에 두면 단추가 둘째 줄로 밀림, 입시 aiBlock 과 같은 방식). 따라 보는 분석이 있으면 숨김
 *  AI 대상 과목이 아니면 까닭을 옆에 글로 보인다(총괄 결정 11). 한글 변환 전용은 대상 과목과 상관없이 쓸 수 있어 그때는 단추를 켜 둔다(검수 Rv286 2차 7) */
function aiButton(app: App): TemplateResult | undefined {
  if (aiBusy()) return undefined;
  const { off, hx, b } = aiState(), why = aiWhy();
  return html`${off ? html`<span class="note" data-testid="ai-subject-off">${off.msg}${hx ? "" : " 한글 변환만 할 수 있습니다."}</span>` : nothing}<button class="btn pri" ?disabled=${E.busy || !AIS.ready || !!b} aria-describedby=${why ? "ai-why" : nothing} title=${b?.msg ?? (AIS.ready ? "시험지 그림을 올려 AI 가 문항을 분석합니다" : AIS.readyBad ? "AI 준비 상태를 받지 못했습니다. 잠시 뒤 다시 확인합니다." : "AI 준비 상태를 확인하는 중…")}
    @click=${() => openAiStart(app)}>시험지 사진·PDF 올려 분석</button>`;
}

/** 기출 시험 목록 줄을 누르면 그 시험의 문항 입력으로(조건 줄 값도 그 시험으로 바뀜) */
async function openFromList(app: App, p: PaperItem, to: OpenTo): Promise<void> {
  const url = paperHref(app, to === "report" ? "qreport" : "qinput", { sc: p.school_id, l: p.level, g: p.grade, e: `${p.semester}-${p.period}` });
  const here = onlyHere();
  if (!(await askLeaveFor(location.hash, url, "다른 시험으로 옮길까요?"))) return;
  here(() => {
    paperPick(app, () => { A.school = p.school_id; A.level = p.level; A.grade = p.grade; A.sem = p.semester; A.period = p.period; });
    location.hash = url;
  });
}
