// 3-2 C 화면 시험: 커트라인·1지망 판단(평가 대시보드), 학생 리포트, 모의고사 성적표, 엑셀 백업.
// 자료는 서버 기능으로 미리 넣는다(모두 무작위 아닌 정해진 가짜 자료, 실제 학생 아님). 다른 시험과 겹치지 않게 맨 마지막에 돈다(파일 이름순).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const ORIGIN = WEB;
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: ORIGIN }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: ORIGIN }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

/** 과목별 모의 점수(만점 대수 40 · 물리 30)를 학생별 비율로 */
const PCT: Record<string, number[]> = {
  강나래: [95, 92, 96, 94, 97, 95], 김도윤: [78, 74, 80, 82, 79, 84], 박서연: [60, 66, 58, 55, 52, 49],
  이준호: [70, 72, 69, 73, 75, 77], 정하늘: [85, 88, 84, 90, 91, 93], 최민서: [45, 50, 48, 52, 47, 44],
};
const SAT = ["2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28", "2026-04-04", "2026-04-11"];
const next = (d: string) => new Date(Date.parse(d + "T00:00:00Z") + 86400e3).toISOString().slice(0, 10);

test("준비: 과정·모의 6주·학생 6명·성적·조치 기록을 서버 기능으로 넣기", async ({ request }) => {
  test.setTimeout(90_000); // 주 6개 넣기(weekSave)가 더해짐
  S.owner = await token(request, "owner@test.kr");
  const o = S.owner;
  for (const e of ["wc-edit@test.kr", "wc-view@test.kr", "wc-admin@test.kr"]) await token(request, e);
  await call(request, o, "userSave", { email: "wc-edit@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
  await call(request, o, "userSave", { email: "wc-view@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "viewer" }] });
  await call(request, o, "userSave", { email: "wc-admin@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "admin" }] });
  for (const e of ["wc-edit@test.kr", "wc-view@test.kr", "wc-admin@test.kr"]) S[e] = await token(request, e); // 권한이 바뀐 뒤 다시 받은 토큰
  await call(request, o, "classSetup", { kind: "course", name: "주말특강 시험반" });
  const c = (await call(request, o, "classMeta")).courses.find((x: J) => x.name === "주말특강 시험반").id;
  await call(request, o, "classSetup", { kind: "term", course_id: c, name: "[시험] 26년 3~6월", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, o, "classSetup", { kind: "subject", course_id: c, name: "대수", category: "수학" });
  await call(request, o, "classSetup", { kind: "subject", course_id: c, name: "물리", category: "과학" });
  await call(request, o, "classSetup", { kind: "class", course_id: c, name: "시험A반" });
  await call(request, o, "staffSave", { name: "김수학" }); await call(request, o, "staffSave", { name: "이과학" });
  const m = await call(request, o, "classMeta");
  const term = m.terms.find((t: J) => t.course_id === c), cls = m.classes.find((k: J) => k.course_id === c);
  const sub = (n: string) => m.subjects.find((s: J) => s.course_id === c && s.name === n).id;
  const stf = (n: string) => m.staff.find((s: J) => s.name === n).id;
  Object.assign(S, { course: c, term: term.id, cls: cls.id, math: sub("대수"), sci: sub("물리") });
  const base = { course_id: c, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 } };
  await call(request, o, "rulesSave", { ...base, mock_default: { [S.math]: 40, [S.sci]: 30 } });
  S.sess = [];
  for (const [i, d] of SAT.entries()) {
    const a = await call(request, o, "sessionSave", { term_id: term.id, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true, cells: [{ class_id: cls.id, subject_id: S.math, staff_id: stf("김수학") }] });
    const b = await call(request, o, "sessionSave", { term_id: term.id, on_date: next(d), start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true, cells: [{ class_id: cls.id, subject_id: S.sci, staff_id: stf("이과학") }] });
    S.sess.push({ math: a.sessions.find((x: J) => x.on_date === d).id, sci: b.sessions.find((x: J) => x.on_date === next(d)).id });
  }
  // 주간 기록 화면의 주(수학 주차 이름 = 회차 week_label — 서버 weekSave 가 같은 이름의 회차를 그 주에 붙임)
  for (const i of SAT.keys()) await call(request, o, "weekSave", { term_id: term.id, category: "수학", label: `${i + 1}주` });
  S.stu = {};
  for (const n of Object.keys(PCT)) {
    const s = await call(request, o, "studentSave", { name: n });
    await call(request, o, "rosterAdd", { course_id: c, student_ids: [s.id] });
    const r = (await call(request, o, "rosterList", { course_id: c })).rows.find((x: J) => x.student_id === s.id);
    await call(request, o, "rosterSave", { course_id: c, student_id: s.id, ver: r.ver, class_id: cls.id });
    S.stu[n] = s.id;
  }
  const names = Object.keys(PCT);
  for (const [w, x] of S.sess.entries()) {
    const paste = (session_id: number, field: string, f: (n: string, i: number) => unknown) =>
      call(request, o, "recordsPaste", { session_id, class_id: cls.id, field, rows: names.map((n, i) => ({ student_id: S.stu[n], value: f(n, i) })) });
    await paste(x.math, "mock", (n) => Math.round(40 * PCT[n][w] / 100 * 2) / 2);
    await paste(x.sci, "mock", (n) => Math.round(30 * PCT[n][w] / 100 * 2) / 2);
    await paste(x.math, "test", (n, i) => Math.min(100, PCT[n][w] + 5 - i));
    await paste(x.math, "hw", (n) => (PCT[n][w] >= 85 ? "A" : PCT[n][w] >= 70 ? "B" : PCT[n][w] >= 55 ? "C" : "D"));
    await paste(x.sci, "nt", (n) => (PCT[n][w] < 55 ? 1 : 0));
    await paste(x.sci, "act", (n, i) => (i % 3));
  }
  // 실전특강 평가 시험 6회(수업과 따로 — 짜임 문서 3절): 수업 칸에 넣은 원점수와 같은 값을 시험 회차에도 넣는다
  for (const [w, d] of SAT.entries()) {
    const r = await call(request, o, "evalRoundSave", { term_id: term.id, on_date: d, parts: [{ label: "수학", category: "수학", max_score: 40 }, { label: "물리", category: "과학", max_score: 30 }] });
    const ps = r.parts as J[];
    await call(request, o, "evalScoresPaste", { term_id: term.id, round_id: r.id, rows: names.map((n) => ({ student_id: S.stu[n], scores: { [ps[0].id]: Math.round(40 * PCT[n][w] / 100 * 2) / 2, [ps[1].id]: Math.round(30 * PCT[n][w] / 100 * 2) / 2 } })) });
  }
  // 커트라인 1~3회(서울·경기·한과영)는 미리 넣고, 4~6회는 화면에서 입력한다
  for (const [r, v] of [[1, 140], [2, 145], [3, 150]]) await call(request, o, "cutSave", { term_id: term.id, round: r, grp: 0, value: v });
  // 사후관리 기록: 2차 리포트의 '지난 기간(3회째 3/21 ~ 6회째 4/11 전)' 한 줄용
  for (const [n, d, k, b] of [["박서연", "2026-03-25", "보충수업", "오답 보충 40분"], ["박서연", "2026-04-01", "학부모 상담", "전화 15분"], ["최민서", "2026-03-30", "보충수업", "개념 보충"]]) {
    await call(request, o, "followupSave", { term_id: term.id, student_id: S.stu[n], subject_id: S.math, staff_id: stf("김수학"), on_date: d, kind: k, body: b });
  }
});

async function ownerAt(page: Page, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(); // 로그인이 끝난 뒤에 주소를 옮긴다
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}

test("커트라인·1지망: 실전특강 설정에서 커트라인을 넣고 평가 대시보드에 판단이 붙음", async ({ page }) => {
  // 커트라인 입력은 관리 권한 설정이라 실전특강 설정 › 평가·경보 기준에 있다(4회차 결정 — 평가 대시보드 맨 위에서 옮김)
  await ownerAt(page, "rules");
  await expect(page.getByRole("heading", { name: "실전특강 설정" })).toBeVisible();
  const cutCard = page.locator(".card", { hasText: "회차별 실전특강 평가 커트라인" });
  await expect(cutCard).toBeVisible();
  // 결정 12: 커트라인은 모의 표시 순번에 붙으므로, 표시를 바꾸면 밀린다는 안내가 입력 칸 바로 아래에 있다
  await expect(cutCard.locator(".note").last()).toContainText("다른 회차로 밀립니다");
  const cut = (round: number, g: string) => page.getByLabel(`${round}회차 ${g} 커트라인`);
  // 모의 종합 200점 환산 최근 3회 평균 기준: 그룹0 안전선 150~160, 그룹1 140
  // 칸 하나를 고치고 서버 응답이 올 때까지 기다린 뒤 다음 칸으로(토스트 글자는 겹쳐 보여 기준이 못 됨)
  const put = async (r: number, g: string, v: string) => {
    await cut(r, g).fill(v);
    await Promise.all([page.waitForResponse((res) => (res.request().postData() ?? "").includes('"cutSave"')), cut(r, g).press("Tab")]);
  };
  for (const [r, v] of [[4, "150"], [5, "155"], [6, "160"]] as [number, string][]) await put(r, "서울·경기·한과영", v);
  await put(6, "인천·대구", "140");
  await expect(cut(6, "인천·대구")).toHaveValue("140");
  await put(6, "서울·경기·한과영", "999");
  await expect(page.getByText("커트라인은 0~200점 사이로 입력하세요.").first()).toBeVisible();
  await expect(cut(6, "서울·경기·한과영")).toHaveValue("160"); // 거절되면 저장돼 있던 값
  // 평가 대시보드: 커트라인 입력 칸은 없고, 관리 권한이라 설정으로 가는 바로가기만
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await expect(page.getByRole("heading", { name: "평가 대시보드" })).toBeVisible();
  // 학생 상세 옆 창에서 1지망 고르기 → 뒤 표의 '1지망 판단' 칸·KPI
  const rows = page.locator("table.ev tbody tr");
  const sheet = page.locator("dialog.ev-sheet");
  await expect(rows).toHaveCount(6);
  // 이준호: 최근 3회 평균 약 150 → 그룹0 안전선 평균 155 보다 5점 모자라 '근접', 그룹1(140, 6회만)은 안전 → 우리 판단 = 인천·대구
  await rows.filter({ hasText: "이준호" }).click();
  await expect(sheet.locator(".dh .note")).toContainText("이준호");
  await expect(sheet.locator(".mini4")).toBeVisible(); // 아래 '없음' 은 옆 창이 열린 뒤 그 창 안에서 잰다(닫힌 채 재면 늘 통과)
  await expect(sheet.getByLabel(/커트라인$/)).toHaveCount(0);
  await expect(sheet.getByRole("link", { name: "커트라인 입력(설정)" })).toHaveAttribute("href", new RegExp(`/class/${S.term}/rules$`));
  await page.getByLabel("1지망").selectOption({ label: "서울과학고" });
  await page.getByLabel("2지망").selectOption({ label: "대구과학고" });
  const row = rows.filter({ hasText: "이준호" });
  await expect(row.locator("td").last()).toContainText("서울과학고");
  await expect(row.locator("td").last().locator(".chip")).toHaveText("근접");
  await expect(page.locator(".rec")).toContainText("인천·대구");
  await expect(page.locator(".rec")).toContainText("1지망 서울과학고 → 근접");
  await expect(page.locator(".rec")).toContainText("2지망 대구과학고 → 안전");
  await shot(page, "32_학생_상세_지원가능");
  await page.keyboard.press("Escape"); // 옆 창이 열린 동안 뒤 표는 누를 수 없다(모달) — 닫고 다른 줄
  await expect(sheet).toHaveCount(0);
  await rows.filter({ hasText: "강나래" }).click();
  await expect(sheet.locator(".dh .note")).toContainText("강나래"); // 상세가 바뀐 뒤에 고른다
  await page.getByLabel("1지망").selectOption({ label: "경기과학고" });
  await expect(rows.filter({ hasText: "강나래" }).locator("td").last().locator(".chip")).toHaveText("안전");
  await expect(page.locator(".kpi", { hasText: "1지망 안전선 통과" })).toContainText("1명");
  await expect(page.locator("table.t", { hasText: "커트라인 그룹 (영재학교)" })).toBeVisible();
  await page.locator(".content").evaluate((el) => { el.scrollTop = 0; });
  await shot(page, "31_커트라인_1지망_판단");
  // 새로고침해도 남아 있음(DB 저장) — 주소에 학생이 있어 같은 옆 창(강나래)이 다시 열림
  await page.reload();
  await expect(sheet.locator(".dh .note")).toContainText("강나래");
  await expect(page.getByLabel("1지망")).toHaveValue("경기과학고");
  await page.keyboard.press("Escape");
  await page.locator("table.ev tbody tr").filter({ hasText: "이준호" }).click();
  await expect(page.getByLabel("1지망")).toHaveValue("서울과학고");
  await page.goto(`/#/weiz/class/${S.term}/rules`);
  await expect(page.getByLabel("6회차 서울·경기·한과영 커트라인")).toHaveValue("160");
});

test("집중관리 반별 표에 1지망 판단 칸", async ({ page }) => {
  await ownerAt(page, "focus");
  await expect(page.locator("th", { hasText: "1지망 판단" }).first()).toBeVisible();
  await shot(page, "33_집중관리_1지망_판단");
});

test("학생 리포트: 1차·2차, 총평 고치기, 사후관리 한 줄, 인쇄용 3쪽", async ({ page }) => {
  // 학생은 목록에서 이름 → 보기 창(화면_기준 4-8). 총평은 목록의 [총평 고치기] 옆 창
  await ownerAt(page, `report/${S.cls}/1`);
  await expect(page.getByRole("heading", { name: "학생 리포트" })).toBeVisible();
  const dlg = page.locator("dialog.pv");
  const openStu = async (name: string) => {
    await page.locator(".rp-list tbody tr", { hasText: name }).getByRole("button", { name, exact: true }).click();
    await expect(dlg.locator(".namebox")).toHaveText(name);
    await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
  };
  await openStu("강나래");
  await expect(dlg.locator(".rp-page")).toHaveCount(3);
  await expect(dlg.locator(".rp-sum p")).toHaveText(/강나래 학생은 리포트 1차 기간\(실전특강 평가 1~3회차\)/);
  await expect(dlg.locator(".rp-kpi")).toContainText("실전특강 평가 환산 총점 (200)");
  await expect(dlg.locator("svg[aria-label='실전특강 평가 종합 추이(200점)']")).toBeVisible();
  await expect(dlg.locator(".rp-page").nth(1)).toContainText("실전특강 평가 성적표");
  await expect(dlg.locator(".rp-page").nth(2)).toContainText("다음 리포트까지 실행 계획");
  await expect(dlg.locator(".rp-care")).toHaveCount(0); // 1차에는 사후관리 한 줄 없음
  await shot(page, "34_리포트_화면");
  await expect(dlg.locator(".rp-page").nth(1)).toContainText("1지망");
  await expect(dlg.locator(".rp-page").nth(0)).toContainText("1지망 합격 안전선");
  await page.setViewportSize({ width: 1360, height: 1500 }); // 쪽 하나가 한 화면에 다 들어오게
  for (const [i, nm] of ["35_리포트_1쪽", "36_리포트_2쪽", "37_리포트_3쪽"].entries()) await dlg.locator(".rp-page").nth(i).screenshot({ path: shots ? `${shots}/${nm}.png` : undefined });
  // 쪽마다 본문 끝이 꼬리(만든 날·쪽) 위에서 끝남 — 2쪽 과목별 그래프가 꼬리를 덮던 것
  for (const i of [0, 1, 2]) {
    const over = await dlg.locator(".rp-page").nth(i).evaluate((p) => { const b = p.querySelector(".paper-b")!, f = p.querySelector(".paper-f")!; return [...b.children].pop()!.getBoundingClientRect().bottom - f.getBoundingClientRect().top; });
    expect(over, `${i + 1}쪽 본문이 꼬리를 덮음`).toBeLessThanOrEqual(0);
  }
  // 보통은 잘린 쪽 없음(.over 0). 넘치면 화면에 잘림 표시(#158 검수 낮음 5): 1쪽에 큰 칸을 넣어 보고 되돌림
  await expect(dlg.locator(".paper.over")).toHaveCount(0);
  const cut = await dlg.locator(".rp-page").first().evaluate(async (p) => {
    const x = document.createElement("div"); x.style.cssText = "height:2000px;flex:none"; p.querySelector(".paper-b")!.appendChild(x);
    const { markOver } = await import("/src/shared/ui/paper.ts");
    const n = markOver(p.parentElement!), on = p.classList.contains("over"), msg = getComputedStyle(p, "::after").content;
    x.remove(); markOver(p.parentElement!);
    return { n, on, msg, after: p.classList.contains("over") };
  });
  expect(cut).toEqual({ n: 1, on: true, msg: "\"내용이 이 쪽을 넘어 아래가 잘렸습니다\"", after: false });
  // 리포트 인쇄 단추를 거치지 않은 보통 인쇄(다른 화면 인쇄와 같음)에는 출력물 인쇄 규칙이 걸리지 않는다(검수 L-1)
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".top")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  // 창의 [인쇄] = 공용 인쇄(#paper-print): A4 3쪽, 화면 머리·메뉴는 빠짐
  await page.evaluate(() => { window.print = () => {}; });
  await dlg.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.locator("#paper-print .rp-page")).toHaveCount(3);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".top")).toBeHidden();
  const pdf = await page.pdf({ preferCSSPageSize: true });
  if (shots) writeFileSync(`${shots}/37b_리포트_인쇄_3쪽.pdf`, pdf); // 채운 가상 자료로 인쇄한 본(#154 검수 L-4)
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(3);
  expect(pdf.toString("latin1").match(/\/MediaBox\s*\[\s*0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/)?.slice(1, 3).map((v: string) => Math.round(+v)), "A4 쪽(595×842pt)").toEqual([595, 842]);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => { if (document.getElementById("paper-print")) dispatchEvent(new Event("afterprint")); });
  await dlg.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  // 총평 고치기(옆 창) → 저장 → 다시 열어도 유지 → 자동 문안으로 되돌리기
  const edit = () => page.locator(".rp-list tbody tr", { hasText: "강나래" }).getByRole("button", { name: "총평 고치기" }).click();
  await edit();
  const ta = page.locator("dialog.sheet .rp-sum textarea");
  await expect(ta).toHaveValue(/강나래 학생은 리포트 1차 기간/);
  await ta.fill("직접 쓴 총평입니다.");
  await ta.press("Tab");
  await expect(page.locator("dialog.sheet .rp-tools")).toContainText("저장된 총평");
  await page.reload();
  await edit();
  await expect(ta).toHaveValue("직접 쓴 총평입니다.");
  await page.locator("dialog.sheet").getByRole("button", { name: "자동 문안 다시 넣기" }).click();
  await expect(ta).toHaveValue(/강나래 학생은 리포트 1차 기간/);
  // 3000자 넘는 총평은 몰래 자르지 않고 알림, 칸의 글은 그대로(검수 L-2)
  const long = "가".repeat(3001);
  await ta.fill(long);
  await ta.press("Tab");
  await expect(page.locator(".toast.bad", { hasText: "총평은 3000자까지" })).toBeVisible();
  await expect(ta).toHaveValue(long);
  await expect(page.locator("dialog.sheet .rp-tools")).toContainText("자동 문안");
  await page.keyboard.press("Escape"); // 저장 못 한 글이 칸에 남아 있으니 닫기 전에 묻는다(창 부품 4-6)
  await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click();
  await expect(page.locator("dialog.sheet")).toHaveCount(0);
  // 2차: 지난 기간 사후관리 한 줄(박서연 = 보충수업 1회, 학부모 상담 1회)
  await page.getByRole("tab", { name: /^리포트 2차/ }).click();
  await openStu("박서연");
  await expect(dlg.locator(".rp-care")).toContainText("지난 리포트 이후(03-21 (토) ~ 04-11 (토)) 학원에서 보충수업 1회, 학부모 상담 1회를 진행했습니다.");
  await expect(dlg.locator("svg[aria-label='실전특강 평가 종합 추이(200점)']")).toBeVisible();
  await shot(page, "38_리포트_2차_사후관리");
  await dlg.locator(".rp-page").nth(2).screenshot({ path: shots ? `${shots}/39_리포트_2차_3쪽.png` : undefined });
  await dlg.locator(".rp-page").nth(1).screenshot({ path: shots ? `${shots}/39_리포트_2차_2쪽.png` : undefined });
});

test("실전특강 평가 성적표: 회차·반, 평균·상위 %·환산·석차", async ({ page }) => {
  await ownerAt(page, "mock");
  await expect(page.getByRole("heading", { name: "실전특강 성적표" })).toBeVisible();
  const rows = page.locator("table.mk tbody tr:not(.sub-h)");
  await expect(rows).toHaveCount(6);
  await expect(rows.first()).toContainText("강나래"); // 마지막 회차 환산 1등
  await expect(rows.first().locator("td").last()).toHaveText("1");
  // 백분위는 '상위 %'(작을수록 잘함, 성적 › 모의고사와 같은 뜻 — 문서 61 1-5)
  await expect(page.locator("table.mk thead")).toContainText("상위 %");
  await expect(page.locator("table.mk thead")).not.toContainText("백분위");
  // 만점 줄의 환산 만점은 원본처럼 정수(120·80, 검수 L-4)
  const mx = page.locator("table.mk tbody tr.sub-h").first().locator("td");
  await expect(mx.nth(8)).toHaveText("120");
  await expect(mx.nth(9)).toHaveText("80");
  await expect(mx.nth(10)).toHaveText("200");
  await page.getByRole("tab", { name: "2회차", exact: true }).click();
  await expect(page.locator(".card .ch b", { hasText: "2회차 · 03-14 (토)" })).toBeVisible();
  await shot(page, "40_모의고사_성적표");
  // 보통 인쇄(브라우저 인쇄): 가상 자료 6명·과목·석차가 찬 본을 PDF 로 남긴다(#154 검수 L-4)
  if (shots) {
    await page.emulateMedia({ media: "print" });
    await shot(page, "40b_실전특강_성적표_인쇄");
    writeFileSync(`${shots}/40c_실전특강_성적표_인쇄.pdf`, await page.pdf({ preferCSSPageSize: true }));
    await page.emulateMedia({ media: "screen" });
  }
  // 공용 틀(paper-rest-117): [보기·인쇄] = 보기 창 안 A4 가로 종이(머리·로고·꼬리) — 표 칸·값은 화면 표와 글자 그대로 같음, 쪽 수 = 줄 수 ÷ 20(올림)
  const cells = (sel: string) => page.locator(sel).evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("th,td")].map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())));
  const screen = await cells(".content table.mk tr");
  await page.getByRole("button", { name: "보기·인쇄" }).click();
  const pv = page.locator("dialog.pv");
  await expect(pv.locator(".paper.land")).toHaveCount(1);
  await expect(pv.locator(".paper-title")).toHaveText("실전특강 평가 성적표");
  await expect(pv.locator(".paper-info")).toContainText("2회차 · 03-14 (토)");
  await expect(pv.locator(".paper-f .paper-pg")).toHaveText("1 / 1");
  expect(await cells("dialog.pv .paper table.mk tr")).toEqual(screen);
  await expect(pv.locator(".paper.over")).toHaveCount(0);
  // 한 쪽에 20줄(SHEET_ROWS)이 들어가는지: 종이 안 학생 줄을 20줄로 늘려도 잘리지 않음
  const fits = await pv.locator(".paper").first().evaluate((p) => {
    const tb = p.querySelector("table.mk tbody")!, rows = [...tb.querySelectorAll("tr:not(.sub-h)")];
    for (let i = rows.length; i < 20; i++) tb.appendChild(rows[i % rows.length].cloneNode(true));
    const b = p.querySelector(".paper-b") as HTMLElement;
    return { n: tb.querySelectorAll("tr:not(.sub-h)").length, paper: p.scrollHeight <= p.clientHeight + 1, body: b.scrollHeight <= b.clientHeight + 1 };
  });
  expect(fits).toEqual({ n: 20, paper: true, body: true });
  // 종이 폭을 채우고 글자를 키움(둘러보기 12-17 결정 5): 표 폭 = 종이 본문 폭 · 칸 글자 12px 이상 · 옆으로 넘치지 않음
  const fill = await pv.locator(".paper table.mk").first().evaluate((t) => { const b = t.closest(".paper-b") as HTMLElement; return { w: t.getBoundingClientRect().width / b.getBoundingClientRect().width, fs: parseFloat(getComputedStyle(t.querySelector("tbody td")!).fontSize), over: b.scrollWidth > b.clientWidth + 1 }; });
  expect(fill.w, "표 폭 = 종이 폭").toBeGreaterThan(0.95);
  expect(fill.fs, "칸 글자 크기").toBeGreaterThanOrEqual(12);
  expect(fill.over, "옆 넘침 없음").toBe(false);
  await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
  await shot(page, "40d_실전특강_성적표_보기창");
  // 인쇄: 종이만 인쇄 자리로(1쪽, A4 가로)
  await page.evaluate(() => { window.print = () => {}; });
  await pv.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.locator("#paper-print .paper.land")).toHaveCount(1);
  expect(await cells("#paper-print .paper table.mk tr")).toEqual(screen);
  await page.emulateMedia({ media: "print" });
  const pdf = await page.pdf({ preferCSSPageSize: true, path: shots ? `${shots}/40e_실전특강_성적표_공용틀.pdf` : undefined });
  expect((pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => { if (document.getElementById("paper-print")) dispatchEvent(new Event("afterprint")); });
  await pv.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(pv).toHaveCount(0);
});

