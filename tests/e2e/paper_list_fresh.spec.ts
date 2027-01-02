// 기출 분석: 보는 사이 다른 분이 시험지 · 선택 목록 · 단원 설명 · AI 지시문을 고치거나 AI 분석을 시작한 뒤, 다른 메뉴에 다녀오면 새것으로 보이는지(할 일 126번).
//   전에는 새로 고칠 때까지 옛것이 남았다. 고른 시험 · 과목과 저장되지 않은 글은 그대로 남는다. 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import { type J, openAs } from "./daily_kit";
import { naesinYear as year } from "./naesin_year";
import { call, expect, hash, held, hold, idle, OWNER, S, setup, sql } from "./naesin_ways_kit";
import { API } from "./urls";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const SCH = "가상길중", U = ["[중1] 가상단원 (22개정)", "[중1] 나상단원 (22개정)"], nav = (page: Page) => page.getByRole("navigation", { name: "내신 화면" });
const key = (g: number, period = "중간") => ({ school_id: S.sch[SCH], school_year: year, subject: "수학", grade: g, semester: 1, period });
const open = (page: Page, tab: string, g = 1) => openAs(page, OWNER, `/#/weiz/naesin/${tab}?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch[SCH]), g: String(g), e: "1-중간" })}`, 30_000);
const put = (g: number, n: number, period = "중간") => call("anaSave", { ...key(g, period), base: 0, comment: "", questions: Array.from({ length: n }, (_, i) => ({ no: String(i + 1), form: "객관식", difficulty: "중", content: `가상 문항 ${i + 1}` })) });
const codes = (kind: string, names: string[]) => call("anaCodesSave", { kind, subject: "수학", level: "중", names });
const note = (name: string, t: string) => call("anaUnitNoteSave", { subject: "수학", level: "중", name, note: t });
const draft = (t: string) => `'${JSON.stringify({ questions: [{ no: "1", form: "객관식", source: "", qtype: "", unit: "", difficulty: "중", variant: "", content: t, note: "" }], comment: "", author: "" })}'::jsonb`;
/** 다른 분이 시작한 AI 분석(검수 차례) */
const run = (g: number, t: string) => sql(`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, draft, draft_ver) values ('weiz', ${S.sch[SCH]}, ${year}, '수학', ${g}, 1, '중간', '{}'::jsonb, 'review', ${draft(t)}, 1)`);
/** 학생 메뉴에 갔다가 뒤로 가기로 돌아온다 */
async function away(page: Page): Promise<void> {
  await hash(page, "#/weiz/students"); await expect(nav(page)).toHaveCount(0); await idle(page); await page.goBack(); await expect(nav(page)).toBeVisible();
}
/** 이 동작의 저장은 늘 실패한다 */
const fails = (page: Page, action: string) => page.route(API, (r) => ((r.request().postDataJSON() as J | null)?.action === action ? r.fulfill({ status: 500, json: { ok: false, error: "가상 실패" } }) : r.fallback()));

