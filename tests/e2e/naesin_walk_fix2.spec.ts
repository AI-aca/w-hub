// 내신 걷기(12-25) 뒤 총괄이 정한 고침을 화면으로 본다(틀린 점수가 칸에 남는 것은 naesin_input.spec.ts).
//   ① 문항 입력, 폭 1280: 올리기 · 내리기 · 삭제가 오른쪽에 붙어 늘 보이고 눌림(전에는 상자 밖 199px 에 숨음) — 폭 1707 은 넘치지 않음
//   ② 출제 통계 종이: 난이도(영어 고등은 변형 유무)를 적지 않은 문항이 있으면 그 분포 아래 '… 적은 n문항 기준' 한 줄, 모두 적었으면 없음
// 자료는 모두 가상. 사진은 SHOTS_DIR 아래 naesin_walk_fix2/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial", timeout: 90_000 });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/naesin_walk_fix2`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const S: J = {};
const call = (rq: APIRequestContext, ws: string, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, ws);
const MID = "가상붙임중", HIGH = "가상붙임고";
const url = (ws: string, view: string, c: number, s: string, l: string, sc: number, g: number, e: string) =>
  `/#/${ws}/naesin/${view}?c=${c}&y=${year}&s=${encodeURIComponent(s)}&l=${encodeURIComponent(l)}&sc=${sc}&g=${g}&e=${encodeURIComponent(e)}`;

test("준비: 수학 문항 여섯(하나는 난이도 없음) · 모두 적은 시험 · 영어 고등(하나는 변형 유무 없음)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis');
       update core.workspaces set name = case when id = 'weiz' then '작업공간 A' else '작업공간 B' end;
       update org.centers set aliases = '{}';
       with o as (select id, row_number() over (partition by workspace_id order by sort, id) as r from org.centers) update org.centers c set name = '센터 ' || o.r from o where o.id = c.id`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "weiz", "me")).centers as J[];
  S.a = centers.find((c) => c.workspace_id === "weiz" && c.name === "센터 1")!.id;
  S.b = centers.find((c) => c.workspace_id === "yonsei")!.id;
  await call(request, "weiz", "naesinSubjectSave", { center_id: S.a, name: "수학", layout: "basic", sort: 10 });
  await call(request, "yonsei", "naesinSubjectSave", { center_id: S.b, name: "영어", layout: "english", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.a}, '${MID}', '중'), ('yonsei', ${S.b}, '${HIGH}', '고')`);
  const idOf = async (ws: string, name: string) => ((await call(request, ws, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === name)!.id;
  S.sm = await idOf("weiz", MID); S.sh = await idOf("yonsei", HIGH);
  const unit = `[중3] 다항식의 곱셈과 인수분해 (${year - 3 >= 2024 ? "22" : "15"}개정)`;
  const math = (d: string[]) => d.map((difficulty, i) => ({ no: i === 5 ? "서답형 1" : String(i + 1), form: "객관식", qtype: "계산", unit, difficulty, content: `가상 문항 ${i + 1}` }));
  const base = { school_year: year, semester: 1, base: 0, comment: "" };
  await call(request, "weiz", "anaSave", { ...base, school_id: S.sm, subject: "수학", grade: 3, period: "중간", questions: math(["상", "중", "중", "하", "", "상"]) });
  await call(request, "weiz", "anaSave", { ...base, school_id: S.sm, subject: "수학", grade: 3, period: "기말", questions: math(["상", "중"]) });
  await call(request, "yonsei", "anaSave", { ...base, school_id: S.sh, subject: "영어", grade: 2, period: "중간", questions: ["유(변형)", "무", ""].map((variant, i) => ({ no: String(i + 1), form: "객관식", source: "교과서", qtype: "어법", variant, content: "가상" })) });
});

