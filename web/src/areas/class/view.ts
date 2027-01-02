// 실전특강(위 메뉴): 왼쪽 = 위 칸 과정·학기 고르기(cond.ts classTop, 왼쪽이 접히면 조건 줄 맨 앞) + 화면을 묶음 셋 [수업]·[성적]·[운영]
//   + 아래 칸 '실전특강 설정'(관리)으로(docs/화면_기준.md 1-2, 화면 뼈대 2절), 본문 = 고른 화면.
// 주소: #/weiz/class/<학기 id>/<화면>  화면 = overview · summary·detail(시간표 안쪽 탭) · math·science(진도 안쪽 탭) · roster · week(옛 input · status) · dash·rank·care(평가 안쪽 탭, 옛 focus · alerts) ·
//       report · setup·rules(실전특강 설정 안쪽 탭). 안쪽 탭은 inner.ts. [업무 일정](tasks)은 원장님 결정(2026-12-10)으로 없앰 — 그 주소는 수업 현황으로.
// 시간표·진도·학생은 '수업' 권한, 평가(성적 입력·입력 현황·평가 설정)는 '실전특강 평가' 권한(scores_weekly). 둘은 따로 줄 수 있다.
import { html, nothing, type TemplateResult } from "lit-html";
import { href, parseRoute, replaceHash } from "../../shared/core/route";
import { failHere } from "../../shared/ui/net";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { settle } from "../../shell/settle";
import { head, screenNav, sideFolded } from "../../shell/layout";
import { areaName, deniedMain, unknownScreen } from "../../shell/denied";
import { areaOn, loadMeta, loadRoster, loadTerm, moves, reset, S, terms } from "./state";
import { classCond, classTop, dashPart, EVC, metaFail, pickTerm, setupHref } from "./cond";
import { calendarMain, overviewMain } from "./overview";
import { INNER, innerTabs } from "./inner";
import { detailMain, summaryMain, teacherMain } from "./timetable";
import { planMain } from "./plan";
import { rosterMain } from "./roster";
import { incidentsMain, requestsMain } from "./notes";
import { letterMain, syllabusMain } from "./syllabus";
import { setupMain } from "./setup";
import { clearWeekQueue, weekMain } from "./week";
import { rulesMain } from "./rules";
import { dashMain } from "./dash";
import { refreshClass, seenClass } from "./enter";
import { reportMain, reportSendMain } from "./report";
import { careBadge, careMain, oldCareHref } from "./care";
import { rankMain } from "./rank";
import { outLinks } from "./links";

