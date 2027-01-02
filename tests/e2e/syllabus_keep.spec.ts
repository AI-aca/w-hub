// 수업 계획서를 '덜 쓴 과목만'으로 거르고 이어 쓸 때: 앞 과목을 다 써도 목록에 남고, 치던 글은 치던 그 과목에 저장된다. 자료는 모두 가상.
import { type APIRequestContext, expect as expect0, type Page, test } from "@playwright/test";
import { wipForget, wipKept } from "../../web/src/areas/class/syllabus_keep";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

const expect = expect0.configure({ timeout: 20_000 }), S: J = {};
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(async ({ request }) => {
  test.setTimeout(150_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  S.term = (await call(request, owner, "classMeta", {}, S.wsA)).terms.find((t: J) => t.name === "가상 학기").id;
});

test("셈: 열어 둔 동안 다 쓴 과목은 남고, 조건을 다시 고르거나 다른 화면에 다녀오면 빠짐(브라우저 없이)", () => {
  const left: J = { 1: true, 2: true, 3: false, 4: true }, list = [1, 2, 3, 4].map((id) => ({ id }));
  const ids = (key: string) => wipKept(list, key, (s) => !left[s.id]).map((s) => s.id);
  expect(ids("a"), "처음부터 다 쓴 과목은 없음").toEqual([1, 2, 4]);
  left[1] = false;
  expect(ids("a"), "방금 다 쓴 과목은 그 자리에").toEqual([1, 2, 4]);
  left[3] = true;
  expect(ids("a"), "칸을 비운 과목은 제자리에 들어옴").toEqual([1, 2, 3, 4]);
  expect(ids("b"), "다른 학기 · 조건").toEqual([2, 3, 4]);
  left[2] = false; wipForget();
  expect(ids("b"), "다시 고름").toEqual([3, 4]);
});

const settle = (p: Page) => expect(p.locator(".main .loading, .loading")).toHaveCount(0);
const cards = (p: Page) => p.locator('section[aria-label$=" 수업 계획서"]');
const names = (p: Page) => cards(p).evaluateAll((a) => a.map((x) => x.getAttribute("aria-label")!.replace(" 수업 계획서", "")));
const subs = async (rq: APIRequestContext): Promise<J[]> => (await call(rq, S.owner, "syllabusList", { term_id: S.term }, S.wsA)).subjects;

test("'덜 쓴 과목만'에서 마지막 칸을 채우고 바로 다음 과목에 치면, 저장 답이 온 뒤 이어 친 글도 그 과목에", async ({ page, request }) => {
  const [a] = await subs(request);
  for (const field of ["goal", "content", "diff"]) await call(request, S.owner, "syllabusSave", { term_id: S.term, subject_id: a.id, field, value: "가상 글", from: "" }, S.wsA);
  await prepare(page); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name);
  await page.goto(`/#/${S.wsA}/class/${S.term}/syllabus`); await settle(page);
  await page.getByLabel("상태", { exact: true }).selectOption({ label: "덜 쓴 과목만" });
  const was = await names(page); expect(was.length).toBeGreaterThan(2); expect(was[0]).toBe(a.name);
  let open = () => {}, n = 0; const gate = new Promise<void>((ok) => { open = ok; });
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== "syllabusSave" || b.subject_id !== a.id) return r.fallback();
    const x = await r.fetch(); n++; await gate; await r.fulfill({ response: x });
  });
  await cards(page).nth(0).locator("textarea").nth(3).click(); await page.keyboard.type("가상 한 줄"); await page.keyboard.press("Tab");
  await expect.poll(() => n).toBe(1);
  const box = page.locator(`section[aria-label="${was[1]} 수업 계획서"] textarea`).first();
  await expect(box, "Tab 은 다음 과목의 첫 칸").toBeFocused();
  await page.keyboard.type("앞 글 ");
  open();
  await expect(page.locator(".head .cond")).toContainText(/네 칸을 다 쓴 과목 1 \//);
  await page.keyboard.type("이어 친 글"); await page.keyboard.press("Tab");
  await expect(page.locator(".main .savest")).toHaveText("저장됨");
  await page.waitForTimeout(1000);
  const goal = Object.fromEntries((await subs(request)).map((s) => [s.name, s.goal]));
  expect([was[1], was[2]].map((x) => goal[x]), "둘째 과목에만 온전히").toEqual(["앞 글 이어 친 글", ""]);
  expect(await names(page), "다 쓴 과목도 그 자리에").toEqual(was);
  await expect(cards(page).nth(0).locator(".chip")).toHaveText("다 씀");
  for (const w of [1707, 1280] as const) await prPhoto(page, 0, `syllabus-keep${w === 1280 ? "-1280" : ""}`, w);
  // 조건을 다시 고르면 다 쓴 과목은 빠짐 · 다른 화면에 다녀와도
  await page.getByLabel("상태", { exact: true }).selectOption({ label: "모든 상태" });
  await page.getByLabel("상태", { exact: true }).selectOption({ label: "덜 쓴 과목만" });
  await expect.poll(() => names(page)).toEqual(was.slice(1));
});
