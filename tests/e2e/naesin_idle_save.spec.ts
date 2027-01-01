// 내신 성적 입력: 칸을 떠나지 않아도 잠시 멈추면 저장한다(틀262 — 전에는 떠날 때만). 덜 친 점수는 보내지 않고, 이어 친 글은 그대로 이어서 저장한다. 자료는 모두 가상.
import { expect as expect0, type Locator, type Page, test } from "@playwright/test";
import { type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { naesinYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = expect0.configure({ timeout: 20_000 }), S: J = {}, Y = naesinYear - 1;
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const db = testDb();
test.afterAll(() => db.end());
test.beforeAll(resetDb);

const settle = async (p: Page) => { await expect(p.locator(".loading")).toHaveCount(0); };
const to = async (p: Page, h: string) => { await p.evaluate((x) => { location.hash = x; }, h); await settle(p); };
const start = async (p: Page) => { await prepare(p); await p.goto("/"); await loginAs(p, OWNER.email, OWNER.name); await settle(p); };
/** 이 동작의 답을 붙잡는다: open() 을 부를 때까지 화면에 오지 않는다. n = 서버로 보낸 수 */
async function holdAnswer(p: Page, action: string): Promise<{ n: number; open: () => void }> {
  let open = () => {};
  const gate = new Promise<void>((ok) => { open = ok; }), h = { n: 0, open };
  await p.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action) return r.fallback();
    const x = await r.fetch(); h.n++;
    await gate; await r.fulfill({ response: x });
  });
  return h;
}

test("준비", async ({ request }) => {
  test.setTimeout(150_000);
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  S.ws = S.wsA; S.c = S.cA;
});

const nae = (e: string) => `#/${S.ws}/naesin/input?c=${S.c}&y=${Y}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent(e)}`;
const row = (p: Page) => p.locator(".main tr[data-row]").first();
const box = (p: Page, f: string): Locator => row(p).locator(`input[data-f="${f}"]`);
const inDb = async (id: number): Promise<J> => (await db`select score::float8 as score, memo from assess.attempts where id = ${id}`)[0];
const sent = (p: Page) => { const a: J[] = []; p.on("request", (r) => { if (r.url() === API) { const x = r.postDataJSON() as J | null; if (x?.action === "naesinCell") a.push(x); } }); return a; };
const openRow = async (p: Page): Promise<number> => { await start(p); await to(p, nae("2-기말")); await expect(box(p, "score")).toBeEnabled(); return Number(await row(p).getAttribute("data-row")); };
const retype = async (p: Page, c: Locator, v: string) => { await c.click(); await p.keyboard.press("Control+A"); await p.keyboard.type(v); };
const IDLE = 1900; // 멈춤(1.2초)보다 길게

test("내신 점수: 칸을 떠나지 않아도 잠시 멈추면 저장 · 덜 친 점수는 보내지 않음 · 떠날 때 또 보내지 않음", async ({ page }) => {
  const id = await openRow(page), got = sent(page), c = box(page, "score");
  await retype(page, c, "61");
  await expect.poll(async () => (await inDb(id)).score, "머문 채 저장됨").toBe(61);
  await expect(c).toBeFocused();
  await expect(page.locator(".main .savest")).toHaveText("저장됨");
  await prPhoto(page, 0, "stay-saved"); await prPhoto(page, 0, "stay-saved-1280", 1280);
  await expect(c, "사진을 찍어도 커서는 그 칸").toBeFocused();
  await page.keyboard.type(".");
  await page.waitForTimeout(IDLE); // 보내지 않는 것을 본다
  expect(got.length, "덜 친 점수(61.)").toBe(1);
  await expect(c, "빨간 칸도 아님").not.toHaveAttribute("aria-invalid", "true");
  await page.keyboard.type("5");
  await expect.poll(async () => (await inDb(id)).score, "이어 친 점수").toBe(61.5);
  await expect(c).toHaveValue("61.5");
  await c.blur();
  await page.waitForTimeout(IDLE);
  expect(got.map((x) => x.value), "떠날 때 같은 값을 또 보내지 않음").toEqual(["61", "61.5"]);
  await retype(page, c, "615");
  await page.waitForTimeout(IDLE);
  expect(got.length, "머무는 동안 틀린 점수는 보내지 않음").toBe(2);
  await c.blur();
  await expect(c, "떠나면 전처럼 빨간 칸").toHaveAttribute("aria-invalid", "true");
  await retype(page, c, "62"); await c.blur();
  await expect.poll(async () => (await inDb(id)).score).toBe(62);
  await expect(page.getByTestId("conflict")).toHaveCount(0);
});

