// 내신 › [성적](영역 scores_naesin): 왼쪽 = 내신 화면 목록, 머리 조건 줄 = 센터·학년도·과목·학교(학교급 포함)·학년·시험 4개 — [기출 분석]과 같이 씀(둘 다 shell/naesin.ts),
// 본문 = 고른 화면 [성적 입력(바뀐 내역은 머리 단추) | 통계 | 학교별 추이 | 학생별 추이 | 우수자 이미지].
// 원본 학생 성적 모드의 사이드바(B-44)·성적 입력(V-09)·통계(V-10)·학교별 추이(V-11)·학생별 추이(V-12)·우수자 이미지(V-13)·변경 기록(V-14). 탭 순서는 원본과 같음.
// 주소: #/<작업공간>/naesin/<화면>(옛 #/…/scores/naesin/<탭> 은 route.ts 가 옮김). 작업공간 B는 센터가 하나라 센터 고르기를 두지 않는다(57번 4절).
import { html, nothing, type TemplateResult } from "lit-html";
import { thisSchoolYear } from "../../../shared/core/naesin_calc";
import { href } from "../../../shared/core/route";
import type { App, View } from "../../../shell/app";
import { head } from "../../../shell/layout";
import { ensureWatch, keyOf, loadBoot, loadList, loadSheet, N, resetN, schoolsOf, subjectsOf } from "./state";
import { clearQueue, naesinSave } from "./save";
import { inputMain } from "./input";
import { logMain } from "./log";
import { markStale, resetResults, schoolMain, statsMain, studentMain } from "./results";
import { honorMain } from "./honor";
import { naesinHelp } from "./help";

/** 화면 이름(왼쪽 [성적] 묶음과 같은 순서). log = 바뀐 내역(성적 입력 머리 단추로 엶) */
export const NAESIN_SCREENS = [{ key: "input", label: "성적 입력" }, { key: "stats", label: "통계" }, { key: "school", label: "학교별 추이" }, { key: "student", label: "학생별 추이" },
  { key: "honor", label: "우수자 이미지" }];
const LOG = { key: "log", label: "바뀐 내역" };

/** tab = 주소의 화면 키, cond = 조건 줄(둘 다 shell/naesin.ts 가 정해 넘김) */
export function naesinView(app: App, tab: string, cond: () => TemplateResult): View {
  if (N.ws !== app.ws) { if (N.ws) clearQueue("작업공간을 바꿔"); resetN(app.ws); resetResults(); }
  if (N.err) return { main: html`${head({ title: "내신" })}<div class="content"><div class="card"><div class="empty">${N.err}</div></div></div>` };
  if (!N.boot) { void loadBoot(app); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  const b = N.boot;
  if (!b.centers.length) return { main: html`${head({ title: "내신" })}<div class="content"><div class="card"><div class="empty">볼 수 있는 센터가 없습니다. 원장님께 담당 센터를 요청하세요.</div></div></div>` };
  if (!b.centers.some((c) => c.id === N.center)) N.center = b.centers[0].id;
  if (!N.year) N.year = Math.max(thisSchoolYear(), ...b.years);
  const subs = subjectsOf(N.center);
  if (!subs.some((s) => s.name === N.subject)) N.subject = subs[0]?.name ?? "";
  if (N.school && !schoolsOf(N.center).some((s) => s.id === N.school)) N.school = 0;
  if (N.listKey !== `${N.center}|${N.year}`) void loadList(app);
  if (N.subject && N.sheetKey !== keyOf()) void loadSheet(app);
  else ensureWatch(app); // 다른 메뉴에 다녀오면 멈춘 5초 확인·함께 보는 중을 다시 켬(4-B 검수 D)
  return { main: main(app, tab, cond()) };
}

function main(app: App, want: string, cond: TemplateResult): TemplateResult {
  const tab = want === LOG.key || NAESIN_SCREENS.some((t) => t.key === want) ? want : "input";
  const scr = tab === LOG.key ? `성적 입력 › ${LOG.label}` : NAESIN_SCREENS.find((t) => t.key === tab)!.label;
  const logBtn = N.subject && (tab === "input" || tab === LOG.key)
    ? html`<a class="btn" href=${href(app.ws, "naesin", tab === LOG.key ? "input" : LOG.key)}>${tab === LOG.key ? "성적 입력으로" : LOG.label}</a>` : nothing;
  const hd = head({
    title: scr, cond, // 제목 = 화면 이름(무엇을 보는지는 조건 줄 — 화면_기준 3장 3번)
    // 바뀐 내역은 왼쪽 목록에 없는 갈래 화면이라 제목이 '성적 입력'으로 남는다 — 지금 어디인지 칩으로(마지막 검수 낮음-1)
    chips: tab === LOG.key || N.viewers.length ? html`${tab === LOG.key ? html`<span class="chip" data-testid="branch">${LOG.label}</span>` : nothing}${N.viewers.length ? html`<span class="chip info" title="같은 시험을 보고 있는 분">함께 보는 중: ${N.viewers.join(", ")}</span>` : nothing}` : undefined,
    actions: html`${logBtn}<button class="btn" @click=${naesinHelp}>사용법 안내</button>`,
    save: tab === "input" && N.subject ? naesinSave(app) : undefined,
  });
  if (!N.subject) return html`${hd}<div class="content"><div class="card"><div class="empty">과목이 없습니다. 관리 권한이 있는 분이 과목을 만들면 보입니다.</div></div></div>`;
  if (tab === "stats") return html`${hd}${statsMain(app)}`;
  if (tab === "school") return html`${hd}${schoolMain(app)}`;
  if (tab === "student") return html`${hd}${studentMain(app)}`;
  if (tab === "honor") return html`${hd}${honorMain(app)}`;
  markStale(); // 입력·기록 탭에 있으면 결과 탭을 다시 열 때 새로 받음
  const s = N.sheet;
  if (!s || N.loading) return html`${hd}<div class="loading">불러오는 중…</div>`;
  return html`${hd}${tab === "log" ? logMain(app) : inputMain(app, s.rows)}`;
}
