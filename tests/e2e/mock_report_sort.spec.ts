// 모의고사 › 성적표의 학생 목록: 칸 머리(학생 · 센터 · 학년 · 환산 총점 · 환산 백분위 · 종합 점수)를 누르면 그 칸으로 정렬(원장님 12-29). 두 작업공간 모두. 자료는 모두 가상.
//   규칙 = 순위별 정리와 같음: 점수는 큰 것부터 · 나머지는 작은 것부터, 다시 누르면 거꾸로, 빈 값은 늘 맨 아래, 다른 화면에 갔다 와도 그대로, 새로 고치면 처음(가나다순).
//   사진은 확인 앞에서 찍는다 — 같은 시험을 고치기 전 코드로 돌리면 고치기 전 모습이 남는다.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 45_000 });
const S: J = {};
// [이름, 센터 차례(0 · 1), 학년, 얻은 비율(null = 미응시)] — 이름 차례 · 학년 차례 · 점수 차례가 모두 다르게. 나 · 라는 점수가 같음
const KIDS: [string, number, string, number | null][] = [["가상정렬가", 1, "중3", 0.5], ["가상정렬나", 0, "중1", 0.8], ["가상정렬다", 1, "초6", 1], ["가상정렬라", 0, "중2", 0.8], ["가상정렬마", 0, "", null], ["가상정렬바", 1, "중1", 0.2]];

test.beforeEach(({ page }) => { test.setTimeout(300_000); page.setDefaultTimeout(45_000); });
test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  for (const ws of [S.wsA, S.wsB]) {
    const c = (action: string, body: J = {}) => call(request, owner, action, body, ws);
    const cen = me.centers.filter((x: J) => x.workspace_id === ws).sort((a: J, b: J) => (a.sort ?? 0) - (b.sort ?? 0)), ids: string[] = [];
    for (const [name, at] of KIDS) ids.push((await c("studentSave", { name, center_id: (cen[at] ?? cen[0]).id, school_name: "가상중학교", entry_year: 2025 })).id);
    const id = (await c("mockCreate", { school_year: 2026, round: 5, title: "가상 정렬 모의" })).id;
    let g = await c("mockGet", { id });
    const it = (a: [string, string][]) => a.map(([no, area]) => ({ id: null, no, area, max: 10 }));
    g = await c("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2026, round: 5, title: g.exam.title, date: "2026-11-14", conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
      items: { math: it([["1", "대수"], ["2", "기하"]]), sci: it([["1", "물리"], ["2", "화학"]]) }, cutoffs: [] });
    g = await c("mockTakerAdd", { id, student_ids: ids });
    const kid = (t: J) => KIDS.find((k) => k[0] === t.name)!;
    for (const t of g.takers) await c("mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade: kid(t)[2] });
    const cells: J[] = [];
    for (const t of g.takers) if (kid(t)[3] != null) for (const s of ["math", "sci"]) for (const x of g.items[s]) cells.push({ attempt_id: t.id, item_id: x.id, value: 10 * kid(t)[3]!, from: null });
    await c("mockPaste", { id, cells });
    S[ws] = id;
  }
});

