// 저장 전인 글을 두고 떠날 때 묻는지 보는 공용 시험 부품: 화면 옮김 · 로그아웃 · 새로 고침 셋을 차례로 해 보고 모두 [머무르기]로 남는다.
import { expect as base, type Page } from "@playwright/test";
import { prPhoto } from "./pr_photo";

const expect = base.configure({ timeout: 15_000 });
export const moveAsk = (page: Page) => page.getByRole("dialog", { name: "화면을 옮길까요?" });
export const outAsk = (page: Page) => page.getByRole("dialog", { name: "로그아웃할까요?" });
export async function pressLogout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.locator(".top .me .pop").getByRole("button", { name: "로그아웃" }).click();
}
/** 새로 고침(브라우저 물음이 뜨면 취소) → 뜬 물음의 종류 */
export async function reloadAsks(page: Page): Promise<string[]> {
  const kinds: string[] = [];
  const on = (d: { type(): string; dismiss(): Promise<void> }) => { kinds.push(d.type()); void d.dismiss(); };
  page.on("dialog", on);
  await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
  await expect.poll(() => kinds.length, "새로 고침 앞에서 물음").toBeGreaterThan(0);
  page.off("dialog", on);
  return kinds;
}
/** msg = 물음 글 · away = 옮겨 갈 주소 · kept = 쓴 글이 그대로인지 보는 일 */
export async function asksBeforeLeave(page: Page, o: { msg: string; away: string; kept: () => Promise<void> }): Promise<void> {
  const at = await page.evaluate(() => location.hash);
  const stay = async (out = false) => {
    const d = (out ? outAsk : moveAsk)(page);
    await expect(d).toContainText(o.msg);
    await expect(d).toContainText(out ? "로그아웃하면" : "옮기면");
    await expect(d.getByRole("button", { name: out ? "버리고 로그아웃" : "버리고 옮기기", exact: true })).toBeVisible();
    await d.getByRole("button", { name: "머무르기" }).click();
    await expect(d).toHaveCount(0);
    expect(await page.evaluate(() => location.hash), "[머무르기]면 보던 화면").toBe(at);
    await o.kept();
  };
  await page.evaluate((h) => { location.hash = h; }, o.away);
  await stay();
  await pressLogout(page);
  await stay(true);
  expect(await reloadAsks(page)).toEqual(["beforeunload"]);
  await o.kept();
}
/** 창 닫기 경고만 거는 화면의 로그아웃: 물음 → [머무르기]면 쓴 글 그대로 → [버리고 로그아웃]이면 로그인 화면(브라우저 물음이 또 뜨지 않음) */
export async function logoutAsks(page: Page, kept: () => Promise<void>, then: "out" | "stay" = "out", photo = ""): Promise<void> {
  const d = outAsk(page);
  await pressLogout(page);
  await expect(d).toContainText("저장하지 않은 내용이 있거나 저장하는 중입니다.");
  if (photo) await prPhoto(page, 885, photo);
  await d.getByRole("button", { name: "머무르기" }).click();
  await expect(d).toHaveCount(0);
  await kept();
  if (then === "stay") return;
  const again: string[] = [];
  page.on("dialog", (x) => { again.push(x.type()); void x.accept(); });
  await pressLogout(page);
  await d.getByRole("button", { name: "버리고 로그아웃" }).click();
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
  expect(again, "브라우저 물음은 뜨지 않음").toEqual([]);
}
/** 저장한 뒤: 묻지 않고 옮겨진다 */
export async function leavesQuietly(page: Page, away: string): Promise<void> {
  expect(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true }))), "새로 고침 앞 물음 없음").toBe(true);
  await page.evaluate((h) => { location.hash = h; }, away);
  await expect.poll(() => page.evaluate(() => location.hash.split("?")[0])).toBe(away);
  await expect(moveAsk(page)).toHaveCount(0);
}
