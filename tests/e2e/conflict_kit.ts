// 충돌 창은 한 가지(web/src/shared/ui/conflict.ts): 맨 오른쪽 주된 단추 = 다른 분 값을 덮지 않는 쪽 · 같은 내용의 빨간 알림을 겹쳐 띄우지 않음
import { expect, type Locator, type Page } from "@playwright/test";

export async function conflictLook(page: Page, dlg: Locator, keep: string | RegExp = /그대로 두기$/): Promise<void> {
  const btns = dlg.locator(".df button");
  await expect(btns).toHaveCount(2);
  await expect(btns.last()).toHaveText(keep);
  await expect(btns.last()).toHaveClass(/\bpri\b/);
  await expect(btns.first()).not.toHaveClass(/\bpri\b/);
  await expect(page.locator("#toasts .toast.bad:not(.out)"), "창과 같은 내용의 알림 없음").toHaveCount(0);
}
