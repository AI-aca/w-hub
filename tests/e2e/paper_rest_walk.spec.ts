// 기출의 나머지 늦은 답 걸음: 확정 저장 · 홈페이지로 보내기 · 출제 통계 · 과목 차례 · 리포트 저장을 누르고 답이 오기 전에 시험 · 조건 · 센터를 옮긴다.
//   옮긴 곳은 그대로이고 누른 곳의 것만 저장 · 보내기 · 내려받기가 되는지 서버 값과 파일 이름으로 본다. 자료는 모두 지어낸 것.
import { test, type Page } from "@playwright/test";
import { type J, openAs } from "./daily_kit";
import { homepageOn } from "./homepage_on";
import { naesinYear as year } from "./naesin_year";
import { call, expect, goExam, held, hold, OWNER, S, setup, sql } from "./naesin_ways_kit";
import { API } from "./urls";

test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const A = "1-중간", B = "1-기말", SCH = "가상길중";
const key = (g: number, e: string, y = year) => ({ school_id: S.sch[SCH], school_year: y, subject: "수학", grade: g, semester: Number(e[0]), period: e.slice(2) });
const open = (page: Page, tab: string, g: number, e: string) => openAs(page, OWNER, `/#/weiz/naesin/${tab}?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch[SCH]), g: String(g), e })}`, 30_000);
const put = (g: number, e: string, n: number, y = year) => call("anaSave", { ...key(g, e, y), base: 0, comment: `${e} 총평입니다.`, questions: Array.from({ length: n }, (_, i) => ({ no: String(i + 1), form: "객관식", difficulty: "중", content: `${e} 문항 ${i + 1}` })) });
const qs = async (g: number, e: string): Promise<string[]> => ((await call("anaSheet", key(g, e))).questions as J[]).map((x) => x.content);
const cell = (page: Page, n: number) => page.getByRole("table", { name: "문항 입력 표" }).getByLabel(`${n}번째 줄 세부 내용`);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  await setup();
  for (const [n, sort] of [["수학", 10], ["과학", 20]] as const) await call("naesinSubjectSave", { center_id: S.cid, name: n, layout: "basic", sort });
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
});
test.afterAll(() => S.rq?.dispose());

test("AI 분석 [확정 저장]: 답이 늦은 사이 옮겨 글을 쳐도 그 글이 남고, 확정은 누른 시험에만 된다", async ({ page }) => {
  await put(1, B, 2); for (const [kind, name] of [["form", "객관식"], ["difficulty", "중"]]) await call("anaCodesSave", { kind, subject: "수학", level: "중", names: [name] }); // 목록에 없는 값이면 확정할 수 없다
  sql(`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, draft, draft_ver) values ('weiz', ${S.sch[SCH]}, ${year}, '수학', 1, 1, '중간', '{}'::jsonb, 'review', '${JSON.stringify({ questions: [{ no: "1", form: "객관식", source: "", qtype: "", unit: "", difficulty: "중", variant: "", content: "확정할 초안", note: "" }], comment: "", author: "" })}'::jsonb, 1)`);
  await open(page, "qinput", 1, A);
  const card = page.locator(".ai-card"), ok = card.getByRole("button", { name: "확정 저장" }), todo = card.getByRole("checkbox", { name: /^확인함/ });
  await expect(async () => { for (const c of await todo.all()) if (!(await c.isChecked())) await c.check(); await expect(ok).toBeEnabled({ timeout: 1000 }); }).toPass({ timeout: 15_000 }); // 확인할 것은 늦게 온다
  const h = await hold(page, "anaAiConfirm"); await ok.click(); await held(h);
  await goExam(page, B); await expect(cell(page, 2)).toHaveValue(`${B} 문항 2`); await cell(page, 2).click(); await page.keyboard.press("End"); await page.keyboard.type(" 이어 씀");
  h.go(); await expect(page.getByText(/중간.*확정했습니다/)).toBeVisible(); await page.waitForTimeout(800);
  await expect(cell(page, 2)).toHaveValue(`${B} 문항 2 이어 씀`); await cell(page, 2).blur();
  await expect.poll(() => qs(1, B)).toEqual([`${B} 문항 1`, `${B} 문항 2 이어 씀`]); expect(await qs(1, A)).toEqual(["확정할 초안"]);
});

