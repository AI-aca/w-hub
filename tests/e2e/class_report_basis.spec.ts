// 학생 리포트 성적표 아래 풀이 글의 기준 인원 = 그 회차에 정한 석차 기준(특강 수강생 · 응시자 전체). 전에는 기준과 상관없이 '본 학생 모두'라고 찍혔다.
//   모두 수강생 · 회차마다 다름 · 모두 응시자 전체 · 11월 진단, 그리고 기준을 담기 전에 보낸 종이(그때 글 그대로 · '달라짐' 표시 없음). 화면 = 인쇄, 쪽을 넘지 않음. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedPaper, sheets } from "./report_page_kit";
import { seedReport } from "./report_seed";

const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const expect = baseExpect.configure({ timeout: 45_000 });
test.describe.configure({ mode: "serial", timeout: 240_000 });
const S: J = {}, shot = shooter("class_report_basis"), KID = { a: "가상기준일", b: "가상기준이" }, OUTER = ["가상밖일", "가상밖이"];
const KIDS = "그 회차를 본 특강 수강생 기준(상위 % = 석차 ÷ 수강생 가운데 본 학생 수, 작을수록 잘함)", ALL = "그 회차를 본 학생 모두 기준(상위 % = 석차 ÷ 본 학생 수, 작을수록 잘함)";
const MIX = "평균·상위 %의 기준 — 1회·2회: 그 회차를 본 특강 수강생(상위 % = 석차 ÷ 수강생 가운데 본 학생 수), 3회: 그 회차를 본 학생 모두(상위 % = 석차 ÷ 본 학생 수) · 상위 %는 작을수록 잘함";
const call = (rq: APIRequestContext) => (a: string, b: J = {}): Promise<J> => apiCall(rq, a, b, S.owner, "weiz");
const rounds = async (rq: APIRequestContext) => (await call(rq)("evalRounds", { term_id: S.term })).rounds as J[];
/** 그 회차들의 석차 기준을 바꾼다(설정 화면의 고르기가 부르는 동작) */
async function basis(rq: APIRequestContext, nos: number[], rank_basis: "course" | "all"): Promise<void> {
  for (const r of (await rounds(rq)).filter((x) => nos.includes(x.no) && x.rank_basis !== rank_basis)) await call(rq)("termMockSave", { term_id: S.term, ver: r.ver, assessment_id: r.assessment_id, rank_basis });
}

test.beforeAll(resetDb);
test("준비: 모의고사 세 회 · 특강 밖 응시자 둘(점수가 가장 높음)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const c = call(request);
  Object.assign(S, await seedPaper(c, ["대수", "기하"], ["물리", "화학"], KID));
  const out: string[] = [];
  for (const name of OUTER) out.push((await c("studentSave", { name })).id);
  for (const id of [...(await rounds(request)).map((r) => r.assessment_id as number), ...(S.nov as number[])]) {
    const g = await c("mockTakerAdd", { id, student_ids: out });
    await c("mockPaste", { id, cells: (g.takers as J[]).filter((t) => OUTER.includes(t.name)).flatMap((t) => [...g.items.math, ...g.items.sci].map((x: J) => ({ attempt_id: t.id, item_id: x.id, value: 19, from: null }))) });
  }
  S.no = await seedReport(c, S.term);
});

const list = (page: Page) => page.getByRole("table", { name: "학생 리포트 목록" });
const note = (root: Locator) => root.locator("p.note", { hasText: "환산 총점 = " }).first();
/** 환산 총점 줄의 상위 % 셋(회차 차례) */
const tops = (root: Locator) => root.locator("table.rk tr.cv td.num").evaluateAll((L) => L.map((x) => x.textContent!.trim()).filter((_, i) => i % 3 === 2));
async function open(page: Page, no: number, inside = false): Promise<Locator> {
  const at = `/#/weiz/class/${S.term}/report/${S.cls}/${no}`;
  if (inside) { await page.goto(at); await page.reload(); } else await openAs(page, "owner@test.kr", at, 60_000);
  await list(page).getByRole("button", { name: `${KID.a} 리포트 보기`, exact: true }).click();
  const v = page.getByRole("dialog", { name: "학생 리포트", exact: true });
  await expect(v.locator(".rp-kpi")).toBeVisible();
  return v;
}
/** 쪽마다 넘친 높이 0 · 꼬리와 겹치지 않음 */
const fits = async (root: Locator) => expect((await sheets(root)).filter((x) => x.spill > 0 || x.foot < 0), "한 쪽에 들어감").toEqual([]);