type Need = "viewer" | "editor" | "admin";
/** 왼쪽 화면 목록(9개, group '' = 바닥에 붙은 아래 칸). inner = 안쪽 탭 묶음(inner.ts) — 그 묶음의 탭 하나라도 볼 수 있으면 보이고, 누르면 볼 수 있는 첫 탭으로 */
const SCREENS: { key: string; label: string; group: string; icon: string; area: string; need: Need; inner?: keyof typeof INNER }[] = [
  // 짜임 글 2절(총괄 답 12-20): 묶음 셋 — 수업 · 성적 · 운영, 맨 아래 실전특강 설정. 특이사항·요청은 화면을 만들 때 운영 묶음에 넣는다
  { key: "overview", label: "수업 현황", group: "수업", icon: "dashboard", area: "class", need: "viewer", inner: "overview" },
  { key: "summary", label: "시간표", group: "수업", icon: "calendar", area: "class", need: "viewer", inner: "timetable" },
  { key: "math", label: "진도·계획", group: "수업", icon: "sigma", area: "class", need: "viewer", inner: "plan" },
  // 주간 기록(짜임 문서 1절): 옛 성적 입력 · 입력 현황을 합친 화면(보기 이번 주 · 항목별 · 입력 현황). 옛 주소 input · status 는 classView 가 이리로 보낸다
  { key: "week", label: "주간 기록", group: "성적", icon: "pencil", area: "scores_weekly", need: "viewer" },
  // 평가: 반 명단 · 합친 석차 · 관리 대상(옛 평가 대시보드 · 집중관리 · 과목 경보). 옛 주소 focus · alerts 는 관리 대상의 같은 거르기로
  { key: "dash", label: "평가 기록 대시보드", group: "성적", icon: "trend", area: "scores_weekly", need: "viewer", inner: "eval" },
  { key: "report", label: "학생 리포트", group: "성적", icon: "doc", area: "scores_weekly", need: "viewer", inner: "report" },
  { key: "roster", label: "학생·반편성", group: "운영", icon: "users", area: "class", need: "viewer" },
  { key: "incidents", label: "특이사항·요청", group: "운영", icon: "bell", area: "class", need: "viewer", inner: "notes" },
  { key: "setup", label: "실전특강 설정", group: "", icon: "gear", area: "class", need: "admin", inner: "settings" },
];
const NEED_KO: Record<Need, string> = { viewer: "보기", editor: "입력", admin: "관리" };
const innerOk = (app: App, g: keyof typeof INNER) => INNER[g].filter((t) => areaOn(app, t.area, t.need));
/** 볼 수 있는 화면 목록(안쪽 탭 묶음은 볼 수 있는 첫 탭을 주소 키로) */
const screensFor = (app: App) => SCREENS.flatMap((s) => {
  if (!s.inner) return areaOn(app, s.area, s.need) ? [s] : [];
  const ok = innerOk(app, s.inner);
  return ok.length ? [{ ...s, key: ok[0].key }] : [];
});
/** 주소 키 → 왼쪽에서 켜 둘 화면(안쪽 탭이면 그 묶음 화면) */
const navKey = (app: App, screen0: string): string => {
  const screen = screen0 === "science" ? "math" : screen0; // 진도의 과학 분야 주소
  for (const s of SCREENS) if (s.inner && INNER[s.inner].some((t) => t.key === screen)) return innerOk(app, s.inner)[0]?.key ?? screen;
  return screen;
};
/** 이 사람이 열 수 있는 주소 키(왼쪽 화면 + 안쪽 탭 전부) */
const openable = (app: App): string[] => [...SCREENS.filter((s) => !s.inner && areaOn(app, s.area, s.need)).map((s) => s.key), ...(areaOn(app, "class") ? ["science"] : []),
  ...(Object.keys(INNER) as (keyof typeof INNER)[]).flatMap((g) => innerOk(app, g).map((t) => t.key))];

