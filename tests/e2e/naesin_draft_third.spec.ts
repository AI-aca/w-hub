// 시험지로 AI 분석: 검수 초안과 원문을 열어 두거나 쓰는 사이 다른 창이 같은 초안 · 원문을 고친다.
//   다른 분의 고침을 묻지 않고 덮거나 빠뜨린 채 확정하지 않는지를 서버 값으로 본다. 멈춘 분석은 DB 에 바로 넣는다. 자료는 모두 지어낸 것.
import { type Page, test } from "@playwright/test";
import { type J, openAs } from "./daily_kit";
import { naesinYear as year } from "./naesin_year";
import { call, expect, OWNER, S, setup, sql } from "./naesin_ways_kit";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const SCH = "가상길중", key = () => ({ school_id: S.sch[SCH], school_year: year, subject: "수학", grade: 1, semester: 1, period: "중간" });
const open = (page: Page) => openAs(page, OWNER, `/#/weiz/naesin/qinput?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch[SCH]), g: "1", e: "1-중간" })}`, 30_000);
const text = (t: string): J => ({ questions: [{ number: "1", points: "4", blocks: [{ type: "text", text: t }] }] });
const qs = (...c: string[]): J[] => c.map((content, i) => ({ no: String(i + 1), form: "객관식", difficulty: "중", content }));
/** 검수에서 멈춘 분석 하나(초안 문항 둘 · 읽은 쪽 하나) */
const put = () => sql(`with r as (insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, draft, draft_ver)
    values ('weiz', ${S.sch[SCH]}, ${year}, '수학', 1, 1, '중간', '{}'::jsonb, 'review', '${JSON.stringify({ questions: qs("처음 하나", "처음 둘"), comment: "", author: "" })}'::jsonb, 1) returning id),
  f as (insert into exam_analysis.ai_files (run_id, seq, kind, storage_bucket, storage_path) select id, 1, 'png', 'ana', '가상/1.png' from r returning id, run_id)
  insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, status, transcript) select f.run_id, f.id, 1, 'f1p1', '가상/t.jpg', '가상/i.jpg', 'read', '${JSON.stringify(text("처음 원문"))}'::jsonb from f`);
const run = async (): Promise<J> => { const id = (await call("anaAiCheck", key())).open_run.id as number; return { id, ...(await call("anaAiGet", { run_id: id, with_text: true })) }; };
const draft = async (): Promise<string[]> => ((await run()).run.draft.questions as J[]).map((q) => q.content);
/** 다른 분이 초안을 고침 */
const theirs = async (...c: string[]) => { const r = await run(); await call("anaAiDraft", { run_id: r.id, draft_ver: r.run.draft_ver, questions: qs(...c), comment: "", author: "" }); };
const pageText = async (): Promise<string> => { const p = (await run()).pages[0]; return (p.transcript_edit ?? p.transcript).questions[0].blocks[0].text as string; };
const theirText = async (t: string) => { const r = await run(); await call("anaAiPageEdit", { run_id: r.id, page_key: "f1p1", transcript: text(t), base: r.pages[0].ea ?? "" }); };
const cell = (page: Page, n: number) => page.getByRole("table", { name: "AI 분석 초안" }).getByLabel(`${n}번째 줄 세부 내용`, { exact: true });
const toasts = (page: Page) => page.locator("#toasts"), asked = (page: Page) => page.getByTestId("conflict");
const sheet = async (): Promise<string[]> => ((await call("anaSheet", key())).questions as J[]).map((q) => q.content);

test.beforeAll(async () => {
  test.setTimeout(180_000); await setup();
  await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  for (const [kind, name] of [["form", "객관식"], ["difficulty", "중"]]) await call("anaCodesSave", { kind, subject: "수학", level: "중", names: [name] }); // 목록에 없는 값이면 확정할 수 없다
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
});
test.beforeEach(async ({ page }) => { sql("delete from exam_analysis.ai_runs"); put(); await open(page); await expect(cell(page, 1)).toHaveValue("처음 하나"); });
test.afterAll(() => S.rq?.dispose());

test("1. 검수 초안의 칸을 쓰는 사이 다른 분이 다른 줄을 고치면, 다른 분의 고침을 덮지 않고 알리며 새 초안을 보인다", async ({ page }) => {
  await cell(page, 1).fill("내가 쓴 글"); await theirs("처음 하나", "다른 분이 고친 둘"); await cell(page, 1).blur();
  await expect(toasts(page)).toContainText("다른 분이 먼저 고친 초안을 불러왔습니다"); expect(await draft()).toEqual(["처음 하나", "다른 분이 고친 둘"]); await expect(cell(page, 2)).toHaveValue("다른 분이 고친 둘");
  await cell(page, 1).fill("다시 쓴 글"); await cell(page, 1).blur(); await expect.poll(draft).toEqual(["다시 쓴 글", "다른 분이 고친 둘"]);
});

