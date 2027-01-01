// 시험지로 AI 분석: 분석 단추의 답이 오기 전에 다른 시험으로 옮긴다. 앞 시험의 분석 카드가 옮긴 시험에 뜨거나, 옮긴 시험의 카드를 지우지 않는지 본다.
//   분석은 DB 에 바로 넣고(멈춘 것), 누른 단추의 답만 시험이 쥐었다가 놓는다. 자료는 모두 지어낸 것.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { API, WEB } from "./urls";

const expect = base.configure({ timeout: 10_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}): Promise<J> => apiCall(S.rq, a, b, S.T, "weiz");

/** 이 동작의 답을 시험이 대신 쓰되 go() 까지 쥐고 있는다(서버는 부르지 않음) */
async function grip(page: Page, action: string, reply: J, when: (b: J) => boolean = () => true): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b?.action !== action || !when(b)) return r.fallback();
    h.n++; await gate;
    return r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": WEB }, body: JSON.stringify({ ok: true, ...reply }) }).catch(() => {});
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "답을 쥠").toBe(1);
const url = (e: string) => `/#/weiz/naesin/qinput?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch), g: "1", e })}`;
const go = (page: Page, e: string) => page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: new RegExp(e.replace("-", "학기 ")) }).click();
const card = (page: Page) => page.locator(".ai-card .ch h3");
/** 멈춘 분석 하나를 넣는다 */
function put(e: string, status: string, error = "", mode = "full"): void {
  sql(`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, error, mode) values ('weiz', ${S.sch}, ${year}, '수학', 1, ${e[0]}, '${e.slice(2)}', '{}'::jsonb, '${status}', '${error}', '${mode}')`);
}

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상갈중', '중')`);
  S.sch = ((await call("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상갈중")!.id;
});
test.beforeEach(() => sql("delete from exam_analysis.ai_runs"));
test.afterAll(() => S.rq?.dispose());

test("[분석 취소] 답이 늦은 사이 분석이 있는 다른 시험으로 옮기면, 그 시험의 분석 카드가 그대로 남는다", async ({ page }) => {
  put("1-중간", "reading", "가상 까닭 하나"); put("1-기말", "reading", "가상 까닭 둘");
  await openAs(page, OWNER, url("1-중간"), 30_000); await expect(card(page)).toContainText("1학기 중간");
  const h = await grip(page, "anaAiCancel", {});
  await page.getByRole("button", { name: "분석 취소" }).click();
  await page.getByRole("dialog", { name: "분석 취소" }).getByRole("button", { name: "분석 취소" }).click(); await held(h);
  await go(page, "1-기말"); await expect(card(page)).toContainText("1학기 기말");
  h.go(); await page.waitForTimeout(800);
  await expect(card(page), "옮긴 시험의 분석 카드").toContainText("1학기 기말"); await expect(page.getByText("가상 까닭 둘")).toBeVisible();
});

test("[다시 하기] 답이 늦은 사이 옮기면, 앞 시험의 분석 카드가 옮긴 시험에 뜨지 않는다", async ({ page }) => {
  put("1-중간", "reading", "가상 까닭 하나");
  await openAs(page, OWNER, url("1-중간"), 30_000); await expect(card(page)).toContainText("1학기 중간");
  const h = await grip(page, "anaAiRedo", {});
  await page.getByRole("button", { name: "다시 하기" }).click(); await held(h);
  await go(page, "1-기말"); await expect(card(page)).toHaveCount(0);
  h.go(); await page.waitForTimeout(800); await expect(card(page)).toHaveCount(0);
});

test("쪽 방향 [이 방향으로 읽기] 답이 늦은 사이 옮기면, 앞 시험의 분석 카드가 옮긴 시험에 뜨지 않는다", async ({ page }) => {
  put("1-중간", "rotate");
  await openAs(page, OWNER, url("1-중간"), 30_000); await expect(card(page).first()).toContainText("1학기 중간");
  await grip(page, "anaAiRotate", { pages: [] }, (b) => b.step === "sign").then((x) => x.go());
  const h = await grip(page, "anaAiRotate", {}, (b) => b.step === "done");
  await page.getByRole("button", { name: "이 방향으로 읽기" }).click(); await held(h);
  await go(page, "1-기말"); await expect(card(page)).toHaveCount(0);
  h.go(); await page.waitForTimeout(800);
  await expect(card(page), "1학기 기말에는 분석이 없다").toHaveCount(0);
});