test("내신 비고: 멈출 때마다 저장되고 치던 자리와 띄어쓰기가 그대로 · 되돌려 치면 되돌린 글이 저장됨", async ({ page }) => {
  const id = await openRow(page), c = box(page, "memo");
  await retype(page, c, "가상 비고 ");
  await expect.poll(async () => (await inDb(id)).memo).toBe("가상 비고");
  await expect(page.locator(".main .savest")).toHaveText("저장됨");
  await expect(c, "끝의 띄어쓰기가 남아 이어 칠 수 있음").toHaveValue("가상 비고 ");
  await page.keyboard.type("둘째");
  await expect.poll(async () => (await inDb(id)).memo).toBe("가상 비고 둘째");
  await expect(c).toBeFocused();
  await page.keyboard.type(" ");
  await page.waitForTimeout(IDLE); // 띄어쓰기만 더한 채 멈춤: 보낼 것이 없고 칸도 그대로
  await expect(c, "멈춘 사이 띄어쓰기가 사라지지 않음").toHaveValue("가상 비고 둘째 ");
  await retype(page, c, "가상 비고");
  await expect.poll(async () => (await inDb(id)).memo, "앞 글로 되돌린 것도 저장").toBe("가상 비고");
  await c.blur();
  await page.reload(); await settle(page);
  await expect(box(page, "memo")).toHaveValue("가상 비고");
});

test("내신 비고: 머문 채 저장이 겹쳤다는 답을 기다리는 사이 더 친 글도 묻고 나서 저장(말없이 덮지 않음)", async ({ page }) => {
  const id = await openRow(page), c = box(page, "memo");
  const h = await holdAnswer(page, "naesinCell");
  await db`update assess.attempts set memo = '다른 분이 먼저 쓴 비고', ver = ver + 1 where id = ${id}`; // 시험 번호(rev)는 그대로라 화면은 아직 모른다
  await retype(page, c, "내가 머문 채 친 글");
  await expect.poll(() => h.n).toBe(1);
  await page.keyboard.type(" 더 침");
  h.open();
  const ask = page.getByTestId("conflict");
  await expect(ask).toContainText("다른 분이 먼저 쓴 비고");
  await expect(ask, "그사이 더 친 글까지").toContainText("내가 머문 채 친 글 더 침");
  await prPhoto(page, 0, "stay-clash"); await prPhoto(page, 0, "stay-clash-1280", 1280);
  await page.waitForTimeout(IDLE);
  expect((await inDb(id)).memo, "고르기 전에는 덮지 않음").toBe("다른 분이 먼저 쓴 비고");
  await page.getByRole("button", { name: "내 값으로 바꾸기" }).click();
  await expect.poll(async () => (await inDb(id)).memo).toBe("내가 머문 채 친 글 더 침");
  await expect(c).toHaveValue("내가 머문 채 친 글 더 침");
});

/** 다른 분이 그 칸을 고침. seen = 내 화면의 5초 확인이 받아 오게(시험 번호도 올림) */
const otherSets = async (id: number, score: number, seen: boolean) => {
  await db`update assess.attempts set score = ${score}, ver = ver + 1, updated_at = now() where id = ${id}`;
  if (seen) await db`update assess.assessments set rev = rev + 1, updated_at = now() where id = (select assessment_id from assess.attempts where id = ${id})`;
};
/** 겹침을 묻고, 고르기 전에는 다른 분 값 그대로인지. 그다음 단추를 누른다 */
const asked = async (page: Page, id: number, theirs: number, mine: string, pick: "그대로 두기" | "내 값으로 바꾸기") => {
  const ask = page.getByTestId("conflict");
  await expect(ask, "말없이 덮지 않고 물음").toContainText(`다른 분이 넣은 값: ${theirs}`);
  await expect(ask).toContainText(`내가 넣은 값: ${mine}`);
  await page.waitForTimeout(IDLE);
  expect((await inDb(id)).score, "고르기 전에는 다른 분 값 그대로").toBe(theirs);
  await page.getByRole("button", { name: pick === "그대로 두기" ? /^다른 분 값.*그대로 두기$/ : /^내 값.*으로 바꾸기$/ }).click();
  await expect(ask).toHaveCount(0);
};

test("내신 점수: 다른 분이 먼저 바꾼 칸에 머문 채 저장되면 묻고 덮지 않음 · 그대로 두기 · 내 값으로 바꾸기", async ({ page }) => {
  const id = await openRow(page), c = box(page, "score");
  await otherSets(id, 70, false); // 화면은 아직 모른다
  await retype(page, c, "95");
  await asked(page, id, 70, "95", "그대로 두기");
  await expect(c).toHaveValue("70");
  expect((await inDb(id)).score).toBe(70);
  await otherSets(id, 71, false);
  await retype(page, c, "95");
  await asked(page, id, 71, "95", "내 값으로 바꾸기");
  await expect.poll(async () => (await inDb(id)).score).toBe(95);
  await expect(c).toHaveValue("95");
});