test("성적 보기 권한만: 커트라인 바로가기 없음·지망 칸 잠김", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "wc-view@test.kr");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await expect(page.getByRole("heading", { name: "평가 대시보드" })).toBeVisible();
  await expect(page.locator("table.ev tbody tr").first()).toBeVisible();
  await page.locator("table.ev tbody tr").first().click();
  const sheet = page.locator("dialog.ev-sheet");
  await expect(sheet.locator(".mini4")).toBeVisible(); // '없음' 은 옆 창이 열린 뒤 그 창 안에서 잰다(닫힌 채 재면 늘 통과)
  await expect(sheet.getByLabel("1지망")).toBeDisabled();
  await expect(sheet.getByLabel(/커트라인$/)).toHaveCount(0);
  await expect(sheet.getByText("커트라인은 합격 안전선")).toBeVisible(); // 바로가기가 붙는 설명 줄은 있고
  await expect(sheet.getByRole("link", { name: "커트라인 입력(설정)" })).toHaveCount(0); // 바로가기만 없음
});

test("입력 권한 선생님: 지망은 고치고 커트라인은 못 고침", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "wc-edit@test.kr");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await expect(page.locator("table.ev tbody tr").first()).toBeVisible();
  await page.locator("table.ev tbody tr").filter({ hasText: "최민서" }).click();
  const sheet = page.locator("dialog.ev-sheet");
  await expect(sheet.getByLabel("1지망")).toBeEnabled();
  await expect(sheet.getByText("커트라인은 합격 안전선")).toBeVisible();
  await expect(sheet.getByRole("link", { name: "커트라인 입력(설정)" }), "입력 권한에게는 설정 바로가기 없음(옆 창 안에서 잼)").toHaveCount(0);
});

