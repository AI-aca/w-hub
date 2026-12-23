// 계산 값을 바꾸는 설정의 확인 창(총괄 결정 12-23: 저장하면 이미 넣은 점수의 계산 값 · 등수 · 판정 · 추천이 바뀌는 설정은 먼저 묻는다)이
// 시험 자료에 따라 뜨기도 하고(걸리는 기록이 있음) 안 뜨기도 하는(없음) 옛 시험에서 쓴다. 뜨면 [btn]을 누르고, wait 안에 안 뜨면 그냥 지나간다.
// 창 글 · 수를 확인하는 시험은 이것을 쓰지 않고 창을 직접 본다(mock_settings_walk · class_settings_walk · recalc_confirm).
import type { Page } from "@playwright/test";

export async function okIfAsked(page: Page, title: string, btn: string, wait = 4000): Promise<boolean> {
  const d = page.getByRole("dialog", { name: title });
  const shown = await d.waitFor({ state: "visible", timeout: wait }).then(() => true, () => false);
  if (shown) await d.getByRole("button", { name: btn, exact: true }).click();
  return shown;
}
