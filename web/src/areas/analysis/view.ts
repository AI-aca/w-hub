// 내신 › [기출 분석](영역 analysis): 왼쪽 = 내신 화면 목록(shell/naesin.ts), 머리 조건 줄 = 센터·학년도·과목·학교(학교급 포함)·학년·시험 4개 — [성적] 묶음과 같이 씀(shell/naesin.ts),
// 본문 = 고른 화면 [문항 입력 | 문항 리포트 | 출제 통계 | 기출 시험 목록 | 내신 설정(관리)]. 원본 내신 사이트 '문항 분석' 모드(53번 V-03~V-08·B-08~B-43).
// 주소: #/<작업공간>/naesin/q…(route.ts PAPER_KEYS, 옛 #/…/analysis/<탭> 은 옮김). 영역이 꺼져 있으면(ready=false) 그 묶음이 보이지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { go } from "../../shared/core/route";
import { LEVEL_NAME } from "../../shared/core/paper_calc";
import { thisSchoolYear } from "../../shared/core/naesin_calc";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { A, activeSubjects, centerName, keyStr, loadBoot, loadList, type PaperItem, picked, resetA, savePick, schoolOf, schoolsOf } from "./state";
import { E, ensureStamp, leaveOk, openEditor } from "./editor";
import { inputMain } from "./input";
import { reportMain, staleReport } from "./report";
import { listMain, statsMain } from "./stats";
import { settingsMain } from "./settings";
import { analysisHelp } from "./help";
import "./analysis.css";

/** 화면 이름(왼쪽 [기출 분석] 묶음과 같은 순서). key = 이 파일의 탭 키, 주소 키는 route.ts PAPER_KEYS(q…) */
export const PAPER_SCREENS = [{ key: "input", label: "문항 입력" }, { key: "report", label: "문항 리포트" }, { key: "stats", label: "출제 통계" }, { key: "list", label: "기출 시험 목록" },
  { key: "settings", label: "내신 설정", admin: true }];

