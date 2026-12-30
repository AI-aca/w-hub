// 생기부 진단 목록 · 학생 화면의 진단 기록(두 작업공간): 점수 칸에는 점수만, 표시(주의 · 확인 필요)는 확인하는 칸에. 표가 카드 밖으로 넘치지 않는지도 본다.
import { expect, type Locator, type Page } from "@playwright/test";

export async function checkCol(page: Page, tr: Locator, score: string | RegExp, chip: string, root = page.locator(".content")): Promise<void> {
  // 화면 폭을 바꾼 바로 뒤에는 표가 앞 폭 그대로다(CI 에서 1707 - 1280 = 427px 넘친 것으로 잼) — 새 폭에 맞춘 뒤(table_fit.ts 가 남기는 폭)에 잰다
  await expect(async () => { expect(await root.locator(".tbox").first().evaluate((e) => (e as HTMLElement).dataset.fitW === String(e.clientWidth))).toBe(true); }).toPass({ timeout: 15_000 });
  const heads = (await root.locator("table.t thead th").allInnerTexts()).map((x) => x.replace(/[▲▼\s]+$/u, "").replace(/\s+/g, " ").trim());
  const p = heads.findIndex((h) => (typeof score === "string" ? h === score : score.test(h))), cs = heads.flatMap((h, i) => (["확인", "이 학생 생기부가 맞나요", "생기부 확인", "성적 주의"].includes(h) ? [i] : []));
  expect.soft(p, `점수 칸이 있음: ${heads.join(" · ")}`).toBeGreaterThanOrEqual(0);
  expect.soft(cs[0] ?? -1, "확인하는 칸이 점수 뒤에 따로 있음").toBeGreaterThan(p);
  await expect.soft(tr.locator("td").nth(p).locator(".chip"), "점수 칸에는 점수만").toHaveCount(0);
  // 확인하는 칸이 둘(작업공간 B: 생기부 확인 · 성적 주의)이면 둘을 이어 견준다
  await expect(async () => { expect((await Promise.all(cs.map((i) => tr.locator("td").nth(i).innerText()))).map((x) => x.trim()).filter(Boolean).join(" "), "확인하는 칸의 글").toBe(chip); }).toPass({ timeout: 15_000 });
  // 칸이 하나 늘어 좁아져도: 머리글은 두 줄까지, 반영 학기는 한 줄('1- / 2까지' 로 끊기지 않게)
  const lines = (sel: string) => root.locator(sel).evaluateAll((es) => es.map((e) => {
    const g = document.createRange(); g.selectNodeContents(e);
    const tops: number[] = [];
    for (const q of g.getClientRects()) if (q.width && !tops.some((t) => Math.abs(t - q.top) < 8)) tops.push(q.top);
    return `${(e.textContent ?? "").replace(/\s+/g, " ").trim()} ${tops.length}줄`;
  }));
  expect.soft((await lines("table.t thead th")).filter((x) => !/ [012]줄$/.test(x)), "세 줄이 넘는 머리글").toEqual([]);
  const t = heads.indexOf("반영 학기");
  if (t >= 0) expect.soft((await lines(`table.t tbody td:nth-child(${t + 1})`)).filter((x) => !/ [01]줄$/.test(x)), "두 줄로 꺾인 반영 학기").toEqual([]);
  expect.soft(await root.locator(".tbox").first().evaluate((e) => e.scrollWidth - e.clientWidth), "표가 넘치지 않음").toBeLessThanOrEqual(1);
}
