// 3-2 C 화면 시험: 커트라인·1지망 판단(평가 대시보드), 학생 리포트, 모의고사 성적표, 엑셀 백업.
// 자료는 서버 기능으로 미리 넣는다(모두 무작위 아닌 정해진 가짜 자료, 실제 학생 아님). 다른 시험과 겹치지 않게 맨 마지막에 돈다(파일 이름순).
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { SHEET_MODES } from "./sheet_rules";
import { type EvRow, type EvStats, strengths } from "../../web/src/areas/class/evaltext";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";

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
  const base = { course_id: c, ...SHEET_MODES, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 }, note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 } };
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
  // 실전특강 시험 = 학기에 이은 모의고사 6회(총괄 결정 12-19): 수업 칸에 넣은 원점수와 같은 값을 모의고사에도 넣는다.
  //   커트라인 = 그 모의고사의 커트라인 줄(학교 단위): 서울·경기·KSA 140 → 160(수학 + 과학 환산 눈금), 6회만 인천·대구 140
  const CUT = [140, 145, 150, 150, 155, 160];
  for (const [w, d] of SAT.entries()) {
    await seedTermMock((a, b) => call(request, o, a, b), { term_id: term.id, school_year: 2098, round: w + 1, date: d, mathMax: 40, sciMax: 30,
      rows: names.map((n) => ({ student_id: S.stu[n], m: Math.round(40 * PCT[n][w] / 100 * 2) / 2, s: Math.round(30 * PCT[n][w] / 100 * 2) / 2 })),
      cutoffs: [{ name: "서울, 경기, KSA", math: CUT[w] - 60, sci: 60 }, ...(w === 5 ? [{ name: "인천, 대구", math: 80, sci: 60 }] : [])] });
  }
  // 만든 리포트 둘: 1차 = 1~3회, 2차 = 1~6회
  for (const [name, n] of [["1차", 3], ["2차", 6]] as const) await seedReport((a, b) => call(request, o, a, b), term.id, { name, rounds: [1, 2, 3, 4, 5, 6].slice(0, n) });
  // 조치 기록: 2차 리포트의 '이 기간에 진행한 것' 한 줄용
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