async function open(page: Page, ws: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${ws}/mock/${S[ws]}/report`);
  await expect(rows(page)).toHaveCount(6);
}
const rows = (page: Page) => page.locator(".mk-rp-list tbody tr");
const th = (page: Page, name: string) => page.locator(".mk-rp-list thead th", { hasText: new RegExp(`^\\s*${name}\\s*[▲▼]?\\s*$`) });
/** 지금 줄 차례를 이름 끝 글자로('가나다라마바') */
const order = async (page: Page) => (await rows(page).locator("td:nth-child(2)").allInnerTexts()).map((x) => x.trim().at(-1)).join("");
const shot = async (page: Page, n: string) => { await page.mouse.move(1, 1); await page.waitForTimeout(500); await page.screenshot({ path: `test-results/shots/mock_report_sort/${n}.png` }); };

for (const w of ["wsA", "wsB"]) {
  test(`성적표 목록(${w}): 칸 머리마다 오름 · 내림 · 빈 값은 맨 아래 · 창의 앞뒤 학생 · 조건을 바꾼 뒤 · 다른 화면에 갔다 와도 · 새로 고침`, async ({ page }) => {
    await open(page, S[w]);
    await shot(page, `${w}_1_처음`);
    await expect.poll(() => order(page)).toBe("가나다라마바");
    await th(page, "환산 총점").click();
    await shot(page, `${w}_2_환산총점_누름`);
    // 점수: 큰 것부터(다 100% · 나 라 80% 같으면 가나다순 · 가 50% · 바 20%), 미응시(마)는 어느 쪽이든 맨 아래
    await expect.poll(() => order(page)).toBe("다나라가바마");
    await expect(th(page, "환산 총점")).toHaveAttribute("aria-sort", "descending");
    await expect(th(page, "환산 총점").locator(".sort-ar")).toHaveText("▼");
    // 창의 차례와 '고른 학생 인쇄'도 보이는 차례
    await rows(page).first().getByRole("button", { name: "가상정렬다 성적표 보기" }).click();
    const pv = page.locator("dialog.pv"), who = pv.locator(".mrp .who .v").first();
    await expect(who).toHaveText("가상정렬다");
    await pv.getByRole("button", { name: "다음 학생 ▶" }).click();
    await expect(who).toHaveText("가상정렬나");
    await pv.getByRole("button", { name: "다음 학생 ▶" }).click();
    await expect(who).toHaveText("가상정렬라");
    await shot(page, `${w}_3_창_다음학생`);
    await page.keyboard.press("Escape");
    await expect(pv).toHaveCount(0);
    for (const [name, first, second] of [["환산 총점", "바가나라다마", "다나라가바마"], ["종합 점수", "다나라가바마", "바가나라다마"], ["환산 백분위", "다나라가바마", "바가나라다마"], ["학년", "다나바라가마", "가라나바다마"], ["학생", "가나다라마바", "바마라다나가"]]) {
      await th(page, name).click();
      await expect.poll(() => order(page), `${name} 한 번`).toBe(first);
      await th(page, name).click();
      await expect.poll(() => order(page), `${name} 두 번`).toBe(second);
    }
    // 센터: 같은 센터끼리 모이고 그 안은 가나다순(센터 이름은 화면에서 읽음)
    await th(page, "센터").click();
    const cen = async () => rows(page).locator("td:nth-child(3)").allInnerTexts();
    await expect.poll(async () => { const c = await cen(); return c.join() === [...c].sort((a, b) => a.localeCompare(b, "ko")).join(); }, "센터 차례").toBe(true);
    // 조건을 바꿔도 고른 차례 그대로
    await th(page, "환산 총점").click();
    await page.getByLabel("학년", { exact: true }).selectOption("중1");
    await expect.poll(() => order(page), "학년 중1").toBe("나바");
    await page.getByLabel("학년", { exact: true }).selectOption("");
    const c0 = (await rows(page).first().locator("td:nth-child(3)").innerText()).trim();
    await page.getByLabel("센터", { exact: true }).selectOption(c0);
    await expect.poll(async () => (await cen()).every((x) => x.trim() === c0), "센터 하나").toBe(true);
    await page.getByLabel("센터", { exact: true }).selectOption("");
    await expect.poll(() => order(page), "조건을 푼 뒤").toBe("다나라가바마");
    // 다른 화면에 갔다 와도 그대로, 새로 고치면 처음(순위별 정리와 같은 규칙)
    await page.goto(`/#/${S[w]}/mock/${S[S[w]]}/rank`);
    await expect(page.getByRole("table", { name: "순위별 정리" })).toBeVisible();
    await page.goto(`/#/${S[w]}/mock/${S[S[w]]}/report`);
    await expect.poll(() => order(page), "다른 화면에 갔다 옴").toBe("다나라가바마");
    await page.reload();
    await expect.poll(() => order(page), "새로 고침").toBe("가나다라마바");
    // 390: 표가 상자 안에서만 밀림
    await page.setViewportSize({ width: 390, height: 844 });
    await th(page, "환산 총점").click();
    await shot(page, `${w}_4_390`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}
