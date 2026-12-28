// 일을 하는 창(뼈대 9절)의 공용 닫기·저장 확인(#200 검수 11): 안 고친 채 Esc·바깥 누름 → 닫힘 · 고친 뒤 닫기 → '닫을까요?' ·
//   [저장] 두 번 눌러도 요청 하나 · 저장 응답을 기다리는 중 닫기 → '저장하는 중입니다' 물음 · 저장 뒤 커서는 창을 연 단추로.
//   창마다 시험(class·analysis·admission_sci·admission_exemplar)이 자기 창을 여는 길만 넘긴다. 자료는 그 시험의 가상 자료.
import { expect, type Locator, type Page } from "@playwright/test";
import { API } from "./urls";

export interface DlgCase {
  /** 창 이름(aria-label 의 앞부분 — '조치 기록 — 학생'처럼 뒤가 붙어도 됨) */
  name: string;
  /** 창을 연다(연 단추를 눌러서 — 닫힌 뒤 커서가 그 단추로 돌아와야 함) */
  open: () => Promise<void>;
  /** 창을 연 단추 */
  opener: () => Locator;
  /** 칸을 고친다. 없으면(고칠 칸이 없는 창) 고친 뒤 물음을 건너뜀 */
  edit?: () => Promise<void>;
  /** 저장(적용) 단추 */
  save: () => Locator;
  /** 저장 요청 이름(api action) */
  action: string;
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const dlgOf = (page: Page, name: string): Locator => page.getByRole("dialog", { name: new RegExp(`^${esc(name)}`) });

/** 열기 → Esc 로 닫힘 · 열기 → 바깥 누름으로 닫힘(768 아래는 창이 화면 가득이라 건너뜀) · 열기 → 고침 → Esc → '닫을까요?' → [머무르기] → 창 그대로.
 *  끝나면 창이 (edit 가 있으면 고친 채) 열려 있다 */
export async function closeChecks(page: Page, c: DlgCase): Promise<void> {
  const d = dlgOf(page, c.name);
  await c.open();
  await expect(d).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(d, `${c.name}: 안 고친 채 Esc → 묻지 않고 닫힘`).toHaveCount(0);
  await c.open();
  await expect(d).toBeVisible();
  const vp = page.viewportSize()!;
  if (vp.width >= 768) {
    await page.mouse.click(8, vp.height - 8);
    await expect(d, `${c.name}: 안 고친 채 바깥 누름 → 닫힘`).toHaveCount(0);
    await c.open();
    await expect(d).toBeVisible();
  }
  if (!c.edit) return;
  await c.edit();
  await page.keyboard.press("Escape");
  const ask = page.getByRole("dialog", { name: "닫을까요?" });
  await expect(ask, `${c.name}: 고친 채 Esc → 묻기`).toContainText("고친 내용");
  await ask.getByRole("button", { name: "머무르기", exact: true }).click();
  await expect(ask).toHaveCount(0);
  await expect(d, `${c.name}: [머무르기]면 창과 고친 것 그대로`).toBeVisible();
}

/** 저장: 응답을 붙잡은 채 [저장]을 두 번 → 요청 하나 · Esc → '저장하는 중입니다. 닫아도 저장은 끝까지 됩니다.' → [기다리기] → 창 그대로 · 다른 메뉴 주소로 옮기기 → 같은 물음 → [기다리기] → 주소·창 그대로 ·
 *  응답을 놓으면 창이 닫히고 커서는 연 단추로(바쁨 표시를 끈 뒤 닫음 — 연 단추가 꺼져 있지 않음) */
export async function saveChecks(page: Page, c: DlgCase): Promise<void> {
  const d = dlgOf(page, c.name);
  let n = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  await page.route(API, async (r) => {
    let action = "";
    try { action = (r.request().postDataJSON() as { action?: string } | null)?.action ?? ""; } catch { /* 본문 없음 */ }
    if (action === c.action) { n++; await gate; }
    await r.continue().catch(() => {});
  });
  try {
    await c.save().dblclick();
    await expect.poll(() => n, `${c.name}: 저장 요청이 나감`).toBe(1);
    await page.keyboard.press("Escape");
    const ask = page.getByRole("dialog", { name: "닫을까요?" });
    await expect(ask, `${c.name}: 저장 중 닫기 → 저장은 끝까지 된다고 묻기`).toContainText("저장하는 중입니다. 닫아도 저장은 끝까지 됩니다.");
    await ask.getByRole("button", { name: "기다리기", exact: true }).click();
    await expect(ask).toHaveCount(0);
    await expect(d).toBeVisible();
    // 주소를 옮겨도(다른 메뉴) 같은 물음 — [기다리기]면 주소가 돌아오고 창 그대로(항목 117 독립 검수 6-가)
    const at = page.url();
    await page.evaluate(() => { location.hash = `${location.hash.split("/").slice(0, 2).join("/")}/home`; });
    const mv = page.getByRole("dialog", { name: "화면을 옮길까요?" });
    await expect(mv, `${c.name}: 저장 중 주소 옮기기 → 저장은 끝까지 된다고 묻기`).toContainText("저장하는 중입니다. 옮겨도 저장은 끝까지 됩니다.");
    await mv.getByRole("button", { name: "기다리기", exact: true }).click();
    await expect(mv).toHaveCount(0);
    await expect(page).toHaveURL(at);
    await expect(d).toBeVisible();
  } finally { release(); }
  await expect(d, `${c.name}: 저장 응답이 오면 닫힘`).toHaveCount(0, { timeout: 15_000 });
  await page.unroute(API);
  expect(n, `${c.name}: [저장] 두 번 눌러도 요청 하나`).toBe(1);
  await expect(c.opener(), `${c.name}: 저장 뒤 커서는 창을 연 단추로`).toBeFocused();
}

/** 창이 옆으로 넘치지 않음(창·본문 모두) */
export async function noOverflow(d: Locator, where: string): Promise<void> {
  expect(await d.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${where}: 창이 옆으로 넘치지 않음`).toBe(true);
  expect(await d.locator(".db").evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${where}: 창 본문이 옆으로 넘치지 않음`).toBe(true);
}
