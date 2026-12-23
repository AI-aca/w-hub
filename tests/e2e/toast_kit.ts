// 알림이 본문(표·그림·창 글)을 가리는지 보는 시험 도움(fix/toast-cover). 화면이 쓰는 것과 같은 toast()(개발 서버의 같은 모듈)로
// 앞 단계에서 난 알림 둘(단추 있는 성공 · 성공)이 남은 채 다음 단계 알림을 띄우고 사진을 찍은 뒤, 접는 규칙(새 알림이 오면 1초 넘게 앞서 난 보통·성공 알림은 접음)을 확인한다.
import { expect, type Page } from "@playwright/test";

/** 실패를 알리는 자리: 창 안 오류 줄 · 오른쪽 아래 알림 · 실패 띠 가운데 보이는 것. 같은 알림은 한 화면에 하나라(화면_기준 4-6) 창이 열려 있으면 오류 줄, 저장됐는지 모르는 끊김이면 실패 띠에만 뜬다 */
export const failShown = (page: Page) => page.locator("#toasts .toast.bad:not(.out), dialog[open] > .dlg-err:visible, #net .net-band");

export const LAST = "가상 검토 대기로 보냈습니다.";
export async function burst(page: Page): Promise<void> {
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => {
    u.toast("가상 확정했습니다(문항 3개).", "ok", { act: { label: "가상 리포트 보기", run: () => {} } });
    u.toast("가상 파일을 내려받았습니다.", "ok");
  }));
  await page.waitForTimeout(1200); // 앞 단계의 알림 두 개가 남은 채 다음 단계(1초 뒤)의 알림
  await page.evaluate(() => import("/src/shared/ui/ui.ts").then((u) => u.toast("가상 검토 대기로 보냈습니다.", "ok")));
  await expect(page.locator("#toasts .toast", { hasText: LAST })).toBeVisible();
  await page.locator("#toasts").evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
}
/** 사진을 찍은 뒤에 본다: 보이는 알림은 마지막 하나, 좁은 화면에서는 낮게(두 줄까지). 누르면 바로 접힘 */
export async function folded(page: Page, w: number): Promise<void> {
  const shown = page.locator("#toasts .toast:not(.out):not(.more):visible");
  await expect(shown, "새 알림이 오면 앞의 성공 알림은 접힘").toHaveText([LAST]);
  await expect(page.locator("#toasts .toast.more")).toHaveCount(0);
  if (w < 768) expect((await shown.boundingBox())!.height, "좁은 화면: 낮은 알림").toBeLessThanOrEqual(48);
  await shown.click();
  await expect(page.locator("#toasts .toast")).toHaveCount(0);
}