test("한글 변환의 [분석·총평 이어 하기] 답이 늦은 사이 옮기면, 앞 시험의 분석 카드가 옮긴 시험에 뜨지 않는다", async ({ page }) => {
  put("1-중간", "review", "", "hwpx");
  await openAs(page, OWNER, url("1-중간"), 30_000); await expect(card(page).first()).toContainText("1학기 중간");
  const h = await grip(page, "anaAiRedo", {});
  await page.getByRole("button", { name: "분석·총평 이어 하기" }).click();
  await page.getByRole("dialog", { name: "분석·총평 이어 하기" }).locator("button.pri").click(); await held(h);
  await go(page, "1-기말"); await expect(card(page)).toHaveCount(0);
  h.go(); await page.waitForTimeout(800);
  await expect(card(page), "1학기 기말에는 분석이 없다").toHaveCount(0);
});

/** 그 분석의 읽은 쪽 n 개(쪽마다 문항 하나) */
const pagesIn = (e: string, n: number, label: string) => { const id = `(select id from exam_analysis.ai_runs where period = '${e.slice(2)}')`;
  sql(`with f as (insert into exam_analysis.ai_files (run_id, seq, kind, storage_bucket, storage_path) values (${id}, 1, 'png', 'ana', '가상/${e}.png') returning id)
    insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, status, transcript) select ${id}, f.id, k, 'f1p' || k, '가상/t.jpg', '가상/i.jpg', 'read', jsonb_build_object('kind', '문제', 'questions', jsonb_build_array(jsonb_build_object('number', k::text, 'blocks', jsonb_build_array(jsonb_build_object('type', 'text', 'text', '${label} ' || k || '번'))))) from f, generate_series(1, ${n}) k`); };

test("한글 변환의 [한글 내려받기]: 답이 늦은 사이 다른 시험으로 옮겨도 파일 이름은 누른 시험의 것이다", async ({ page }) => {
  put("1-중간", "review", "", "hwpx"); pagesIn("1-중간", 1, "중간 원문"); await openAs(page, OWNER, url("1-중간"), 30_000); await expect(card(page).first()).toContainText("1학기 중간");
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== "anaAiHwpx") return r.fallback(); const res = await r.fetch(); n++; await gate; return r.fulfill({ response: res }); });
  const file = page.waitForEvent("download"); await page.locator(".ai-card").getByRole("button", { name: /한글.*내려받기/ }).click(); await expect.poll(() => n).toBe(1);
  await go(page, "1-기말"); await expect(card(page)).toHaveCount(0); free(); const more = page.getByRole("button", { name: "그래도 내려받기" }); await Promise.race([file, more.click({ timeout: 15_000 }).catch(() => {})]);
  const name = (await file).suggestedFilename(); expect(name).toContain("중간"); expect(name).not.toContain("기말");
});

test("원문의 [고친 기록]: 답이 늦은 사이 다른 쪽으로 가면 앞 쪽의 기록이 뜨지 않고 그 쪽의 원문이 보인다", async ({ page }) => {
  put("1-중간", "review"); pagesIn("1-중간", 2, "쪽 글"); await openAs(page, OWNER, url("1-중간"), 30_000); await page.getByRole("button", { name: "원문 보기·고치기" }).click();
  const d = page.getByRole("dialog", { name: "시험지 원문 보기·고치기" }); await expect(d.getByLabel("1번 문항 1번째 글")).toHaveValue("쪽 글 1번");
  const h = await grip(page, "anaAiPageEdits", { edits: [] }); await d.getByRole("button", { name: "고친 기록" }).click(); await held(h);
  await d.getByLabel("원문 쪽").selectOption("1"); await expect(d.getByLabel("2번 문항 1번째 글")).toHaveValue("쪽 글 2번"); h.go(); await page.waitForTimeout(800);
  await expect(d.getByLabel("2번 문항 1번째 글")).toHaveValue("쪽 글 2번"); await expect(d.getByText("아직 고친 적이 없습니다")).toHaveCount(0);
});