test.beforeAll(async () => {
  test.setTimeout(180_000); await setup();
  for (const [n, sort] of [["수학", 10], ["과학", 20]] as const) await call("naesinSubjectSave", { center_id: S.cid, name: n, layout: "basic", sort });
  await codes("unit", U); await codes("form", ["객관식"]); await codes("difficulty", ["중"]);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('weiz', 'exam_analysis', 'summary', 1, '가상 총평 1판', 'owner@test.kr')`);
});
test.afterAll(() => S.rq?.dispose());

test("기출 시험 목록: 다른 분이 넣은 시험이 다른 메뉴에 다녀오면 보이고, 받는 동안에도 보던 줄이 남는다", async ({ page }) => {
  await put(1, 2); await open(page, "qlist"); const main = page.locator("main.main .content"); await expect(main).toContainText("2"); await idle(page);
  const rows = main.locator("table.t tbody tr"); await expect(rows).toHaveCount(1); await put(1, 3, "기말");
  const h = await hold(page, "anaList"); await away(page); await held(h); await expect(rows, "받는 동안").toHaveCount(1); h.go(); await expect(rows).toHaveCount(2); await expect(main).toContainText("기말");
});

test("문항 입력의 고르기 칸: 다른 분이 선택 목록에 더한 값이 다른 메뉴에 다녀오면 있고, 넣어 둔 문항은 그대로다", async ({ page }) => {
  await put(2, 2); await codes("form", ["객관식"]); await open(page, "qinput", 2); const c = page.getByRole("table", { name: "문항 입력 표" }).getByLabel("1번째 줄 형태"); await expect(c).toHaveValue("객관식");
  await codes("form", ["객관식", "가상서술형"]); await away(page); await idle(page);
  await expect.poll(async () => { await c.focus(); return (await c.locator("option").allInnerTexts()).map((t) => t.trim()); }).toContain("가상서술형"); await expect(c).toHaveValue("객관식");
  await codes("form", ["객관식"]);
});

test("내신 설정: 다른 분이 고친 선택 목록 · 단원 설명 · 지시문 판 · AI 대상 과목이 다른 메뉴에 다녀오면 새것이다", async ({ page }) => {
  await note(U[0], "가상 첫 설명"); await open(page, "qsettings"); const n = page.getByLabel(`${U[0]} 설명`, { exact: true }), sci = page.getByLabel("과학 AI 분석 대상", { exact: true });
  const aim = async (on: boolean) => call("anaAiSubjectsSave", { subject: "과학", on, all: ["수학", "과학"] }); await aim(true); await page.reload();
  const row = page.getByRole("table", { name: "AI 지시문 목록" }).getByRole("row", { name: /총평/ }), list = page.getByRole("textbox", { name: "선택 목록", exact: true });
  await expect(n).toHaveValue("가상 첫 설명"); await expect(row).toContainText("1판"); await expect(sci).toBeChecked();
  await page.locator(".card").filter({ has: page.getByRole("heading", { name: /^선택 목록/ }) }).getByRole("combobox", { name: "종류", exact: true }).selectOption("unit"); await expect(list).toHaveValue(U.join("\n"));
  await note(U[0], "다른 분 설명"); await call("anaAiPromptSave", { key: "summary", content: "가상 총평 2판", base: 1 }); await codes("unit", [...U, "[중1] 다상단원 (22개정)"]); await aim(false);
  await away(page); await expect.soft(n).toHaveValue("다른 분 설명"); await expect.soft(row).toContainText("2판"); await expect.soft(list).toHaveValue([...U, "[중1] 다상단원 (22개정)"].join("\n")); await expect.soft(sci).not.toBeChecked();
  await expect.soft(page.getByLabel("[중1] 다상단원 (22개정) 설명", { exact: true })).toBeVisible(); await codes("unit", U); await aim(true);
});

test("단원 설명: 저장하지 못한 글은 다른 메뉴에 다녀와도 남고, 그 옆 단원은 다른 분이 고친 글로 바뀐다", async ({ page }) => {
  await note(U[0], "가상 첫 설명"); await note(U[1], ""); await open(page, "qsettings"); const c = (u: string) => page.getByLabel(`${u} 설명`, { exact: true });
  await expect(c(U[0])).toHaveValue("가상 첫 설명"); await fails(page, "anaUnitNoteSave"); await c(U[1]).fill("쓰던 설명"); await c(U[1]).blur(); await expect(page.getByRole("button", { name: "다시 저장" }).first()).toBeVisible();
  await note(U[0], "다른 분 설명"); await away(page); await expect(c(U[1])).toHaveValue("쓰던 설명"); await expect(c(U[0])).toHaveValue("다른 분 설명"); await expect(c(U[1]), "새로 받은 뒤에도").toHaveValue("쓰던 설명");
});

test("AI 분석: 다른 분이 시작한 분석이 다른 메뉴에 다녀오면 카드로 보인다", async ({ page }) => {
  sql("delete from exam_analysis.ai_runs"); await put(3, 1); await open(page, "qinput", 3); await expect(page.getByRole("table", { name: "문항 입력 표" })).toBeVisible(); await idle(page);
  await expect(page.locator(".ai-card")).toHaveCount(0); run(3, "가상 초안"); await away(page); await expect(page.locator(".ai-card")).toContainText("AI 분석 검수");
});

test("AI 검수: 다른 분이 고친 초안은 다녀오면 보이고, 내가 저장하지 못한 글이 있으면 그 글이 남는다", async ({ page }) => {
  sql("delete from exam_analysis.ai_runs"); run(1, "가상 초안"); await open(page, "qinput"); const c = page.locator(".ai-card").getByLabel("1번째 줄 세부 내용"); await expect(c).toHaveValue("가상 초안"); await idle(page);
  sql(`update exam_analysis.ai_runs set draft = ${draft("다른 분이 고친 초안")}, draft_ver = 2`); await away(page); await expect(c).toHaveValue("다른 분이 고친 초안");
  await fails(page, "anaAiDraft"); await c.fill("내가 쓰던 초안"); await c.blur(); await expect(page.locator(".ai-card").getByRole("button", { name: "다시 저장" })).toBeVisible();
  sql(`update exam_analysis.ai_runs set draft = ${draft("또 고친 초안")}, draft_ver = 3`); await away(page); await expect(page.locator(".ai-card")).toBeVisible(); await page.waitForTimeout(1200); await expect(c, "저장하지 못한 내 글").toHaveValue("내가 쓰던 초안");
});

test("AI 검수: 다른 분이 취소한 분석은 다녀오면 카드가 없다", async ({ page }) => {
  sql("delete from exam_analysis.ai_runs"); run(1, "가상 초안"); await open(page, "qinput"); await expect(page.locator(".ai-card")).toContainText("AI 분석 검수"); await idle(page);
  sql("update exam_analysis.ai_runs set status = 'cancelled'"); await away(page); await expect(page.locator(".ai-card")).toHaveCount(0);
});