test("문항 리포트 [홈페이지로 보내기]: 보내는 사이 창을 닫고 다른 시험으로 옮겨도 누른 시험이 한 번만 간다", async ({ page }) => {
  await put(2, A, 2); await put(2, B, 3); await homepageOn(page);
  const sent: J[] = []; let free = () => {}; const gate = new Promise<void>((done) => { free = done; });
  await page.route(API, async (r) => { const b = r.request().postDataJSON() as J; if (b?.action !== "anaPushHomepage") return r.fallback(); sent.push(b); await gate; return r.fulfill({ json: { ok: true, deduplicated: false, post_id: "p", review_url: null } }); });
  await open(page, "qreport", 2, A); await page.getByRole("button", { name: "홈페이지로 보내기" }).click();
  const d = page.getByRole("dialog", { name: "홈페이지로 보내기" }); await expect(d).toContainText("2문항"); await d.getByRole("button", { name: "보내기", exact: true }).click(); await expect.poll(() => sent.length).toBe(1);
  await page.keyboard.press("Escape"); await expect(page.getByText("닫아도 보내기는 끝까지 됩니다.")).toBeVisible(); await page.getByRole("dialog", { name: "닫을까요?" }).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(d).toHaveCount(0);
  await goExam(page, B); await expect(page.locator("main")).toContainText(`${B} 문항 3`); free(); await expect(page.getByText("홈페이지로 보냈습니다.")).toBeVisible();
  await expect(page.locator("main")).toContainText(`${B} 문항 3`); await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent.map((b) => [b.school_id, b.grade, b.semester, b.period])).toEqual([[S.sch[SCH], 2, 1, "중간"]]);
});

test("출제 통계: 학년도를 잇달아 바꾸고 첫 답이 나중에 와도 마지막 학년도의 수와 파일 이름", async ({ page }) => {
  await put(3, A, 2); await put(3, A, 5, year - 1); await open(page, "qstats", 3, A);
  const main = page.locator("main"), y = page.getByLabel("학년도", { exact: true }); await expect(page.getByTestId("stats-charts")).toBeVisible(); const want = await main.innerText();
  const h = await hold(page, "anaStats", (b) => b.school_year === year - 1); await y.selectOption(String(year - 1)); await held(h);
  await y.selectOption(String(year)); await expect(page.getByTestId("stats-charts")).toBeVisible(); h.go(); await page.waitForTimeout(800); expect(await main.innerText()).toBe(want);
  const [f] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "이미지로 저장" }).click()]);
  expect(f.suggestedFilename()).toContain(String(year)); expect(f.suggestedFilename()).not.toContain(String(year - 1));
});

test("내신 설정 과목 [위로]: 답이 늦은 사이 센터를 바꿔도 바꾼 센터의 과목 차례는 그대로", async ({ page }) => {
  const two = ((await call("naesinPick", { area: "analysis" })).centers as J[]).find((c) => c.id !== S.cid)!;
  const names = async (c: number) => ((await call("naesinPick", { area: "analysis" })).subjects as J[]).filter((s) => s.center_id === c).sort((a, b) => a.sort - b.sort).map((s) => s.name);
  for (const [n, sort] of [["둘국어", 910], ["둘영어", 920]] as const) await call("naesinSubjectSave", { center_id: two.id, name: n, layout: "basic", sort });
  const [one0, two0] = [await names(S.cid), await names(two.id)], shown = async () => (await page.getByRole("table", { name: "과목 목록" }).locator("tbody tr td:first-child").allInnerTexts()).map((t) => t.trim());
  await open(page, "qsettings", 1, A); await expect.poll(shown).toEqual(one0);
  const h = await hold(page, "naesinSubjectMove"); await page.getByRole("button", { name: "과학 위로" }).click(); await held(h);
  await page.locator(".head select").first().selectOption(String(two.id)); await expect.poll(shown).toEqual(two0);
  h.go(); await page.waitForTimeout(800); expect(await shown()).toEqual(two0); expect(await names(two.id)).toEqual(two0);
  const i = one0.indexOf("과학"), moved = [...one0]; [moved[i - 1], moved[i]] = [moved[i], moved[i - 1]]; expect(await names(S.cid)).toEqual(moved);
});

for (const what of ["이미지로 저장", "PDF로 저장"]) test(`문항 리포트 [${what}]: 만드는 사이 다른 시험으로 옮겨도 파일 이름은 누른 시험의 것`, async ({ page }) => {
  await put(2, A, 2); await put(2, B, 3); await open(page, "qreport", 2, A); await expect(page.locator("main")).toContainText(`${A} 문항 2`);
  let n = 0, free = () => {}; const gate = new Promise<void>((done) => { free = done; });
  await page.route(/NotoSansKR/, async (r) => { n++; await gate; return r.fallback(); });
  const file = page.waitForEvent("download"); await page.getByRole("button", { name: what }).click(); await expect.poll(() => n, "글꼴을 붙잡음").toBeGreaterThan(0);
  await goExam(page, B); await expect(page.locator("main")).toContainText(`${B} 문항 3`); free();
  const name = (await file).suggestedFilename(); expect(name).toContain("중간"); expect(name).not.toContain("기말"); await expect(page.locator("main")).toContainText(`${B} 문항 3`);
});