export function classView(app: App): View {
  if (S.ws !== app.ws) { if (S.ws) clearWeekQueue("작업공간을 바꿔"); reset(app.ws); }
  seenClass(app.route.parts);
  // 과정·학기를 받기 전·못 받았을 때도 왼쪽은 그린다(위 칸에 '…' 또는 까닭 + [다시 시도])
  if (!S.meta && !S.metaErr) { void loadMeta(app); return { side: sideNav(app, app.route.parts[1] ?? ""), main: html`<div class="loading">불러오는 중…</div>` }; }
  if (S.metaErr) return { side: sideNav(app, app.route.parts[1] ?? ""), main: html`${head({ title: "실전특강" })}<div class="content">${sideFolded() ? metaFail(app) : nothing}</div>` }; // 왼쪽 위 칸이 보이면 실패 표시는 거기 한 곳
  const m = S.meta!;
  const mine = screensFor(app);
  const [termPart, want0, p1, p2] = app.route.parts;
  // 옛 실전특강 성적표 주소(mock) → 모의고사 시험 목록(성적표·종합성적은 모의고사 한 곳 — 짜임 글 3절, 총괄 결정 12-19)
  if (want0 === "mock") { replaceHash(href(app.ws, "mock")); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  // 없앤 '모의고사 점수' 화면 주소(원장님 12-31) → 모의고사 › 성적 입력(번호 0 = 그 메뉴가 고르는 첫 시험)
  if (want0 === "mockscore") { replaceHash(href(app.ws, "mock", "0", "input")); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  // 옛 집중관리 · 과목 경보 주소(홈 카드 · 즐겨찾기) → 평가 › 관리 대상의 같은 거르기(학기를 받은 뒤 — 아래 screen === "care")
  const oldCare = want0 === "focus" || want0 === "alerts";
  // 옛 주소(성적 입력 input/<회차>/<반> · 입력 현황 status)는 주간 기록 화면으로 친다 — 학기를 받은 뒤 같은 보기로 보낸다(아래 screen === "week")
  const want = want0 === "input" || want0 === "status" ? "week" : oldCare ? "care" : want0;
  const screen = openable(app).includes(want) ? want : mine[0]?.key ?? "overview";
  // 권한 없는 화면·없는 화면 주소를 직접 열면 말없이 첫 화면으로 보내지 않고 안내한다(품질 97 재검수 1-5·X-2). 안쪽 탭 주소도 화면으로 친다
  const known: { label: string; area: string; need: Need } | undefined = SCREENS.find((s) => !s.inner && s.key === want)
    ?? (Object.values(INNER) as { key: string; label: string; area: string; need: Need }[][]).flat().find((t) => t.key === want);
  const deny = want && !openable(app).includes(want) ? (known ? "perm" : "missing") : null;
  const wantTerm = Number(termPart) || 0;
  const term = m.terms.find((t) => t.id === wantTerm) ?? null;
  // 주소의 학기가 없거나(지웠음) 이 분이 볼 수 없는 과정의 학기면 말없이 다른 학기로 보내지 않고 알린다(denied 와 같은 원칙). 학기 번호가 없는 주소만 기본 학기로
  const hasT = (id: number) => m.terms.some((t) => t.course_id === id);
  const first = m.courses.find((c) => c.active && hasT(c.id)) ?? m.courses.find((c) => c.active) ?? m.courses[0];
  // 학기가 없는 과정을 고른 주소(c<과정 id>, cond.ts pick): 그 과정이 골라진 채 설정 화면 — 학기 [+ 추가]가 그 과정에 붙는다(#183 검수 2). 학기가 생겼으면 그 과정의 기본 학기로
  const cPart = /^c(\d+)$/.exec(termPart ?? "")?.[1];
  const cOnly = cPart ? m.courses.find((c) => c.id === Number(cPart)) : undefined;
  if (cOnly) {
    const t = pickTerm(m.terms.filter((x) => x.course_id === cOnly.id));
    if (t) { replaceHash(href(app.ws, "class", String(t.id), screen)); return { side: sideNav(app, screen), main: html`<div class="loading">불러오는 중…</div>` }; }
    if (S.courseId !== cOnly.id) EVC.cls = 0;
    S.courseId = cOnly.id; S.termId = 0;
    return { side: sideNav(app, "setup"), main: can(app, "class", "admin") ? setupMain(app)
      : html`${head({ title: "실전특강", cond: classCond(app) })}<div class="content"><div class="empty">이 과정에 아직 학기가 없습니다. 관리자에게 요청하세요.</div></div>` };
  }
  if (!term && wantTerm) {
    const t = first ? pickTerm(m.terms.filter((x) => x.course_id === first.id)) : undefined;
    S.courseId = t?.course_id ?? first?.id ?? 0; S.termId = 0;
    const back = t ? { href: href(app.ws, "class", String(t.id), screen), label: "기본 학기로 가기" } : { href: href(app.ws, "home"), label: "홈으로 가기" };
    return { side: sideNav(app, screen), main: html`${head({ title: "실전특강" })}<div class="content"><div class="card"><div class="empty">이 주소의 학기(번호 ${wantTerm})를 찾을 수 없습니다. 삭제한 학기이거나 볼 수 없는 과정의 학기입니다.
      <div style="margin-top:var(--sp-3)"><a class="btn" href=${back.href}>${back.label}</a></div></div></div></div>` };
  }
  if (!term) {
    const t = first ? pickTerm(m.terms.filter((x) => x.course_id === first.id)) : undefined;
    if (t) { settle(app, href(app.ws, "class", String(t.id), deny ? want : screen)); return { main: html`<div class="loading">불러오는 중…</div>` }; }
    S.courseId = first?.id ?? 0; S.termId = 0;
    // 과정·학기가 없을 때 [평가·경보 기준] 탭을 누르면 아무 일 없이 [과정·반]에 남지 않고, 그 탭에서 까닭과 할 일을 보인다(누름 점검 무반응)
    if (want === "rules" && can(app, "scores_weekly", "admin")) return { side: sideNav(app, "setup"), main: html`${head({ cond: classCond(app), title: "실전특강 설정", tabs: innerTabs(app, "settings"), tab: "rules" })}
      <div class="content"><div class="card"><div class="empty">평가·경보 기준은 과정과 학기가 있어야 정할 수 있습니다. [과정·반] 탭에서 과정과 학기를 먼저 만드세요.</div></div></div>` };
    return { side: sideNav(app, "setup"), main: can(app, "class", "admin") ? setupMain(app) : html`${head({ title: "실전특강", cond: classCond(app) })}<div class="content"><div class="empty">아직 과정·학기가 없습니다. 관리자에게 요청하세요.</div></div>` };
  }
  if (S.termId !== term.id) { if (S.courseId !== term.course_id) EVC.cls = 0; S.termId = term.id; S.courseId = term.course_id; S.term = null; S.termErr = ""; moves.n++; } // 반은 과정마다 달라 과정이 바뀌면 고른 반을 비움
  // 실패한 뒤에는 다시 부르지 않는다(그리기마다 요청·알림이 되풀이되던 것) — [다시 시도]가 termErr 를 비우면 다시 부른다
  if (!S.term && S.termLoading !== term.id && !S.termErr) void loadTerm(app, term.id);
  if (screen === "roster" && (S.rosterCourse !== S.courseId || S.rosterTerm !== S.termId)) { S.roster = null; S.rosterErr = ""; void loadRoster(app, S.courseId); }

  refreshClass(app, screen); // 다시 들어왔으면 위 셋을 뒤에서 새로

  let main: TemplateResult;
  if (deny) {
    const first = mine[0];
    const back = first ? { href: href(app.ws, "class", String(term.id), first.key), label: `‘${first.label}’ 화면으로 가기` } : { href: href(app.ws, "home"), label: "홈으로 가기" };
    // 없는 화면 판정·안내는 모든 메뉴가 shell/denied.ts unknownScreen 하나로(미리 훑기 ②)
    const allKeys = [...SCREENS.filter((s) => !s.inner).map((s) => s.key), ...Object.values(INNER).flat().map((t) => t.key)];
    main = deny === "perm" && known && can(app, known.area, known.need)
      ? deniedMain({ kind: "soon", msg: `‘${areaName(app, known.area) ?? "수업"}’ 영역이 꺼져 있어 ‘${known.label}’ 화면을 열 수 없습니다. 원장님이 관리의 [메뉴 켜기·끄기]에서 켤 수 있습니다.`, go: back })
      : deny === "perm" && known
      ? deniedMain({ kind: "perm", msg: `‘${known.label}’ 화면은 ‘${areaName(app, known.area) ?? (known.area === "class" ? "수업" : "성적·실전특강")}’ ${NEED_KO[known.need]} 권한이 있는 분만 볼 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.`, go: back })
      : unknownScreen("실전특강", want, allKeys, back) ?? html``;
    return { side: sideNav(app, ""), main };
  }
  if (screen === "setup") main = setupMain(app);
  else if (screen === "roster") main = rosterMain(app);
  else if (screen === "incidents") main = incidentsMain(app);
  else if (screen === "requests") main = requestsMain(app);
  else if (!S.term) main = S.termErr ? html`<div class="content">${failHere(S.termErr, () => { S.termErr = ""; app.redraw(); })}</div>` : html`<div class="loading">불러오는 중…</div>`;
  else if (screen === "summary") main = summaryMain(app);
  else if (screen === "detail") main = detailMain(app);
  else if (screen === "byteacher") main = teacherMain(app, p1);
  else if (screen === "calendar") main = calendarMain(app, p1);
  else if (screen === "math" || screen === "science") main = planMain(app, screen === "math" ? "수학" : "과학");
  else if (screen === "syllabus") main = syllabusMain(app);
  else if (screen === "letter") main = letterMain(app, p1, p2);
  else if (screen === "week" && want !== want0) {
    // 옛 주소: 회차가 든 주 · 그 반 · 그 칸의 과목(회차·반이 없거나 틀리면 주간 기록 처음 보기)
    const old = want0 === "input" ? S.term.sessions.find((x) => x.id === Number(p1)) : undefined;
    const cell = old?.cells.find((c) => c.class_id === Number(p2));
    // 옛 입력 현황 ?only=1|0(홈 '실전특강 성적 미입력' 카드에서 연 길)은 '보는 칸' 내 칸만 · 모든 칸으로(반 · 과목 0 = 첫 칸)
    const only = parseRoute().q.only;
    replaceHash(want0 === "status" ? href(app.ws, "class", String(term.id), "week", "fill", ...(only === "1" || only === "0" ? ["0", "0", only === "1" ? "mine" : "all"] : []))
      : cell ? href(app.ws, "class", String(term.id), "week", "now", String(cell.class_id), String(cell.subject_id ?? 0), `s${old!.id}`) : href(app.ws, "class", String(term.id), "week"));
    main = html`<div class="loading">불러오는 중…</div>`;
  } else if (screen === "week") main = weekMain(app, app.route.parts.slice(2));
  else if (screen === "rules") main = rulesMain(app);
  else if (screen === "dash") main = dashMain(app, p1, p2);
  else if (screen === "rank") main = rankMain(app, p1);
  else if (screen === "report") main = reportMain(app, p1, p2);
  else if (screen === "reportsend") main = reportSendMain(app, p1, p2);
  else if (screen === "care" && oldCare) {
    replaceHash(oldCareHref(app, want0, p1));
    main = html`<div class="loading">불러오는 중…</div>`;
  } else if (screen === "care") main = careMain(app, app.route.parts.slice(2));
  else main = overviewMain(app);
  return { side: sideNav(app, screen), main };
}

/** 평가 화면 주소에 고른 반을 붙인다(화면을 옮겨도 반이 이어지고 주소에 남음, 미리 훑기 ⑥). 성적표는 <회차>/<반>(0 = 마지막 회차) */
const evPart = (key: string): string[] => key === "dash" ? dashPart() : []; // 학생 리포트는 만든 리포트 목록부터

/** 왼쪽 = 위 칸 과정·학기(cond.ts classTop) + 화면 목록(묶음 [수업]·[성적 입력]·[성적 보기·보내기] + 아래 칸 '실전특강 설정').
 *  과정·학기를 받기 전에는 주소의 학기 번호로 길을 만든다(그 사이 눌러도 같은 학기로) */
function sideNav(app: App, screen: string): TemplateResult {
  const mine = screensFor(app);
  const tid = S.termId || (S.meta ? 0 : Number(app.route.parts[0]) || 0);
  // 학기가 없을 때: 설정은 지금 과정의 설정(학기 없는 과정은 c<과정 id>). 그 밖의 화면은 —
  //   지금 과정에 학기가 있으면(학기를 찾을 수 없는 주소) class/0/<화면> = 기본 학기로 가는 길(#183 검수 5)
  //   지금 과정에 학기가 없으면(빈 자료·학기 없는 과정) 갈 곳이 없어 링크가 아니라 흐린 줄 + 까닭(위 칸의 '과정·학기를 만드는 길'과 한 짜임, 누름 점검)
  const noTerm = !!S.meta && !tid && !terms().length;
  const link = (s: (typeof mine)[number]) => ({
    off: noTerm && s.key !== "setup" ? "과정과 학기가 있어야 열립니다. 실전특강 설정에서 만듭니다." : undefined,
    href: tid ? href(app.ws, "class", String(tid), s.key, ...evPart(s.key)) : s.key === "setup" ? setupHref(app) : href(app.ws, "class", "0", s.key), label: s.label, icon: s.icon, on: s.key === navKey(app, screen),
    badge: s.key === navKey(app, "dash") && S.term ? careBadge(app) : "" });
  const groups = [...new Set(mine.map((s) => s.group).filter(Boolean))].map((g) => ({ title: g, items: mine.filter((s) => s.group === g).map(link) }));
  return screenNav(groups, { top: classTop(app), extra: outLinks(), bottom: mine.filter((s) => !s.group).map(link), label: "실전특강 화면" });
}
