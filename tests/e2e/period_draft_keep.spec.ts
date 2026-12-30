// 실전특강 설정 › 평가·경보 기준 › 리포트 기간: 고치는 중에 학기 모의고사를 풀거나 · 석차 기준을 바꾸거나 · 새로 이어도 쓰던 이름이 남고,
//   학기를 바꾸거나 화면을 떠날 때는 먼저 묻는다(전에는 고치기가 말없이 닫혀 쓰던 이름이 사라짐). 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { sent, shot, shotNames } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const S: J = {};
const NAME = "고치던 이름";
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const url = (scr: string, term = S.term) => `/#/weiz/class/${term}/${scr}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const card = (page: Page) => page.locator("[data-card=report-periods]");
const name1 = (page: Page) => card(page).getByLabel("1번째 리포트 이름");
/** 평가에 넣은(체크된) 줄 */
const rows = (page: Page) => page.getByRole("table", { name: "평가에 넣는 모의고사 표" }).locator("tbody tr").filter({ has: page.locator("input:checked") });
const tick = (page: Page, n: number) => page.getByLabel(`2098학년도 ${n}회 평가 · 리포트에 넣기`);
const periods = async (rq: APIRequestContext, term = S.term) => await call(rq, "reportPeriods", { term_id: term });

/** 설정을 열고 [고치기] → 1차 이름을 고침(저장하지 않음) */
async function edit(page: Page, n: number): Promise<void> {
  await openAs(page, "owner@test.kr", url("rules"));
  await expect(rows(page)).toHaveCount(n, { timeout: 30_000 });
  await card(page).getByRole("button", { name: "고치기", exact: true }).click();
  await name1(page).fill(NAME);
}

test("준비: 가상 과정 · 학기 둘 · 학생 하나 · 이은 모의고사 넷과 잇지 않은 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 기간 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  for (const [n, a, b] of [["가상 1학기", "2026-03-01", "2026-06-30"], ["가상 2학기", "2026-08-01", "2026-12-31"]]) await call(request, "classSetup", { kind: "term", course_id: S.course, name: n, starts_on: a, ends_on: b });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상반" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta"), T = (n: string) => (m.terms as J[]).find((x) => x.name === n)!.id;
  S.term = T("가상 1학기"); S.term2 = T("가상 2학기");
  const s = await call(request, "studentSave", { name: "가상기간일" });
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28", "2026-04-04"].entries()) {
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30, rows: [{ student_id: s.id, m: 30, s: 20 }], link: i < 4 });
  }
  shotNames();
});

test("고치는 중에 시험 빼기 · 석차 기준 [바꾸기] · 다시 넣기를 끝내도 쓰던 이름이 남음 · 뺀 모의고사는 빠졌다고 알림 → 저장됨", async ({ page, request }) => {
  await edit(page, 4);
  // 1차 = 1~3회. 3회를 풀면 그 칸이 없어지므로 고치던 기간에서도 빠졌다고 알림
  const off = dlg(page, "평가 · 리포트에서 뺄까요?");
  await tick(page, 3).click();
  await off.getByRole("button", { name: "취소" }).click();
  await expect(tick(page, 3), "취소하면 체크 그대로").toBeChecked();
  await expect(name1(page), "물음에서 취소").toHaveValue(NAME);
  await tick(page, 3).click();
  await sent(page, "termMockDelete", () => off.getByRole("button", { name: "빼기" }).click());
  await expect(rows(page)).toHaveCount(3, { timeout: 15_000 });
  await expect(name1(page), "풀기 뒤").toHaveValue(NAME);
  await expect(card(page).getByTestId("rp-cut")).toContainText("1개");
  await card(page).scrollIntoViewIfNeeded();
  await shot(page, "period_draft_1_푼뒤");

  await page.getByLabel("2098학년도 1회 석차 기준").selectOption("all");
  await sent(page, "termMockSave", () => dlg(page, "석차 기준 바꾸기").getByRole("button", { name: "바꾸기" }).click());
  await expect(page.getByLabel("2098학년도 1회 석차 기준")).toHaveValue("all", { timeout: 15_000 });
  await expect(name1(page), "석차 기준 뒤").toHaveValue(NAME);

  await tick(page, 3).click();
  await sent(page, "termMockSave", () => dlg(page, "평가 · 리포트에 넣을까요?").getByRole("button", { name: "넣기" }).click());
  await expect(rows(page)).toHaveCount(4, { timeout: 15_000 });
  await expect(name1(page), "잇기 뒤").toHaveValue(NAME);

  await card(page).getByRole("button", { name: "고른 대로 저장" }).click();
  await expect.poll(async () => { const q = dlg(page, "리포트에 넣는 모의고사 바꾸기"); if (await q.isVisible()) await q.getByRole("button", { name: "바꾸기" }).click(); return ((await periods(request)).periods as J[]).map((p) => p.name).join(); }, { timeout: 20_000 }).toContain(NAME);
  await expect(name1(page), "저장하면 고치기가 닫힘").toHaveCount(0);
  await expect(card(page)).toContainText(NAME);
});

test("고치던 사이 다른 분이 기간을 바꿈: 모의고사 표를 새로 받아도 저장할 때 알림 — 말없이 덮지 않음", async ({ page, request }) => {
  await edit(page, 4);
  await name1(page).fill("내가 고친 이름");
  const d = await periods(request), list = (d.periods as J[]);
  await call(request, "reportPeriodSave", { term_id: S.term, from: list.map((p) => ({ no: p.no, ver: p.ver })), periods: list.map((p) => ({ no: p.no, name: p.no === 1 ? "다른 분 이름" : p.name, ids: p.ids })) });
  await page.getByLabel("2098학년도 1회 석차 기준").selectOption("course");
  await sent(page, "termMockSave", () => dlg(page, "석차 기준 바꾸기").getByRole("button", { name: "바꾸기" }).click());
  await expect(name1(page)).toHaveValue("내가 고친 이름");
  await card(page).getByRole("button", { name: "고른 대로 저장" }).click();
  await expect.poll(async () => { const q = dlg(page, "리포트에 넣는 모의고사 바꾸기"); if (await q.isVisible()) await q.getByRole("button", { name: "바꾸기" }).click(); return await page.locator("#toasts").innerText(); }, { timeout: 20_000 }).toContain("다른 분이 먼저 리포트에 넣는 모의고사를 바꿨습니다");
  expect(((await periods(request)).periods as J[]).find((p) => p.no === 1)!.name).toBe("다른 분 이름");
});

test("고친 채 왼쪽 학기 칸 · 다른 메뉴: 먼저 묻고 [머무르기]면 그대로(학기 칸도 되돌아옴) · [버리고 옮기기]면 옮김 · 고친 것이 없으면 묻지 않음", async ({ page }) => {
  await edit(page, 4);
  const q = dlg(page, "화면을 옮길까요?"), term = page.getByLabel("학기", { exact: true });
  await term.selectOption(String(S.term2));
  await expect(q).toContainText("리포트에 넣는 모의고사를 고치고 저장하지 않았습니다");
  await shot(page, "period_draft_2_학기바꾸기_물음");
  await q.getByRole("button", { name: "머무르기" }).click();
  await expect(name1(page)).toHaveValue(NAME);
  await expect(term).toHaveValue(String(S.term));
  await expect(page).toHaveURL(new RegExp(`class/${S.term}/rules`));

  await page.getByLabel("실전특강 화면").getByRole("link", { name: "시간표" }).first().click();
  await expect(q).toBeVisible();
  await q.getByRole("button", { name: "머무르기" }).click();
  await expect(name1(page)).toHaveValue(NAME);

  await term.selectOption(String(S.term2));
  await q.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page).toHaveURL(new RegExp(`class/${S.term2}/rules`));
  await expect(card(page)).toContainText("가상 2학기");
  await expect(name1(page), "다른 학기에 앞 학기의 고치기가 남지 않음").toHaveCount(0);

  // [고치기]만 누르고 고친 것이 없으면 묻지 않음
  await term.selectOption(String(S.term));
  await expect(card(page)).toContainText("가상 1학기");
  await card(page).getByRole("button", { name: "고치기", exact: true }).click();
  await expect(name1(page)).toBeVisible();
  await term.selectOption(String(S.term2));
  await expect(page).toHaveURL(new RegExp(`class/${S.term2}/rules`));
  await expect(q).toHaveCount(0);
});