for (const seen of [false, true]) test(`내신 점수: 머문 채 저장된 뒤 다른 분이 고치고 이어 치면 묻고 덮지 않음(${seen ? "새 값이 내 화면에 온 뒤" : "내 화면이 아직 모를 때"})`, async ({ page }) => {
  const id = await openRow(page), c = box(page, "score");
  await retype(page, c, seen ? "81" : "82");
  await expect.poll(async () => (await inDb(id)).score).toBe(seen ? 81 : 82);
  await expect(page.locator(".main .savest")).toHaveText("저장됨");
  await otherSets(id, 70, seen);
  if (seen) await expect(c, "5초 확인이 받아 온 값").toHaveValue("70");
  await expect(c, "칸을 떠나지 않음").toBeFocused();
  await page.keyboard.press("End"); await page.keyboard.type(".5"); // 모르고 이어 침
  const mine = seen ? "70.5" : "82.5";
  await asked(page, id, 70, mine, "내 값으로 바꾸기");
  await expect.poll(async () => (await inDb(id)).score).toBe(Number(mine));
  await retype(page, c, "83"); // 답한 뒤에는 혼자 고치는 것이라 묻지 않음
  await expect.poll(async () => (await inDb(id)).score).toBe(83);
  await c.blur();
  await otherSets(id, 60, true);
  await expect(c).toHaveValue("60");
  await retype(page, c, "84"); await c.blur(); // 떠났다가 새로 본 값을 고친 것도 묻지 않음
  await expect.poll(async () => (await inDb(id)).score).toBe(84);
  await expect(page.getByTestId("conflict")).toHaveCount(0);
});

test("내신 점수: 저장 답을 기다리는 사이 더 치고, 그사이 다른 분이 고쳤으면 묻고 덮지 않음", async ({ page }) => {
  const id = await openRow(page), c = box(page, "score"), h = await holdAnswer(page, "naesinCell");
  await retype(page, c, "9");
  await expect.poll(() => h.n).toBe(1);
  await page.keyboard.type("1."); // 덜 친 글이라 아직 보내지 않음
  await otherSets(id, 70, true);
  h.open();
  await expect(page.locator(".main .savest")).toHaveText("저장됨");
  await page.waitForTimeout(6000); // 5초 확인이 다른 분 값을 받아 온다
  await expect(c, "치던 글은 그대로").toHaveValue("91.");
  await page.keyboard.type("5");
  await asked(page, id, 70, "91.5", "그대로 두기");
  await expect(c).toHaveValue("70");
});

for (const W of ["A", "B"] as const) test(`내신 점수(작업공간 ${W}): 1280 폭에서도 85.5 와 100 이 저장된 줄 · 새 줄에서 잘리지 않음`, async ({ page }) => {
  await start(page);
  const [ws, c] = W === "A" ? [S.wsA, S.cA] : [S.wsB, S.cB], all = page.locator('.main tr[data-row] input[data-f="score"]');
  await db`delete from assess.attempts where center_id = ${c} and kind = 'naesin' and grade_at like '고%'`; // 고등학생이 섞이면 표가 둘로 나뉘며 칸 폭이 60px 로 묶인다 — 잘리던 것은 중학교만 있는 표
  await to(page, `#/${ws}/naesin/input?c=${c}&y=${naesinYear}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`);
  await expect.poll(() => all.count(), "저장된 줄이 둘 이상인 시험").toBeGreaterThan(1);
  const ids = await page.locator(".main tr[data-row]").evaluateAll((a) => a.map((e) => Number((e as HTMLElement).dataset.row)));
  await db`update assess.attempts set score = case when id = ${ids[0]} then 85.5 else 100 end where id in (${ids[0]}, ${ids[1]})`;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.reload(); await settle(page);
  await expect(all.nth(0)).toHaveValue("85.5");
  await expect(all.nth(1)).toHaveValue("100");
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄", exact: true }).click();
  const fresh = page.getByLabel("새 줄 점수").first();
  await fresh.fill("85.5"); await fresh.blur();
  for (const [box1, at] of [[all.nth(0), "저장된 85.5"], [all.nth(1), "저장된 100"], [fresh, "새 줄 85.5"]] as const) {
    await expect.poll(() => box1.evaluate((e: HTMLInputElement) => { // 글자 폭 + 안쪽 여백이 칸 안에 드는지
      const st = getComputedStyle(e), g = document.createElement("canvas").getContext("2d")!;
      g.font = st.font;
      return e.clientWidth - g.measureText(e.value).width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
    }), { message: `${at}: 점수 칸에 남는 폭` }).toBeGreaterThanOrEqual(0);
  }
  await expect.poll(() => page.locator(".main table th").evaluateAll((a) => a.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)), "잘린 머리 글자").toEqual([]);
  await prPhoto(page, 0, `score-${W.toLowerCase()}-1280`, 1280); await prPhoto(page, 0, `score-${W.toLowerCase()}`);
});
