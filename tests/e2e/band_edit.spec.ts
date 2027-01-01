// 붉은 줄 '저장됐는지 알 수 없습니다'가 줄을 고치는 저장 · 여러 명 등록에서도 다시 저장이 되면 걷히는가(shared/ui/net_lost.ts sameRow · past_keys), 다른 줄의 저장으로는 남는가.
//   같이: 여러 반 석차 · 새 학기 표에서 모의고사 점수로 셈한 칸의 이름('모의고사 과학 평균' — 반별 성적의 '과학 평균'은 평가 점수라 이름을 가름). 자료는 모두 가상
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction } from "./save_walk_kit";
import { seedTermMock } from "./term_mock_seed";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 150_000 });
const OWNER = "owner@test.kr", WS = "weiz", S: J = {}, one = shooter("band_edit"), LOAD = { timeout: 20_000 };
const shot = async (page: Page, n: string) => { for (const [width, height] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width, height }); await one(page, `${n}_${width}`); } };
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
let call: (a: string, b?: J) => Promise<J>;
const kid = async (id: string) => (await call("studentGet", { id })).student as J;
const names = async (p: string) => ((await call("studentList")).rows as J[]).map((r) => r.name as string).filter((n) => n.startsWith(p)).sort();
/** 다음 한 번의 a 요청은 서버까지 가되 답은 버린다 */
async function loseNext(page: Page, a: string): Promise<{ n(): number }> {
  let n = 0;
  await page.route(API, async (r) => { if (n || (r.request().postDataJSON() as J | null)?.action !== a) return r.fallback(); n++; await r.fetch(); await r.abort("internetdisconnected"); });
  return { n: () => n };
}
const band = (page: Page) => page.locator("#net .net-band");
const unsure = (page: Page) => expect(band(page)).toContainText("저장됐는지 알 수 없습니다", LOAD);
const gone = async (page: Page, why: string) => { await expect(band(page), why).toHaveCount(0); await page.waitForTimeout(600); await expect(band(page), why).toHaveCount(0); };

test.beforeAll(async ({ playwright }) => {
  await resetDb();
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장");
  call = (a, b = {}) => apiCall(rq, a, b, tk, WS);
  for (const n of ["가상띠갑", "가상띠을"]) S[n] = (await call("studentSave", { name: n, school_name: "가상중" })).id;
});

const dlg = (page: Page) => page.getByRole("dialog", { name: "학생 정보 고치기" });
async function memo(page: Page, id: string, text: string): Promise<void> {
  if (!page.url().includes(`/students/${id}`)) await page.goto(`/#/${WS}/students/${id}`);
  if (!await dlg(page).count()) await page.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
  await dlg(page).locator('textarea[name="memo"]').fill(text);
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
}

test("줄 고치기: 서버에 닿지 못한 저장 뒤 값을 바꿔 다시 저장하면 붉은 줄이 걷힘", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/students/${S.가상띠갑}`);
  const cut = await failAction(page, "studentSave", "cut");
  await memo(page, S.가상띠갑, "가상 첫 글");
  await unsure(page);
  await shot(page, "1_끊긴_뒤");
  cut.off();
  await memo(page, S.가상띠갑, "가상 고친 글");
  await expect(dlg(page)).toHaveCount(0);
  await gone(page, "같은 학생을 고쳐 저장함");
  await shot(page, "2_다시_저장한_뒤");
  expect((await kid(S.가상띠갑)).memo).toBe("가상 고친 글");
});

test("줄 고치기: 들어갔는데 답만 끊김 → 남은 줄은 '다른 분이 먼저' 물음에 답하고 저장해야 걷힘", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/students/${S.가상띠을}`);
  const L = await loseNext(page, "studentSave");
  await memo(page, S.가상띠을, "가상 들어간 글");
  await expect.poll(L.n).toBe(1);
  await unsure(page);
  await memo(page, S.가상띠을, "가상 다시 고친 글");
  const box = dlg(page).getByTestId("stu-conflict");
  await expect(box).toBeVisible();
  await unsure(page); // 아직 저장되지 않음
  await box.getByRole("button", { name: "내가 고친 칸만 내 내용으로" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await gone(page, "물음에 답하고 저장함");
  expect((await kid(S.가상띠을)).memo).toBe("가상 다시 고친 글");
});