test("엑셀 백업 권한(결정 4): 보기·입력 권한은 단추가 없고 서버도 거절, 관리 권한은 받음", async ({ browser, request }) => {
  const rq = async (email: string) => (await (await request.post(API, { headers: { origin: ORIGIN }, data: { action: "weeklyBackup", token: S[email], ws: "weiz", term_id: S.term } })).json()) as J;
  // 사람마다 새 브라우저(로그인 상태가 섞이지 않게)
  const statusAs = async (email: string) => {
    const ctx = await browser.newContext({ baseURL: `${ORIGIN}/`, viewport: { width: 1360, height: 860 }, locale: "ko-KR" });
    const page = await ctx.newPage();
    await prepare(page);
    await page.goto("/");
    await loginAs(page, email);
    await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
    // 옛 입력 현황 = 주간 기록 › 입력 현황 보기(옛 주소는 그리로 감)
    await page.goto(`/#/weiz/class/${S.term}/status`);
    await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
    await expect(page.locator(".head .cond").getByRole("tab", { name: "입력 현황", exact: true })).toHaveAttribute("aria-selected", "true");
    return { page, ctx };
  };
  for (const [email, role] of [["wc-view@test.kr", "보기"], ["wc-edit@test.kr", "입력"]] as const) {
    const j = await rq(email);
    expect(j.ok, `${role} 권한은 서버가 거절`).toBe(false);
    expect(j.sheets).toBeUndefined();
    const { page, ctx } = await statusAs(email);
    await expect(page.getByRole("button", { name: "엑셀로 내보내기", exact: true }), `${role} 권한은 단추 없음`).toHaveCount(0);
    if (role === "보기") await shot(page, "42_입력현황_보기권한_백업단추_없음");
    await ctx.close();
  }
  const a = await rq("wc-admin@test.kr");
  expect(a.ok).not.toBe(false);
  expect(a.sheets.length).toBe(7); // 복습 테스트 시트 더함(DB 0038)
  const { page, ctx } = await statusAs("wc-admin@test.kr");
  await expect(page.getByRole("button", { name: "엑셀로 내보내기", exact: true })).toBeVisible();
  await ctx.close();
});

