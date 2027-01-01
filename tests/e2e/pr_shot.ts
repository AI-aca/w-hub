// PR 사진(docs/화면_기준.md 'PR 사진'): 있는 시험의 그 자리에서 한 장. 1707x897(넘칠 수 있는 화면만 width 1280 을 한 장 더) → <사진 폴더>/pr/<PR 번호>/<영문 이름>.png
//   사진 폴더(SHOTS_DIR — GitHub 검사)가 없으면 찍지 않는다. 찍는 동안만 창 크기를 바꾸고 되돌린다. 위 띠의 작업공간 이름은 'A' · 'B' 로 가린다.
import type { Page } from "@playwright/test";

export async function prShot(page: Page, pr: number, name: string, width: 1707 | 1280 = 1707): Promise<void> {
  const dir = process.env.SHOTS_DIR, old = page.viewportSize();
  if (!dir) return;
  await page.addStyleTag({ content: ".top .wsname{font-size:0}.top .wsname::after{content:'작업공간';font-size:13px}.top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
  await page.setViewportSize(width === 1707 ? { width, height: 897 } : { width, height: 800 });
  await page.waitForTimeout(400);
  await page.screenshot({ scale: "css", path: `${dir}/pr/${pr}/${name}.png` });
  if (old) await page.setViewportSize(old);
}
