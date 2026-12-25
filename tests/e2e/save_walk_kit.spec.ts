// 저장 걷기 도구(save_walk_kit.ts) 자체 시험: noFalseSaved 가 표시가 사라지는 것은 통과시키고, 거짓 '저장됨'은 잠깐 뜬 것도 잡는지. 서버·자료를 쓰지 않는 빈 화면.
import { expect, test, type Page } from "@playwright/test";
import { noFalseSaved, watchSaved } from "./save_walk_kit";

/** 머리 저장 표시를 [ms, 글] 차례로 바꾼다(글이 빈 값이면 표시를 없앰) */
const play = (page: Page, steps: [number, string][]) => page.evaluate((xs) => {
  for (const [ms, t] of xs) setTimeout(() => { document.querySelector(".hsave")!.innerHTML = t ? `<span class="savest">${t}</span>` : ""; }, ms);
}, steps);
const start = (page: Page, t: string) => page.setContent(`<div class="hsave">${t ? `<span class="savest">${t}</span>` : ""}</div><div id="toasts"></div>`);
const run = (page: Page) => noFalseSaved(page, /^삭제했습니다/).then(() => "통과", (e: Error) => (e.message.includes("저장됨") ? "거짓 저장됨" : e.message));

test("표시가 없거나 사라지면 통과 · 저장 안 됨이면 통과", async ({ page }) => {
  await start(page, "");
  expect(await run(page), "처음부터 없음").toBe("통과");
  for (const ms of [0, 30, 100, 300]) { // 568 CI 의 흔들림: '저장 중…'이 있는 것을 센 바로 뒤 사라짐
    await start(page, "저장 중…");
    await play(page, [[ms, ""]]);
    expect(await run(page), `${ms}ms 뒤 사라짐`).toBe("통과");
  }
  await start(page, "저장 중…");
  await play(page, [[200, "저장 안 됨"]]);
  expect(await run(page)).toBe("통과");
});

test("거짓 '저장됨'은 잡음: 남아 있음 · 늦게 뜸 · 잠깐 떴다 사라짐 · 보기 전에 떴다 사라짐", async ({ page }) => {
  await start(page, "저장 중…");
  await play(page, [[900, "저장됨"]]);
  expect(await run(page), "'저장 중…'이 길다가 저장됨").toBe("거짓 저장됨");
  await start(page, "");
  await play(page, [[200, "저장됨"]]);
  expect(await run(page), "없다가 저장됨").toBe("거짓 저장됨");
  await start(page, "저장 중…");
  await play(page, [[100, "저장됨"], [120, "저장 안 됨"]]);
  expect(await run(page), "20ms 만 떴다 바뀜").toBe("거짓 저장됨");
  await start(page, "저장 중…");
  await watchSaved(page);
  await play(page, [[0, "저장됨"], [20, ""]]);
  await page.waitForTimeout(200);
  expect(await run(page), "부르기 전에 떴다 사라짐").toBe("거짓 저장됨");
  await start(page, "저장됨");
  expect(await run(page), "5초 넘게 그대로 저장됨").toBe("거짓 저장됨");
});

test("앞의 진짜 저장이 남긴 '저장됨'은 세지 않음", async ({ page }) => {
  await start(page, "저장됨");
  await watchSaved(page);
  await play(page, [[50, "저장 중…"], [150, "저장 안 됨"]]);
  expect(await run(page)).toBe("통과");
});