test("엑셀 백업: 내려받은 .xlsx 의 시트 7개와 내용", async ({ page }) => {
  await ownerAt(page, "status");
  await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^실전특강_.+_백업_\d{8}\.xlsx$/);
  const path = await dl.path();
  const buf = (await import("node:fs")).readFileSync(path);
  expect(buf.subarray(0, 4).toString("hex")).toBe("504b0304"); // zip 머리
  // 압축 안 한 zip 의 중앙 목록을 직접 읽어 파일 이름과 내용을 확인
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const n = buf.readUInt16LE(eocd + 10), cdOff = buf.readUInt32LE(eocd + 16);
  const files: Record<string, string> = {};
  let p = cdOff;
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), cmLen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const dStart = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.subarray(dStart, dStart + csize);
    files[name] = (method === 0 ? raw : inflateRawSync(raw)).toString("utf8");
    p += 46 + nameLen + extraLen + cmLen;
  }
  expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml",
    ...[1, 2, 3, 4, 5, 6, 7].map((i) => `xl/worksheets/sheet${i}.xml`)].sort());
  for (const nm of ["학생", "성적기록", "복습 테스트", "실전특강 평가", "사후관리", "커트라인", "실전특강 평가 만점"]) expect(files["xl/workbook.xml"]).toContain(`name="${nm}"`);
  expect(files["xl/worksheets/sheet1.xml"]).toContain("강나래");
  expect(files["xl/worksheets/sheet1.xml"]).toContain("서울과학고"); // 위 시험에서 고른 지망
  expect(files["xl/worksheets/sheet6.xml"]).toContain("<v>160</v>"); // 커트라인 6회
  expect(files["xl/worksheets/sheet5.xml"]).toContain("오답 보충 40분");
  for (const f of Object.values(files)) expect(f).not.toContain("010-");
  await shot(page, "41_입력현황_백업_버튼");
});