test("커트라인·1지망: 모의고사 커트라인 줄을 학교마다 읽어 평가 대시보드에 판단이 붙음", async ({ page }) => {
  // 커트라인은 모의고사 설정에서 넣고 실전특강은 읽기만(짜임 글 3절 · 4-2). 실전특강 설정에는 커트라인 입력 칸이 없다
  await ownerAt(page, "rules");
  await expect(page.getByRole("heading", { name: "실전특강 설정" })).toBeVisible();
  await expect(page.getByRole("table", { name: "평가에 드는 모의고사 표" }).locator("tbody tr")).toHaveCount(6);
  await expect(page.getByLabel(/커트라인$/)).toHaveCount(0);
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await expect(page.getByRole("heading", { name: "평가 기록 대시보드", exact: true })).toBeVisible();
  // 학생 상세 옆 창에서 1지망 고르기 → 뒤 표의 '1지망 판단' 칸·KPI
  const rows = page.locator("table.ev tbody tr");
  const sheet = page.locator("dialog.ev-sheet");
  await expect(rows).toHaveCount(6);
  // 이준호: 최근 3회 평균 약 150 → 서울 안전선 평균 155 보다 5점 모자라 '근접', 인천(140, 6회만)은 안전 → 우리 판단 = 인천(학교 차례에서 첫 안전)
  await rows.filter({ hasText: "이준호" }).locator('[data-act="detail"]').click();
  await expect(sheet.locator(".dh .note")).toContainText("이준호");
  await expect(sheet.locator(".mini4")).toBeVisible(); // 아래 '없음' 은 옆 창이 열린 뒤 그 창 안에서 잰다(닫힌 채 재면 늘 통과)
  await expect(sheet.locator("th", { hasText: "발표 점수" })).toHaveCount(1);
  await expect(sheet.getByLabel(/커트라인$/)).toHaveCount(0);
  await expect(sheet.getByRole("link", { name: "모의고사 설정·종합성적" })).toHaveAttribute("href", /#\/weiz\/mock$/);
  await page.getByLabel("1지망").selectOption({ label: "서울과학고" });
  await page.getByLabel("2지망").selectOption({ label: "대구과학고" });
  const row = rows.filter({ hasText: "이준호" });
  await expect(row.locator("td").nth(-3)).toHaveText("서울과학고"); // 1지망 · 1지망 판단 · 합격선과 차이 = 한 칸에 한 가지
  await expect(row.locator("td").nth(-2)).toHaveText("근접");
  await expect(row.locator("td").last()).toHaveText(/^[−-]\d+(\.\d+)?$/);
  await expect(page.locator(".rec")).toContainText("인천과학예술영재학교");
  await expect(page.locator(".rec")).toContainText("1지망 서울과학고 → 근접");
  await expect(page.locator(".rec")).toContainText("2지망 대구과학고 → 안전");
  await shot(page, "32_학생_상세_지원가능");
  await page.keyboard.press("Escape"); // 옆 창이 열린 동안 뒤 표는 누를 수 없다(모달) — 닫고 다른 줄
  await expect(sheet).toHaveCount(0);
  await rows.filter({ hasText: "강나래" }).locator('[data-act="detail"]').click();
  await expect(sheet.locator(".dh .note")).toContainText("강나래"); // 상세가 바뀐 뒤에 고른다
  await page.getByLabel("1지망").selectOption({ label: "경기과학고" });
  await expect(rows.filter({ hasText: "강나래" }).locator("td").nth(-2)).toHaveText("안전");
  await expect(page.locator(".kpi", { hasText: "1지망 합격선을 넘은 학생" })).toContainText(/1명.*1지망 넣은 \d+명 가운데/s);
  await expect(sheet.locator("table.t", { hasText: "영재학교" })).toContainText("합격선 없음"); // 줄이 없는 학교
  await page.locator(".content").evaluate((el) => { el.scrollTop = 0; });
  await shot(page, "31_커트라인_1지망_판단");
  // 새로고침해도 남아 있음(DB 저장) — 주소에 학생이 있어 같은 옆 창(강나래)이 다시 열림
  await page.reload();
  await expect(sheet.locator(".dh .note")).toContainText("강나래");
  await expect(page.getByLabel("1지망")).toHaveValue("경기과학고");
  await page.keyboard.press("Escape");
  await page.locator("table.ev tbody tr").filter({ hasText: "이준호" }).locator('[data-act="detail"]').click();
  await expect(page.getByLabel("1지망")).toHaveValue("서울과학고");
  // 칸 머리 정렬: 1지망이 빈 학생은 큰 것부터 · 작은 것부터 어느 쪽이든 맨 아래
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  const h1 = page.locator("table.ev thead th", { hasText: "1지망 판단" });
  for (const mark of ["▼", "▲"]) {
    await h1.click();
    await expect(h1.locator(".sort-ar")).toHaveText(mark);
    const on = await rows.evaluateAll((L) => L.map((r) => Number(!!r.querySelector("td:nth-last-child(2) .chip"))));
    expect(on, `${mark}: 판단이 있는 학생이 먼저`).toEqual([1, 1, 0, 0, 0, 0]);
  }
});

// 옛 집중관리 반별 표의 1지망 판단 칸은 평가 › 반 명단에만 둔다(관리 대상 표는 까닭 · 상태 · 기록 — 짜임 승인 12-20, 일부러 다름)
test("1지망 판단 칸은 평가 › 반 명단에 있고, 관리 대상 표에는 없음", async ({ page }) => {
  await ownerAt(page, `dash/${S.cls}`);
  await expect(page.locator("table.ev th", { hasText: "1지망 판단" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/care/class/all?f=all`);
  await expect(page.locator("table.fu").first()).toBeVisible();
  await expect(page.locator("table.fu th", { hasText: "1지망" })).toHaveCount(0);
  await shot(page, "33_관리대상");
});

test("학생 리포트: 1차·2차, 총평 고치기, 사후관리 한 줄, 인쇄용 3쪽", async ({ page }) => {
  // 학생은 목록에서 이름 → 보기 창(화면_기준 4-8). 총평은 목록의 [총평 고치기] 옆 창
  await ownerAt(page, `report/${S.cls}/1`);
  await expect(page.getByRole("heading", { name: "학생 리포트" })).toBeVisible();
  const dlg = page.locator("dialog.pv");
  const openStu = async (name: string) => {
    await page.locator(".rp-list tbody tr", { hasText: name }).getByRole("button", { name: `${name} 리포트 보기`, exact: true }).click();
    await expect(dlg.locator(".namebox")).toHaveText(name);
    await page.waitForFunction(() => !document.querySelector("dialog.pv")?.getAnimations().length);
  };
  await openStu("강나래");
  await expect(dlg.locator(".rp-page")).toHaveCount(3);
  await expect(dlg.locator(".rp-sum p")).toHaveText(/강나래 학생은 리포트 1차 기간\(모의고사 1~3회\)/);
  await expect(dlg.locator(".rp-kpi")).toContainText("모의고사 환산 총점 (200)");
  await expect(dlg.locator("svg[aria-label='모의고사 종합 추이(200점)']")).toBeVisible();
  await expect(dlg.locator(".rp-page").nth(1)).toContainText("모의고사 성적표");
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
  // 총평 고치기(옆 창) → 저장 → 다시 열어도 유지 → 처음 글로 되돌리기
  const edit = () => page.locator(".rp-list tbody tr", { hasText: "강나래" }).getByRole("button", { name: /총평·계획 쓰기$/ }).click();
  await edit();
  const ta = page.locator("dialog.sheet .rp-sum textarea");
  await expect(ta).toHaveValue(/강나래 학생은 리포트 1차 기간/);
  await ta.fill("직접 쓴 총평입니다.");
  await ta.press("Tab");
  await expect(page.locator("dialog.sheet .rp-tools")).toContainText("저장된 총평");
  await page.reload();
  await edit();
  await expect(ta).toHaveValue("직접 쓴 총평입니다.");
  await page.locator("dialog.sheet").getByRole("button", { name: "처음 글로 되돌리기" }).click();
  await expect(ta).toHaveValue(/강나래 학생은 리포트 1차 기간/);
  // 3000자 넘는 총평은 몰래 자르지 않고 알림, 칸의 글은 그대로(검수 L-2)
  const long = "가".repeat(3001);
  await ta.fill(long);
  await ta.press("Tab");
  await expect(page.locator("dialog.sheet .dlg-err", { hasText: "총평은 3000자까지" })).toBeVisible();
  await expect(ta).toHaveValue(long);
  await expect(page.locator("dialog.sheet .rp-tools")).toContainText("처음 글");
  await page.keyboard.press("Escape"); // 저장 못 한 글이 칸에 남아 있으니 닫기 전에 묻는다(창 부품 4-6)
  await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click();
  await expect(page.locator("dialog.sheet")).toHaveCount(0);
  // 2차: 이 기간 조치 한 줄(박서연 = 보충수업 1회, 학부모 상담 1회)
  await page.goto(`/#/weiz/class/${S.term}/report/${S.cls}/2`);
  await expect(page.locator(".hfacts")).toContainText("리포트 2차");
  await openStu("박서연");
  await expect(dlg.locator(".rp-care")).toContainText("이 기간(1주 ~ 6주)에 학원에서 보충수업 1회, 학부모 상담 1회를 진행했습니다.");
  await expect(dlg.locator("svg[aria-label='모의고사 종합 추이(200점)']")).toBeVisible();
  await shot(page, "38_리포트_2차_사후관리");
  // 복습 점수와 주간 테스트를 함께 세는 과정 → 표 머리는 '테스트'
  await expect(dlg.locator(".rp-page").last().locator("th", { hasText: "테스트" })).toHaveText("테스트");
  await expect(dlg.locator(".rp-page").last().locator("th", { hasText: "점수" })).toHaveText(["출결 점수", "발표 점수"]);
  await dlg.locator(".rp-page").last().screenshot({ path: shots ? `${shots}/39_리포트_2차_3쪽.png` : undefined });
  await dlg.locator(".rp-page").nth(1).screenshot({ path: shots ? `${shots}/39_리포트_2차_2쪽.png` : undefined });
});

// 실전특강 성적표 화면은 없앴다(모의고사 › 성적표·종합성적 한 곳 — 짜임 글 3절, 총괄 결정 12-19). 옛 주소는 class_4b.spec.ts 에서 모의고사로 가는지 본다

test("성적 보기 권한만(모의고사 권한 없음): 모의고사 바로가기 없음·지망 칸 잠김", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "wc-view@test.kr");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await expect(page.getByRole("heading", { name: "평가 기록 대시보드", exact: true })).toBeVisible();
  await expect(page.locator("table.ev tbody tr").first()).toBeVisible();
  await page.locator("table.ev tbody tr").first().locator('[data-act="detail"]').click();
  const sheet = page.locator("dialog.ev-sheet");
  await expect(sheet.locator(".mini4")).toBeVisible(); // '없음' 은 옆 창이 열린 뒤 그 창 안에서 잰다(닫힌 채 재면 늘 통과)
  await expect(sheet.getByLabel("1지망")).toBeDisabled();
  await expect(sheet.getByLabel(/커트라인$/)).toHaveCount(0);
  await expect(sheet.getByText("합격선은 최근 5개년 2단계 지필 통과 실적 기준으로 정한 점수")).toBeVisible(); // 바로가기가 붙는 설명 줄은 있고
  await expect(sheet.getByRole("link", { name: "모의고사 설정·종합성적" })).toHaveCount(0); // 바로가기만 없음
});

test("입력 권한 선생님: 지망은 고치고 커트라인은 못 고침", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "wc-edit@test.kr");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await expect(page.locator("table.ev tbody tr").first()).toBeVisible();
  await page.locator("table.ev tbody tr").filter({ hasText: "최민서" }).locator('[data-act="detail"]').click();
  const sheet = page.locator("dialog.ev-sheet");
  await expect(sheet.getByLabel("1지망")).toBeEnabled();
  await expect(sheet.getByText("합격선은 최근 5개년 2단계 지필 통과 실적 기준으로 정한 점수")).toBeVisible();
  await expect(sheet.getByRole("link", { name: "커트라인 입력(설정)" }), "옛 설정 바로가기는 없음(옆 창 안에서 잼)").toHaveCount(0);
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
    await expect(page.locator(".head .cond").getByRole("tab", { name: "안 쓴 곳 보기", exact: true })).toHaveAttribute("aria-selected", "true");
    return { page, ctx };
  };
  for (const [email, role] of [["wc-view@test.kr", "보기"], ["wc-edit@test.kr", "입력"]] as const) {
    const j = await rq(email);
    expect(j.ok, `${role} 권한은 서버가 거절`).toBe(false);
    expect(j.sheets).toBeUndefined();
    const { page, ctx } = await statusAs(email);
    await expect(page.getByRole("button", { name: "학기 기록 전체 엑셀로 내보내기", exact: true }), `${role} 권한은 단추 없음`).toHaveCount(0);
    if (role === "보기") await shot(page, "42_입력현황_보기권한_백업단추_없음");
    await ctx.close();
  }
  const a = await rq("wc-admin@test.kr");
  expect(a.ok).not.toBe(false);
  expect(a.sheets.length).toBe(7); // 복습 테스트 시트 더함(DB 0038)
  const { page, ctx } = await statusAs("wc-admin@test.kr");
  await expect(page.getByRole("button", { name: "학기 기록 전체 엑셀로 내보내기", exact: true })).toBeVisible();
  await ctx.close();
});