for (const [w, h] of [[1280, 720], [1707, 897]]) {
  test(`① 문항 입력 폭 ${w}: 줄마다 위로 · 아래로 · 삭제가 상자 안에 보이고 서로 겹치지 않음`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await openAs(page, "owner@test.kr", url("weiz", "qinput", S.a, "수학", "중", S.sm, 3, "1-중간"));
    const box = page.locator(".gridwrap", { has: page.getByRole("table", { name: "문항 입력 표" }) });
    await expect(page.getByLabel("6번째 줄 세부 내용", { exact: true })).toHaveValue("가상 문항 6");
    await page.evaluate(() => document.fonts.ready);
    await shot(page, `1_문항입력_${w}`);
    const look = async () => await box.evaluate((b) => {
      const B = b.getBoundingClientRect(), r = (e: Element) => e.getBoundingClientRect();
      const cells = [...b.querySelectorAll("tbody tr:nth-child(2) td.act")].map(r), heads = [...b.querySelectorAll("th.acth")].map(r);
      const top = [...b.querySelectorAll<HTMLElement>("tbody tr:nth-child(2) td.act button")].map((x) => { const q = r(x); return x.contains(document.elementFromPoint((q.left + q.right) / 2, (q.top + q.bottom) / 2)); });
      return { n: cells.length, inside: cells.every((c) => c.left >= B.left && c.right <= B.right + 1), order: cells.every((c, i) => !i || c.left >= cells[i - 1].right - 1),
        line: heads.every((x, i) => Math.abs(x.left - cells[i].left) <= 1), top, over: b.scrollWidth - b.clientWidth,
        // 단추가 제 칸을 넘지 않음: 글꼴이 넓은 컴퓨터에서 [삭제]가 칸보다 넓어 표가 4px 넘쳤다(PR 555 CI)
        fit: [...b.querySelectorAll<HTMLElement>("tbody tr:nth-child(2) td.act")].every((c) => r(c.querySelector("button")!).right <= r(c).right + 0.5) };
    });
    const a = await look();
    expect(a, JSON.stringify(a)).toMatchObject({ n: 3, inside: true, order: true, line: true, fit: true, top: [true, true, true] });
    // 머리 글: 붙은 세 칸의 올리기 · 내리기 · 삭제가 맨 위에 보이고, 세부 내용 머리는 붙은 칸에 가리지 않음
    const heads = await box.evaluate((b) => {
      const word = (e: Element) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); };
      const acts = [...b.querySelectorAll("th.acth")], seen = (e: Element) => { const q = word(e); return e.contains(document.elementFromPoint((q.left + q.right) / 2, (q.top + q.bottom) / 2)); };
      const text = [...b.querySelectorAll("thead th.l")].find((e) => e.textContent === "세부 내용")!;
      return { acts: acts.map((e) => e.textContent), seen: acts.map(seen), text: seen(text) && word(text).right <= acts[0].getBoundingClientRect().left };
    });
    expect(heads).toEqual({ acts: ["올리기", "내리기", "삭제"], seen: [true, true, true], text: true });
    await page.addStyleTag({ content: "table.qin td.act .btn.sm{letter-spacing:2px}" }); // CI 처럼 글이 넓을 때
    expect((await look()).fit, "글꼴이 넓어도 단추가 칸 안").toBe(true);
    if (w === 1280) {
      await box.evaluate((b) => { b.scrollLeft = 9999; }); // 끝까지 밀어도 세부 내용 칸을 덮지 않음
      expect(await look()).toMatchObject({ inside: true, order: true });
      const gap = await box.evaluate((b) => { const q = (s: string) => b.querySelector(`tbody tr:nth-child(2) ${s}`)!.getBoundingClientRect(); return q("td.act").left - q("td.t-content").right; });
      expect(gap).toBeGreaterThanOrEqual(-1);
      await box.evaluate((b) => { b.scrollLeft = 0; });
      await page.getByRole("button", { name: "2번째 줄 위로", exact: true }).click();
      await expect(page.getByLabel("1번째 줄 세부 내용", { exact: true })).toHaveValue("가상 문항 2");
      await page.getByRole("button", { name: "1번째 줄 아래로", exact: true }).click();
      await expect(page.getByLabel("1번째 줄 세부 내용", { exact: true })).toHaveValue("가상 문항 1");
    } else expect(a.over).toBeLessThanOrEqual(1);
  });
}

test("② 출제 통계 종이: 난이도를 적은 5문항 기준 · 모두 적은 시험은 줄 없음 · 영어 고등은 변형 유무", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  const see = async (u: string) => {
    await page.goto(u);
    await page.getByRole("button", { name: "보기·인쇄" }).click();
    await expect(page.locator("dialog .rp-panels")).toBeVisible();
  };
  await openAs(page, "owner@test.kr", url("weiz", "qstats", S.a, "수학", "중", S.sm, 3, "1-중간"));
  await see(url("weiz", "qstats", S.a, "수학", "중", S.sm, 3, "1-중간"));
  await expect(page.locator("dialog .rp-base")).toHaveText("난이도를 적은 5문항 기준(전체 6문항)");
  await expect(page.locator("dialog .rp-panel", { has: page.locator(".rp-base") })).toContainText("난이도 분포");
  await page.waitForTimeout(400);
  await shot(page, "2_출제통계_종이");
  await page.keyboard.press("Escape");
  await see(url("weiz", "qstats", S.a, "수학", "중", S.sm, 3, "1-기말"));
  await expect(page.locator("dialog .rp-base")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await see(url("yonsei", "qstats", S.b, "영어", "고", S.sh, 2, "1-중간"));
  await expect(page.locator("dialog .rp-base")).toHaveText("변형 유무를 적은 2문항 기준(전체 3문항)");
});