test("칸 고치기(반 이름): 다른 값으로 다시 저장해도 걷힘 · 다른 반의 저장으로는 남음", async ({ page }) => {
  await call("classSetup", { kind: "course", name: "가상 띠과정" });
  const course_id = ((await call("classMeta")).courses as J[]).find((c) => c.name === "가상 띠과정")!.id;
  await call("classSetup", { kind: "term", course_id, name: "가상 띠학기", starts_on: day(-40), ends_on: day(20) });
  for (const name of ["가상한반", "가상두반"]) await call("classSetup", { kind: "class", course_id, name });
  await openAs(page, OWNER, `/#/${WS}/class/${((await call("classMeta")).terms as J[]).find((t) => t.name === "가상 띠학기")!.id}/setup`);
  const d = page.getByRole("dialog", { name: "반 고치기", exact: true });
  const put = async (k: string, v: string) => { if (!await d.count()) await page.getByRole("button", { name: `${k} 고치기`, exact: true }).click(); await d.getByLabel("이름", { exact: true }).fill(v); await d.getByRole("button", { name: "저장", exact: true }).click(); };
  const cut = await failAction(page, "setupCell", "cut");
  await put("가상한반", "가상끊긴반");
  await unsure(page);
  cut.off();
  await d.getByRole("button", { name: "취소", exact: true }).click();
  await page.getByRole("button", { name: "버리고 닫기", exact: true }).click();
  await expect(d).toHaveCount(0);
  await put("가상두반", "가상둘째반");
  await expect(d).toHaveCount(0);
  await page.waitForTimeout(600);
  await unsure(page);
  await put("가상한반", "가상바른반");
  await expect(d).toHaveCount(0);
  await gone(page, "같은 반의 이름을 다른 값으로 저장함");
});

test("여러 명 등록: 답만 끊긴 뒤 줄을 고치고 빼서 [그대로 등록]하면 앞서 들어간 학생 이름을 알리고 붉은 줄이 걷힘", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/students`);
  const d = page.getByRole("dialog", { name: "학생 등록" }), go = d.getByRole("button", { name: "등록", exact: true }), L = await loseNext(page, "studentBulkSave");
  await page.getByRole("button", { name: "+ 학생 등록" }).first().click();
  await d.getByRole("tab", { name: "여러 명" }).click();
  const all = d.getByLabel("모두 이 센터로");
  if (await all.isEnabled()) await all.selectOption({ index: 1 });
  for (const [i, n] of ["가상줄하나", "가상줄둘", "가상줄셋"].entries()) await d.getByLabel(`${i + 1}번째 줄 이름`).fill(n);
  await go.click();
  await expect.poll(L.n).toBe(1);
  await expect(go).toBeEnabled();
  await unsure(page);
  await d.getByLabel("2번째 줄 이름").fill("가상줄넷"); // 고친 줄
  await d.getByRole("button", { name: "3번째 줄 삭제" }).click(); // 뺀 줄
  await go.click();
  await page.getByRole("dialog", { name: "앞서 보낸 등록을 먼저 확인할까요?" }).getByRole("button", { name: "그대로 등록" }).click();
  await expect(d).toHaveCount(0);
  await expect(page.locator("#toasts")).toContainText("2명을 등록했습니다. 앞서 답을 못 받은 등록도 들어가 있습니다: 가상줄둘, 가상줄셋. 잘못 들어간 학생이면 학생 화면에서 [명단에서 빼기]를 누르세요.");
  await gone(page, "앞 등록이 들어간 것을 알림");
  await shot(page, "3_여러명_알림");
  expect(await names("가상줄")).toEqual(["가상줄넷", "가상줄둘", "가상줄셋", "가상줄하나"]);
});

test("여러 명 등록: 앞 등록이 서버에 닿지 못했으면 다른 말 없이 붉은 줄만 걷힘", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/students`);
  const d = page.getByRole("dialog", { name: "학생 등록" }), go = d.getByRole("button", { name: "등록", exact: true }), cut = await failAction(page, "studentBulkSave", "cut");
  await page.getByRole("button", { name: "+ 학생 등록" }).first().click();
  await d.getByRole("tab", { name: "여러 명" }).click();
  const all = d.getByLabel("모두 이 센터로");
  if (await all.isEnabled()) await all.selectOption({ index: 1 });
  await d.getByLabel("1번째 줄 이름").fill("가상못간이");
  await go.click();
  await unsure(page);
  cut.off();
  await d.getByLabel("1번째 줄 이름").fill("가상간이");
  await go.click();
  await page.getByRole("dialog", { name: "앞서 보낸 등록을 먼저 확인할까요?" }).getByRole("button", { name: "그대로 등록" }).click();
  await expect(d).toHaveCount(0);
  await expect(page.locator("#toasts")).toContainText("1명을 등록했습니다.");
  await expect(page.locator("#toasts")).not.toContainText("앞서 답을 못 받은");
  await gone(page, "앞 등록이 안 들어간 것을 확인함");
  expect(await names("가상못간")).toEqual([]);
});