for (const [name, all, want, pct] of [["모두수강생", [], KIDS, ["50", "50", "50"]], ["3회만전체", [3], MIX, ["50", "50", "75"]], ["모두전체", [1, 2, 3], ALL, ["75", "75", "75"]]] as [string, number[], string, string[]][]) {
  for (const width of [1707, 1280]) test(`${name} · 너비 ${width}: 풀이 글이 회차에 정한 석차 기준대로(화면 · 인쇄)`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: width === 1707 ? 897 : 800 });
    await basis(request, [1, 2, 3], "course"); await basis(request, all, "all");
    const v = await open(page, S.no);
    await expect(note(v)).toContainText(want);
    expect((await tops(v)).map((x) => x.replace(/[^\d.]/g, "").replace(/\.0$/, "")), "찍힌 상위 %도 그 기준").toEqual(pct);
    await fits(v);
    await note(v).scrollIntoViewIfNeeded();
    await shot(page, `${name}_${width}`);
    await page.evaluate(() => { window.print = () => {}; });
    await v.getByRole("button", { name: "인쇄", exact: true }).click();
    await page.emulateMedia({ media: "print" });
    await expect(note(page.locator("#paper-print"))).toContainText(want);
    await fits(page.locator("#paper-print"));
  });
}

test("11월 진단: 늘 특강 수강생 기준이므로 글도 수강생", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  const c = call(request);
  await c("setupCell", { kind: "course", id: S.course, field: "school_year", value: 2098, from: null }); // 학년도를 정해야 그 학년도 모의고사를 고를 수 있음
  const v = await open(page, await seedReport(c, S.term, { name: "11월 진단", only: S.nov }));
  await expect(note(v)).toContainText(KIDS);
  expect((await tops(v)).map((x) => x.replace(/[^\d.]/g, "").replace(/\.0$/, ""))).toEqual(["50", "50"]);
  await fits(v);
  await note(v).scrollIntoViewIfNeeded();
  await shot(page, "11월진단_1707");
});

test("보낸 때의 리포트: 기준을 담기 전에 보낸 것은 그때 글 그대로이고 '값이 달라짐'이 뜨지 않음 · 지금 것은 새 글 · 기준을 담은 뒤에 보낸 것은 그 기준의 글", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await basis(request, [1, 2, 3], "course");
  const c = call(request), kid = ((await c("rosterList", { course_id: S.course })).rows as J[]).find((x) => x.name === KID.a)!.student_id as string;
  await c("sendSave", { term_id: S.term, student_id: kid, kind: "report", k: S.no, field: "sent_on", value: "2026-03-25", from: "" });
  const was = page.getByRole("dialog", { name: "보낸 때의 학생 리포트", exact: true }), old = `/#/weiz/class/${S.term}/report/${S.cls}/${S.no}?o=${kid}&was=1`;
  await openAs(page, "owner@test.kr", old, 60_000);
  await expect(note(was)).toContainText(KIDS);
  // 이 칸이 생기기 전에 담긴 종이로 바꿈
  sql(`update class.sends set paper = jsonb_set(paper, '{r,mock}', (select jsonb_agg(m - 'basis') from jsonb_array_elements(paper #> '{r,mock}') m)) where student_id = '${kid}' and kind = 'report' and k = ${S.no}`);
  await page.reload();
  await expect(note(was)).toContainText(ALL);
  await note(was).scrollIntoViewIfNeeded();
  await shot(page, "전에보낸종이_1707");
  const v = await open(page, S.no, true);
  await expect(note(v)).toContainText(KIDS);
  await expect(v.getByTestId("rp-changed"), "글만 바뀐 것은 값이 달라진 것이 아님").toHaveCount(0);
});
