// 저장 중 이어 쓴 글 시험(form_more · diag_more)이 같이 쓰는 걸음. 저장하는 창 · 칸마다 같은 길 셋:
//   ① 그냥 저장(원래 되던 길) ② 답이 600ms 늦는 동안 더 씀 → 글이 남고 알림 ③ [저장] 한 번 더 → 서버에 더 쓴 글 · 창 닫힘.
import { expect as base, type Locator, type Page } from "@playwright/test";
import { API } from "./urls";

const expect = base.configure({ timeout: 30_000 });
export const LATE = 600;
export const MORE = "저장하는 동안 더 고친 내용은 아직 저장 전입니다";

/** 그 동작의 답만 늦게(서버는 바로 저장 — 느린 인터넷). off() 로 끝냄 */
export async function lateAnswer(page: Page, action: string, on: () => boolean = () => true, ms = LATE): Promise<void> {
  await page.route(API, async (r) => {
    if (!on() || !(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    const res = await r.fetch(); await new Promise((ok) => setTimeout(ok, ms)); await r.fulfill({ response: res });
  });
}

/** 저장 안 된 것이 남았다는 알림은 어디서나 노란 경고(초록 알림 아님) · 그동안 머리에 '저장됨'이 없음(12-28) */
export async function notSaved(page: Page): Promise<void> {
  const say = page.getByText(/아직 저장 전입니다|칸에 남겨 두었습니다/).filter({ visible: true });
  await expect(say.first()).toBeVisible();
  for (const el of await say.all()) {
    const box = await el.evaluate((x) => x.closest(".toast, .callout")?.className ?? "알림 상자가 아님");
    expect(box, "남은 것 알림은 노란 경고").toMatch(/callout|toast warn/);
  }
  await expect(page.locator(".savest.ok").filter({ visible: true }), "남은 것이 있는 동안 '저장됨'이 아님").toHaveCount(0);
}

export interface Case {
  action: string;
  /** 창 열기(칸만 있는 화면은 없음) */
  open?: () => Promise<void>;
  /** 창(칸만 있는 화면은 없음 — 닫히지 않음) */
  box?: Locator; field: Locator; save: Locator; stored: () => Promise<string>;
  /** 서식 글 칸(글상자가 아님) */
  rich?: boolean;
  /** 넣을 글 셋(보통 저장 · 누른 때 · 더 쓴 것) */
  v: [string, string, string]; pic?: (page: Page) => Promise<void>;
}
export async function walk(page: Page, c: Case): Promise<void> {
  let late = false;
  // 저장 뒤 목록을 새로 받는 것까지 끝난 뒤에 다시 연다
  const on = new Set<unknown>();
  page.on("request", (q) => { if (q.url() === API) on.add(q); });
  for (const e of ["requestfinished", "requestfailed"] as const) page.on(e as "requestfinished", (q) => { on.delete(q); });
  const quiet = async () => { await page.waitForTimeout(200); await expect.poll(() => on.size, { timeout: 30_000 }).toBe(0); await page.waitForTimeout(200); };
  await lateAnswer(page, c.action, () => late);
  const press = async () => { await expect(c.save).toBeEnabled(); await c.save.click(); };
  const shut = async () => { if (c.box) await expect(c.box, "저장하면 창이 닫힘").toHaveCount(0); };
  const has = async (v: string, why: string) => { if (c.rich) await expect(c.field, why).toHaveText(v); else await expect(c.field, why).toHaveValue(v); };
  // ① 원래 되던 길
  await c.open?.();
  await c.field.fill(c.v[0]);
  await press(); await shut();
  await expect.poll(c.stored, "보통 저장").toBe(c.v[0]);
  await quiet();
  // ② 답이 늦는 동안 더 씀
  await c.open?.();
  await has(c.v[0], "다시 열면 저장된 글");
  await c.field.fill(c.v[1]);
  await expect(c.save).toBeEnabled();
  late = true;
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes(`"action":"${c.action}"`)), back = page.waitForResponse((q) => (q.request().postData() ?? "").includes(`"action":"${c.action}"`));
  await c.save.click(); await sent;
  await c.field.fill(c.v[2]);
  await back; late = false;
  await page.waitForTimeout(500);
  await has(c.v[2], "더 쓴 글이 남음");
  await expect(page.getByText(MORE).first(), "아직 저장 전이라고 알림").toBeVisible();
  await notSaved(page);
  expect(await c.stored(), "서버 = 누른 때의 글").toBe(c.v[1]);
  await c.pic?.(page);
  // ③ 한 번 더
  await press(); await shut();
  await expect.poll(c.stored, "더 쓴 글도 저장").toBe(c.v[2]);
  await quiet();
  await page.unrouteAll({ behavior: "ignoreErrors" });
}
