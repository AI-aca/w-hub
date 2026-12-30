// 저장 전인 글을 두고 떠날 때 묻는지 보는 공용 시험 부품: 화면 옮김 · 로그아웃 · 새로 고침 셋을 차례로 해 보고 모두 [머무르기]로 남는다.
import { expect as base, type Page } from "@playwright/test";

const expect = base.configure({ timeout: 15_000 });
export const moveAsk = (page: Page) => page.getByRole("dialog", { name: "화면을 옮길까요?" });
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
  const stay = async () => {
    await expect(moveAsk(page)).toContainText(o.msg);
    await moveAsk(page).getByRole("button", { name: "머무르기" }).click();
    await expect(moveAsk(page)).toHaveCount(0);
    expect(await page.evaluate(() => location.hash), "[머무르기]면 보던 화면").toBe(at);
    await o.kept();
  };
  await page.evaluate((h) => { location.hash = h; }, o.away);
  await stay();
  await pressLogout(page);
  await stay();
  expect(await reloadAsks(page)).toEqual(["beforeunload"]);
  await o.kept();
}
/** 저장한 뒤: 묻지 않고 옮겨진다 */
export async function leavesQuietly(page: Page, away: string): Promise<void> {
  expect(await page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true }))), "새로 고침 앞 물음 없음").toBe(true);
  await page.evaluate((h) => { location.hash = h; }, away);
  await expect.poll(() => page.evaluate(() => location.hash.split("?")[0])).toBe(away);
  await expect(moveAsk(page)).toHaveCount(0);
}
