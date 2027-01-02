// 내신 › [성적](영역 scores_naesin): 왼쪽 = 내신 화면 목록, 머리 조건 줄 = 센터·학년도·과목·학교급·학교·학년·시험 4개 — [기출 분석]과 같이 씀(shell/naesin.ts),
// 본문 = 고른 화면 [성적 입력(바뀐 내역은 머리 단추 → 옆 창) | 성적 통계 | 학교별 점수 변화 | 학생별 점수 변화 | 우수자 명단].
// 주소: #/<작업공간>/naesin/<화면>(옛 #/…/scores/naesin/<탭> 은 route.ts 가 옮김). 작업공간 B는 센터가 하나라 센터 고르기를 두지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { thisSchoolYear } from "../../../shared/core/naesin_calc";
import { pickYear } from "../../../shared/core/year_pick";
import { paperMark } from "../../../shared/core/naesin_pick";
import { href, withQ } from "../../../shared/core/route";
import type { App, View } from "../../../shell/app";
import { goneCenter, goneNote, naesinNeed } from "../../../shell/denied";
import { cameBack, newSeen } from "../../../shell/fresh";
import { head } from "../../../shell/layout";
import { failHere } from "../../../shared/ui/net";
import { autoPick, centerGone, ensureWatch, keyOf, loadBoot, loadList, loadMarks, loadSheet, N, resetN, schoolsOf, subjectGone } from "./state";
import { clearQueue, naesinSave } from "./save";
import { addLinesBtn, inputMain } from "./input";
import { openNaesinLog } from "./log";
import { markStale, resetResults, schoolMain, statsMain, studentMain } from "./results";
import { honorMain, honorPushBtn } from "./honor";

/** 화면 이름(왼쪽 [성적] 묶음과 같은 순서) */
export const NAESIN_SCREENS = [{ key: "input", label: "성적 입력" }, { key: "stats", label: "성적 통계" }, { key: "school", label: "학교별 점수 변화" }, { key: "student", label: "학생별 점수 변화" },
  { key: "honor", label: "우수자 명단" }];

let openedLogHash = "";
const SEEN = newSeen();