test("엑셀 백업: 내려받은 .xlsx 의 시트 7개와 내용", async ({ page }) => {
  await ownerAt(page, "status");
  await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "학기 기록 전체 엑셀로 내보내기", exact: true }).click()]);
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
  for (const nm of ["학생", "성적기록", "복습 테스트", "모의고사", "조치 기록", "커트라인", "모의고사 만점"]) expect(files["xl/workbook.xml"]).toContain(`name="${nm}"`);
  expect(files["xl/worksheets/sheet1.xml"]).toContain("강나래");
  expect(files["xl/worksheets/sheet1.xml"]).toContain("서울과학고"); // 위 시험에서 고른 지망
  expect(files["xl/worksheets/sheet6.xml"]).toContain("<v>160</v>"); // 커트라인 6회
  expect(files["xl/worksheets/sheet5.xml"]).toContain("오답 보충 40분");
  for (const f of Object.values(files)) expect(f).not.toContain("010-");
  // 받은 파일을 엑셀 읽기로 열어 발표 · 테스트 칸을 확인. 넣은 값: 대수 1주 테스트 = 비율 + 5 − 차례, 물리 발표 = 차례 ÷ 3 의 나머지. 이 과정은 발표를 0~5점으로 세므로 그 칸에 들고(0점은 0) 횟수 칸은 빈다
  const rec = (await readXlsx(new Uint8Array(buf))).find((s) => s.name === "성적기록")!.rows;
  expect(rec[0]).toEqual(["주차", "날짜", "반", "학생", "학교", "과목", "출결", "교재 미지참", "태도 지적", "노트 미흡", "과제", "발표(0~5점)", "발표 횟수", "테스트"]);
  const at = (n: string, sub: string, col: string) => rec.find((r) => r[0] === "1주" && r[3] === n && r[5] === sub)?.[rec[0].indexOf(col)] ?? "";
  expect(["강나래", "김도윤", "박서연"].map((n) => [at(n, "대수", "테스트"), at(n, "물리", "발표(0~5점)"), at(n, "물리", "발표 횟수")])).toEqual([[100, 0, ""], [82, 1, ""], [63, 2, ""]]);
  await shot(page, "41_입력현황_백업_버튼");
});