test("2. 검수 초안의 줄 [삭제]를 묻는 사이 다른 분이 줄을 빼 차례가 밀리면, 다른 줄이 삭제되지 않고 알린다", async ({ page }) => {
  await page.getByRole("button", { name: "2번째 줄 삭제" }).click(); const d = page.getByRole("dialog", { name: "줄 삭제" }); await expect(d).toBeVisible(); await theirs("처음 둘", "다른 분이 넣은 줄");
  await d.getByRole("button", { name: "삭제", exact: true }).click(); await expect(toasts(page)).toContainText("다른 분이 먼저 고친 초안을 불러왔습니다"); expect(await draft()).toEqual(["처음 둘", "다른 분이 넣은 줄"]); await expect(cell(page, 1)).toHaveValue("처음 둘");
});

test("3. 다른 분이 초안을 고친 것을 모르고 [확정 저장]을 누르면, 확정하지 않고 고친 초안을 보이며 알린다", async ({ page }) => {
  await theirs("처음 하나", "다른 분이 고친 둘"); const card = page.locator(".ai-card"), ok = card.getByRole("button", { name: "확정 저장" }), todo = card.getByRole("checkbox", { name: /^확인함/ });
  await expect(async () => { for (const c of await todo.all()) if (!(await c.isChecked())) await c.check(); await expect(ok).toBeEnabled({ timeout: 1000 }); }).toPass({ timeout: 15_000 }); // 확인할 것은 늦게 온다
  await ok.click(); await expect(toasts(page)).toContainText("다시 [확정 저장]을 눌러 주세요"); await expect(cell(page, 2)).toHaveValue("다른 분이 고친 둘"); expect(await sheet()).toEqual([]);
});

test("4. 검수 초안을 쓰는 사이 다른 분이 그 분석을 취소하면, 까닭이 나오고 쓴 글이 화면에 남는다", async ({ page }) => {
  const r = await run(); await cell(page, 1).fill("내가 쓴 글"); await call("anaAiCancel", { run_id: r.id }); await cell(page, 1).blur();
  await expect(toasts(page)).toContainText("초안을 저장하지 못했습니다"); await expect(cell(page, 1)).toHaveValue("내가 쓴 글"); await expect(page.locator(".ai-card")).toContainText("저장 안 됨");
});

const tx = async (page: Page) => { await page.getByRole("button", { name: "원문 보기·고치기" }).click(); const t = page.getByLabel("1번 문항 1번째 글"); await expect(t).toBeVisible(); return t; };
test("5. 원문을 쓰는 사이 다른 분이 같은 쪽을 고치면 묻고 덮지 않는다. [그분 원문 불러오기]를 누르면 그분의 글이 보인다", async ({ page }) => {
  const t = await tx(page); await t.fill("내가 쓴 원문"); await theirText("다른 분 원문"); await page.getByRole("button", { name: "이 쪽 원문 저장" }).click(); await expect(asked(page)).toContainText("먼저 고쳐 저장했습니다"); expect(await pageText()).toBe("다른 분 원문");
  await page.getByRole("button", { name: /그분 원문 불러오/ }).click(); await expect(t).toHaveValue("다른 분 원문"); expect(await pageText()).toBe("다른 분 원문");
});

test("6. 원문을 덮을지 묻는 사이 다른 분이 그 쪽을 또 고치면, [내 것으로 바꾸기]를 눌러도 새 글을 묻지 않고 덮지 않는다", async ({ page }) => {
  const t = await tx(page); await t.fill("내가 쓴 원문"); await theirText("다른 분 원문"); await page.getByRole("button", { name: "이 쪽 원문 저장" }).click(); await expect(asked(page)).toBeVisible();
  await theirText("또 고친 원문"); await page.getByRole("button", { name: "내 것으로 바꾸기" }).click(); await page.waitForTimeout(1500); expect(await pageText(), "묻는 사이 새로 고친 원문").toBe("또 고친 원문"); await expect(asked(page), "다시 묻는다").toBeVisible();
  await page.getByRole("button", { name: "내 것으로 바꾸기" }).click(); await expect.poll(pageText).toBe("내가 쓴 원문");
});

test("7. [AI 원본으로]를 묻는 사이 다른 분이 그 쪽을 고치면, 그 글을 묻지 않고 되돌리지 않는다", async ({ page }) => {
  await theirText("고쳐 둔 원문"); const t = await tx(page); await expect(t).toHaveValue("고쳐 둔 원문"); await page.getByRole("button", { name: "AI 원본으로" }).click(); const d = page.getByRole("dialog", { name: "AI 원본으로" }); await expect(d).toBeVisible();
  await theirText("또 고친 원문"); await d.getByRole("button", { name: "되돌리기", exact: true }).click(); await expect(asked(page)).toBeVisible(); expect(await pageText()).toBe("또 고친 원문"); await page.getByRole("button", { name: /그분 원문 불러오/ }).click(); await expect(t).toHaveValue("또 고친 원문");
});