/** tab = 주소의 화면 키, cond = 조건 줄, why = 고른 시험을 따라오지 않은 까닭 한 줄(우수자 명단) — shell/naesin.ts 가 정해 넘김 */
export function naesinView(app: App, tab: string, cond: () => TemplateResult, why?: TemplateResult): View {
  if (N.ws !== app.ws) { if (N.ws) clearQueue("작업공간을 바꿔"); resetN(app.ws); resetResults(); }
  // 다른 메뉴에 다녀오면 과목 · 학교 목록과 기록 점을 뒤에서 새로 받는다(보이던 것은 두고 바꿈 — 다른 분이 더한 과목 · 학교가 새로 고칠 때까지 없던 것)
  if (cameBack(SEEN)) N.marksKey = "";
  // 읽기 실패(처음 받기·목록·시험 한 장·첫 화면 기록 점): 까닭 + [다시 시도](그 자리만 다시 받음, #161 — 전에는 글만 있고 다시 시도가 없었다)
  if (N.err) return { main: html`${head({ title: "내신" })}<div class="content">${failHere(N.err, () => { N.err = ""; N.listKey = ""; N.sheetKey = ""; N.marksKey = ""; app.redraw(); })}</div>` };
  if (!N.boot) { void loadBoot(app); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  const b = N.boot;
  if (!b.centers.length) return { main: html`${head({ title: "내신" })}<div class="content"><div class="card"><div class="empty">볼 수 있는 센터가 없습니다. 관리자에게 담당 센터를 요청하세요.</div></div></div>` };
  if (centerGone()) return { main: html`${head({ title: NAESIN_SCREENS.find((t) => t.key === tab)?.label ?? "성적 입력", cond: cond() })}<div class="content">${goneCenter(N.cname)}</div>` };
  if (!N.year) N.year = pickYear(thisSchoolYear(), b.filled); // 올해 성적 줄이 있으면 올해, 없으면 줄이 있는 가장 최근 해(shared/core/year_pick.ts) — 시험만 만들어 둔 해는 세지 않음
  const gone = subjectGone();
  if (N.school && !schoolsOf(N.center).some((s) => s.id === N.school)) N.school = 0;
  if (N.listKey !== `${N.center}|${N.year}`) void loadList(app, false);
  if (N.subject && N.marksKey !== `${N.center}|${N.year}|${N.subject}`) void loadMarks(app);
  // 첫 화면은 기록이 있는 가장 최근 시험으로(덧붙임 9-8): 이 학년도 기록 점을 받을 때까지 시험 한 장을 받지 않는다(빈 시험을 먼저 그리지 않음)
  if (N.auto && N.subject) {
    if (N.marksAt !== `${N.center}|${N.year}|${N.subject}` || !N.marks) return { main: html`<div class="loading">불러오는 중…</div>` };
    if (autoPick(b.filled)) { void loadMarks(app); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  }
  if (N.subject && N.sheetKey !== keyOf()) void loadSheet(app);
  else ensureWatch(app);
  return { main: main(app, tab, cond(), why, gone) };
}

function main(app: App, want: string, cond: TemplateResult, why?: TemplateResult, gone = false): TemplateResult {
  // 옛 주소 #/…/naesin/log 는 성적 입력으로 열고 바뀐 내역 옆 창을 띄운다
  const fromLog = want === "log";
  const tab = NAESIN_SCREENS.some((t) => t.key === want) ? want : "input";
  const scr = NAESIN_SCREENS.find((t) => t.key === tab)!.label;
  if (fromLog && N.sheet && !N.loading && openedLogHash !== location.hash) {
    openedLogHash = location.hash;
    queueMicrotask(() => openNaesinLog(app));
  } else if (!fromLog) openedLogHash = "";

  const logBtn = N.subject && tab === "input"
    ? html`<button class="btn" @click=${() => openNaesinLog(app)}>바뀐 내역</button>` : nothing;
  // 성적 통계 → 이 시험의 문항 리포트 보기 (marks.papers 가 null 이 아니고 해당 시험에 문항 기록이 있을 때만)
  const pm = tab === "stats" ? paperMark(N.marks, { sem: N.sem, period: N.period, school: N.school || undefined, grade: N.grade || undefined }) : null;
  const toReport = pm?.n ? html`<a class="btn" href=${withQ(href(app.ws, "naesin", "qreport"), {
    c: N.center, y: N.year, s: N.subject, sc: N.school || pm.school_id, g: N.grade || pm.grade, e: `${N.sem}-${N.period}`,
  })}>문항 리포트 보기</a>` : nothing;

  // 건수는 머리에 두지 않는다(숫자 카드 '응시'와 겹침 — 항목 117 B). 함께 보는 분만
  const chips = tab === "input" && N.viewers.length
    ? html`<span class="hcount" title="이 시험을 지금 열어 둔 분">지금 같이 보는 분: ${N.viewers.join(", ")}</span>` : undefined;
  const hd = head({
    title: scr, cond, chips,
    primary: gone ? undefined : tab === "input" && N.subject ? addLinesBtn(app) : tab === "honor" && N.subject ? honorPushBtn(app) : undefined,
    actions: gone ? undefined : html`${toReport}${logBtn}`,
    save: tab === "input" && N.subject ? naesinSave(app) : undefined,
  });
  // 과목이 없으면 안내 상자 하나(학교도 없으면 같은 상자에). 학교만 없으면 화면은 그대로 두고 성적 입력 표의 빈 줄이 안내한다(input.ts) — 학교 없이 남은 옛 기록을 가리지 않게
  if (!N.subject) return html`${hd}<div class="content">${naesinNeed(app, false, schoolsOf(N.center).length > 0, N.center)}</div>`;
  // 보던 과목이 꺼졌으면 보던 표를 두되 잠근다(치거나 저장하지 못하게). 미는 상자는 잠근 것 밖에 둔다(잠근 것 위에서도 바퀴로 밀어 봄)
  const body = (t: TemplateResult) => gone ? html`${hd}<div class="content">${goneNote(N.subject)}<div class="nr-gone" inert>${t}</div></div>` : html`${hd}${t}`;
  if (tab === "stats") return body(statsMain(app, why));
  if (tab === "school") return body(schoolMain(app));
  if (tab === "student") return body(studentMain(app));
  if (tab === "honor") return body(honorMain(app, why));
  markStale();
  const s = N.sheet;
  if (!s || N.loading) return html`${hd}<div class="loading">불러오는 중…</div>`;
  return body(inputMain(app, s.rows));
}