/** want = 이 파일의 탭 키(shell/naesin.ts 가 주소에서 바꿔 넘김), cond = 조건 줄(shell/naesin.ts 가 그림) */
export function analysisView(app: App, want: string, cond: (tab: string) => TemplateResult): View {
  if (A.ws !== app.ws) resetA(app.ws);
  const empty = (msg: string) => ({ main: html`${head({ crumb: "내신 › 기출 분석", title: "기출 분석" })}<div class="content"><div class="card"><div class="empty">${msg}</div></div></div>` });
  if (A.err && !A.boot) return empty(A.err);
  if (!A.boot) { void loadBoot(app); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  const b = A.boot;
  if (!b.centers.length) return empty("볼 수 있는 센터가 없습니다. 원장님께 담당 센터를 요청하세요.");
  if (!b.centers.some((c) => c.id === A.center)) A.center = b.centers[0].id;
  if (!A.year) A.year = thisSchoolYear();
  const subs = activeSubjects();
  if (!subs.some((s) => s.name === A.subject)) A.subject = subs.length === 1 ? subs[0].name : (subs[0]?.name ?? "");
  const lvls = paperLevels();
  if (!lvls.includes(A.level)) A.level = lvls.length === 1 ? lvls[0] : (schoolOf()?.level ?? lvls[0] ?? "");
  if (A.school && (!schoolOf() || schoolOf()!.level !== A.level)) A.school = 0;
  if (A.subject && A.listKey !== `${A.center}|${A.year}|${A.subject}`) void loadList(app);
  const tab = PAPER_SCREENS.some((x) => x.key === want) ? want : "input";
  if (tab === "input" && picked()) { if (E.key !== keyStr()) void openEditor(app); else ensureStamp(app); }
  return { main: main(app, tab, cond(tab)) };
}
/** 학교가 있는 학교급(중·고) */
export const paperLevels = (): string[] => ["중", "고"].filter((l) => schoolsOf().some((s) => s.active && s.level === l));

/** 조건 줄 고르기(shell/naesin.ts): 저장 안 된 문항 입력이 있으면 먼저 묻는다(B-28) */
export async function paperPick(app: App, fn: () => void): Promise<void> {
  if (!(await leaveOk())) { app.redraw(); return; }
  fn(); savePick(); staleReport(); app.redraw();
}

/** 아직 고를 것이 남았을 때 안내(원본 guideHtml, B-68) — 고르는 곳은 머리의 조건 줄 */
function guide(): TemplateResult {
  if (!activeSubjects().length) return html`<div class="an-guide"><h3>이 센터에 사용 중인 과목이 없습니다</h3><p>내신 설정(관리)에서 과목을 추가해 주세요.</p></div>`;
  if (!schoolsOf().some((s) => s.active)) return html`<div class="an-guide"><h3>이 센터에 등록된 학교가 없습니다</h3><p>관리 › 센터·학교에서 학교를 추가해 주세요.</p></div>`;
  const sc = schoolOf();
  const steps: [string, string, boolean][] = [["학년도", `${A.year}학년도`, true], ["과목", A.subject, !!A.subject],
    ["학교", sc ? `${sc.name}(${LEVEL_NAME(sc.level)})` : "", !!sc], ["학년", A.grade ? `${A.grade}학년` : "", !!A.grade], ["시험", A.sem ? `${A.sem}학기 ${A.period}` : "", !!A.sem]];
  const next = steps.find((x) => !x[2]);
  return html`<div class="an-guide"><h3>조건 줄에서 학교·학년·시험을 고르세요</h3>
    <p>${next ? html`지금 <b>${next[0]}</b>${["시험", "과목"].includes(next[0]) ? "을" : "를"} 고를 차례입니다. ` : nothing}학년도 → 과목 → 학교 → 학년 → 시험(학기·중간/기말) 순서로 고르면 내용이 나타납니다.</p>
    <ol>${steps.map(([k, v, ok], i) => html`<li class=${ok ? "ok" : next && next[0] === k ? "now" : ""}><span>${ok ? "✓" : i + 1}</span><b>${k}</b><em>${ok ? v : "고르기 전"}</em></li>`)}</ol></div>`;
}

function main(app: App, tab: string, cond: TemplateResult): TemplateResult {
  const adm = can(app, "analysis", "admin");
  const sc = schoolOf();
  const title = picked() ? `${sc?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period}고사` : `${A.year}학년도 기출 분석`;
  const scr = PAPER_SCREENS.find((t) => t.key === tab)?.label ?? "";
  const hd = head({
    crumb: `내신 › 기출 분석 › ${scr}`, title, cond,
    actions: html`<button class="btn" @click=${analysisHelp}>사용법 안내</button>`,
  });
  const body = (t: TemplateResult) => html`${hd}<div class="content ana">${t}</div>`;
  if (tab === "settings") return body(adm ? html`${A.boot!.centers.length > 1 && app.ws !== "yonsei" ? html`<p class="note">과목·가져오기·학원 표시 이름은 조건 줄에서 고른 센터(${centerName()})에 들어갑니다. 선택 목록은 모든 센터 공통입니다.</p>` : nothing}${settingsMain(app)}`
    : html`<div class="card"><div class="empty">내신 설정은 관리 권한이 있는 분만 쓸 수 있습니다.</div></div>`);
  if (!A.subject) return body(guide());
  if (tab === "stats") return body(statsMain(app));
  if (tab === "list") return body(listMain(app, (p: PaperItem) => void openFromList(app, p)));
  if (!picked()) return body(guide());
  return body(tab === "report" ? reportMain(app) : inputMain(app));
}

/** 시험 목록 줄을 누르면 그 시험을 골라 문항 리포트로(B-36) */
async function openFromList(app: App, p: PaperItem): Promise<void> {
  await paperPick(app, () => { A.school = p.school_id; A.level = p.level; A.grade = p.grade; A.sem = p.semester; A.period = p.period; });
  go(app.ws, "naesin", "qreport");
}