test("칸 이름: 여러 반 석차(화면 · 엑셀) · 새 학기 표는 '모의고사 과학 평균', 반별 성적은 '과학 평균' 그대로 — 값은 모의고사 과학 점수의 평균", async ({ page }) => {
  await call("classSetup", { kind: "course", name: "가상 이름과정" });
  const at = async (k: string, n: string) => ((await call("classMeta"))[k] as J[]).find((x) => x.name === n)!.id, course_id = await at("courses", "가상 이름과정");
  await call("classSetup", { kind: "term", course_id, name: "가상 이번학기", starts_on: day(-40), ends_on: day(20) });
  await call("classSetup", { kind: "term", course_id, name: "가상 다음학기", starts_on: day(30), ends_on: day(90) });
  await call("classSetup", { kind: "subject", course_id, name: "대수", category: "수학" });
  await call("classSetup", { kind: "class", course_id, name: "가상이름반" });
  const [term, cls, sub, id] = [await at("terms", "가상 이번학기"), await at("classes", "가상이름반"), await at("subjects", "대수"), S.가상띠갑];
  await call("sessionSave", { term_id: term, on_date: day(-10), start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: cls, subject_id: sub, staff_id: null }] });
  await call("rosterAdd", { course_id, student_ids: [id] });
  await call("rosterSave", { course_id, student_id: id, ver: ((await call("rosterList", { course_id })).rows as J[])[0].ver, class_id: cls });
  for (const [round, s] of [[1, 15], [2, 28]]) await seedTermMock(call, { term_id: term, school_year: 2096, round, date: day(-9 + round), mathMax: 40, sciMax: 30, rows: [{ student_id: id, m: 30, s }] });
  const heads = (l: string) => page.getByRole("table", { name: l }).locator("thead th").allInnerTexts(), clean = (t: string[]) => t.map((x) => x.replace(/[▲▼\s]+/g, " ").trim());
  await openAs(page, OWNER, `/#/${WS}/class/${term}/rank`);
  const t = page.locator('table[aria-label$="석차"]');
  await expect(t.locator("tbody tr")).toHaveCount(1, LOAD);
  const h = clean(await t.locator("thead th").allInnerTexts()), i = h.indexOf("모의고사 과학 평균");
  expect(h).not.toContain("과학 평균");
  await expect(t.locator("tbody tr").first().locator("th, td").nth(i)).toHaveText("71.7"); // (15 + 28) ÷ 2 ÷ 30 × 100
  await shot(page, "4_여러반석차");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click()]);
  const x = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows;
  expect([x[0][i], Math.round(Number(x[1][i]) * 10) / 10]).toEqual(["모의고사 과학 평균", 71.7]);
  await page.goto(`/#/${WS}/class/${term}/roster`);
  await page.getByRole("tab", { name: "새 학기 반" }).click();
  await expect(page.getByRole("table", { name: "새 학기 반 나누기 명단" }).locator("tbody tr")).toHaveCount(1, LOAD);
  expect(clean(await heads("새 학기 반 나누기 명단"))).toContain("모의고사 과학 평균");
  await shot(page, "5_새학기");
  await page.goto(`/#/${WS}/class/${term}/dash`);
  await expect(page.getByRole("columnheader", { name: "과학 평균", exact: true }).first()).toBeVisible(LOAD);
});