test("평가 화면 강점 · 보완 글: 발표 · 테스트 이름이 셈 방식을 따름", () => {
  const row = { sub: {}, trend: [], mockMath: null, mockSci: null, note: 0, ntM: 0, ntS: 0, agg: { att: null, hw: null, test: 90, act: 0 } } as unknown as EvRow;
  const st = { sub: {}, mockMath: null, mockSci: null, note: null, test: 80, hw: null, act: null } as unknown as EvStats;
  const say = (test_mode?: string) => strengths(row, st, [], { test_mode }).good.map((x) => x.t);
  expect(say("review")).toEqual(["테스트 평균 90.0점, 반 평균 80.0보다 +10.0"]);
  expect(say("week")).toEqual(["위클리테스트 평균 90.0점, 반 평균 80.0보다 +10.0"]);
  expect(say()).toEqual(say("week"));
  const act = (act_mode?: string) => strengths({ ...row, agg: { ...row.agg, test: null, act: 60 } }, { ...st, act: 40 }, [], { act_mode }).good.map((x) => x.t);
  expect(act("grade")).toEqual(["발표 점수 60.0점, 반 평균 40.0점보다 +20.0"]);
  expect(act("count")).toEqual(["발표 점수 60.0점, 반 평균 40.0점보다 +20.0"]);
  expect(act()).toEqual(act("count"));
});
