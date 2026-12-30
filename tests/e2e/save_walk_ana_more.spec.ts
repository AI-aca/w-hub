// 저장 걷기 — 기출 분석의 나머지: AI 대상 과목(anaAiSubjectsSave) · 존칭·오타 정정(anaCells why spell) · AI 검수 초안 → 확정(anaAiDraft · anaAiConfirm) · 분석 취소(anaAiCancel) · 기록 가져오기(anaImport).
//   동작마다: 새로 고쳐도 그대로 · 서버 오류·끊김이면 거짓 성공 없음 + 고친 것 남음 · 두 창(다른 분 것을 말없이 되돌리지 않음) · 지우거나 바꾸기 전에 묻기.
//   이미 다른 시험이 보는 것: AI 분석 처음부터 끝까지 · 초안 두 창 충돌(naesin_ai) · 엑셀 올리기(analysis). 자료는 모두 지어낸 가상 자료. 실제 AI 는 부르지 않는다(검수 중인 분석을 시험 DB 에 바로 넣음).
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { outAsk, pressLogout, reloadAsks } from "./leave_kit";
import { prPhoto } from "./pr_photo";
import { between, failAction, lastToast, noFalseSaved } from "./save_walk_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const S: J = {};
const OWNER = "owner@test.kr", SCH = "가상더걷기중";
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const key = (period: string) => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period });
const input = (period: string) => `/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.school}&g=2&e=${encodeURIComponent(`1-${period}`)}`;
const SET = "/#/weiz/naesin/qsettings";
const main = (page: Page) => page.locator(".main");

test("준비: 분석 영역 · 과목 셋 · 학교 · 선택 목록 · 총평 있는 시험(중간) · 검수 중인 AI 분석(기말)", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`], { stdio: "inherit" });
  S.owner = await token(request, OWNER, "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const [i, name] of ["수학", "과학", "국어"].entries()) await call(request, "naesinSubjectSave", { center_id: S.cid, name, layout: "basic", sort: (i + 1) * 10 });
  await db`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, ${SCH}, '중')`;
  S.school = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === SCH)!.id;
  await call(request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
  S.paper = (await call(request, "anaEnsure", key("중간"))).id;
  await call(request, "anaRowAdd", { id: S.paper, values: { no: "1", content: "가상 옛 문항" }, client_key: "more-walk-1" });
  await call(request, "anaCells", { id: S.paper, cells: [{ field: "comment", value: "기본 계산 위주의 시험이였습니다.", from: "" }] });
  await call(request, "anaAiSubjectsSave", { subjects: ["수학"] });
});

test("AI 대상 과목: 서버 오류·끊김이면 그대로 · 다른 분이 그사이 켠 과목을 옛 화면이 말없이 끄지 않음 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, OWNER, SET);
  const box = (n: string) => main(page).getByLabel(`${n} AI 분석 대상`);
  const now = async () => ((await call(request, "anaAiReady")).subjects as string[]).slice().sort();
  await expect(box("수학")).toBeChecked({ timeout: 45_000 });
  await expect(box("과학")).not.toBeChecked();
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "anaAiSubjectsSave", how);
    await box("과학").click();
    await expect.poll(() => f.hit.length, `${how}: 보냄`, { timeout: 15_000 }).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /저장했습니다/);
    await expect(box("과학"), `${how}: 안 켜진 채`).not.toBeChecked();
    await expect(box("과학")).toBeEnabled();
  }
  await between(page, "anaAiSubjectsSave", () => call(request, "anaAiSubjectsSave", { subjects: ["수학", "국어"] })); // 내 저장이 닿기 직전에 다른 분이 국어를 켬
  await box("과학").click();
  await expect(lastToast(page)).toContainText("AI 대상 과목을 저장했습니다", { timeout: 15_000 });
  expect(await now(), "다른 분이 켠 국어도 남음").toEqual(["과학", "국어", "수학"]);
  await page.reload();
  for (const n of ["수학", "과학", "국어"]) await expect(box(n), `${n}: 새로 고쳐도 켜짐`).toBeChecked({ timeout: 45_000 });
});

test("존칭·오타 정정: 서버 오류·끊김이면 창과 고른 것이 남고 [다시 저장]으로 저장 · 새로 고쳐도 그대로", async ({ page }) => {
  await openAs(page, OWNER, input("중간"));
  const cm = main(page).getByLabel("문항 분석 총평");
  await expect(cm).toHaveValue("기본 계산 위주의 시험이였습니다.", { timeout: 45_000 });
  // AI 응답만 흉내낸다(실제 AI 를 부르지 않음)
  await page.route((u) => u.href.endsWith("/api"), async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== "anaSpell") return r.fallback();
    return r.fulfill({ json: b.items?.length ? { ok: true, fixes: [{ id: "comment", wrong: "이였습니다", right: "이었습니다", reason: "맞춤법" }] } : { ok: true, disabled: false } });
  });
  await page.locator(".head").getByRole("button", { name: "존칭·오타 검사" }).click();
  const d = page.getByRole("dialog", { name: "존칭·오타 검사" });
  await expect(d).toContainText("고칠 곳이 1곳", { timeout: 15_000 });
  for (const [how, name] of [["500", "모두 고치기"], ["cut", "다시 저장"]] as const) {
    const f = await failAction(page, "anaCells", how);
    await d.getByRole("button", { name }).click();
    await expect.poll(() => f.hit.length, `${how}: 보냄`, { timeout: 15_000 }).toBeGreaterThan(0);
    f.off();
    await expect(d.locator(".ai-warn"), `${how}: 창에 까닭`).toContainText("저장하지 못했습니다");
    await noFalseSaved(page, /고쳐 저장했습니다/);
  }
  await d.getByRole("button", { name: "다시 저장" }).click();
  await expect(lastToast(page)).toContainText("1곳을 고쳐 저장했습니다", { timeout: 15_000 });
  await expect(d).toBeHidden();
  await page.reload();
  await expect(cm, "새로 고쳐도 그대로").toHaveValue("기본 계산 위주의 시험이었습니다.", { timeout: 45_000 });
});

/** 검수 중인 분석 하나를 시험 DB 에 넣는다(AI 를 부르지 않고 검수 화면을 열려고) */
async function reviewRun(period: string): Promise<number> {
  const q = (no: string) => ({ no, form: "", source: "", qtype: "", unit: "", difficulty: "중", variant: "", content: `가상 초안 ${no}`, note: "" });
  const [r] = await db`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, draft, draft_ver, created_by)
    values ('weiz', ${S.school}, ${year}, '수학', 2, 1, ${period}, ${db.json(key(period))}, 'review', ${db.json({ questions: [q("1"), q("2")], comment: "", author: "" })}, 1, ${OWNER}) returning id::int as id`;
  return r.id as number;
}

test("AI 검수 → 확정: 초안 저장이 실패한 채 [확정 저장]을 눌러도 화면에서 고친 난이도가 확정됨(옛 초안이 확정되지 않음)", async ({ page, request }) => {
  await reviewRun("기말");
  await openAs(page, OWNER, input("기말"));
  const rv = page.getByRole("region", { name: "AI 분석 검수" }), lv = rv.getByLabel("2번째 줄 난이도"), ok = rv.getByRole("button", { name: "확정 저장" });
  await expect(lv).toHaveValue("중", { timeout: 45_000 });
  const f = await failAction(page, "anaAiDraft", "500");
  await lv.selectOption("상");
  await expect.poll(() => f.hit.length, "초안 보냄").toBeGreaterThan(0);
  await expect(rv.getByRole("alert").filter({ hasText: "저장 안 됨" }), "저장 안 된 것이 화면에 남아 보임").toBeVisible({ timeout: 15_000 });
  const todo = rv.getByTestId("ai-todo");
  await expect(async () => {
    for (const c of await todo.getByRole("checkbox").all()) if (!(await c.isChecked())) await c.check();
    await expect(ok).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  // 아직 안 되는 동안 확정하면 확정하지 않는다
  await ok.click();
  await expect.poll(() => f.hit.length, "확정 전에 초안을 다시 보냄").toBeGreaterThan(1);
  await noFalseSaved(page, /확정했습니다/);
  f.off();
  await expect(ok).toBeEnabled({ timeout: 15_000 });
  await ok.click();
  // 시험 서버에는 AI 키가 없어 총평 쓰기가 곧 실패한다. 알림은 둘까지만 보여 그 실패 알림에 확정 알림이 가려질 수 있으니 '났는지'만 본다(확정된 값은 아래에서 봄)
  await expect(page.locator("#toasts .toast.ok").filter({ hasText: "확정했습니다(문항 2개)" })).toBeAttached({ timeout: 30_000 });
  const qs = (await call(request, "anaSheet", key("기말"))).questions as J[];
  expect(qs.map((q) => q.difficulty), "고친 값이 확정됨").toEqual(["중", "상"]);
  await page.reload();
  await expect(main(page).getByLabel("2번째 줄 난이도")).toHaveValue("상", { timeout: 45_000 });
});

test("분석 취소: 묻기([돌아가기]면 그대로) · 서버 오류·끊김이면 검수 화면이 남음 → 취소 · 새로 고쳐도 없음", async ({ page }) => {
  const id = await reviewRun("기말");
  const st = async () => (await db`select status from exam_analysis.ai_runs where id = ${id}`)[0].status;
  await openAs(page, OWNER, input("기말"));
  const rv = page.getByRole("region", { name: "AI 분석 검수" }), btn = rv.getByRole("button", { name: "분석 취소", exact: true }), ask = page.getByRole("dialog", { name: "분석 취소" });
  await expect(btn).toBeVisible({ timeout: 45_000 });
  await btn.click();
  await ask.getByRole("button", { name: "돌아가기" }).click();
  expect(await st(), "돌아가면 그대로").toBe("review");
  const press = async () => { await btn.click(); await ask.getByRole("button", { name: "분석 취소", exact: true }).click(); };
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "anaAiCancel", how);
    await press();
    await expect.poll(() => f.hit.length, `${how}: 보냄`, { timeout: 15_000 }).toBeGreaterThan(0);
    f.off();
    await noFalseSaved(page, /취소했습니다/);
    await expect(btn, `${how}: 검수 화면 그대로`).toBeEnabled();
  }
  await press();
  await expect(lastToast(page)).toContainText("분석을 취소했습니다", { timeout: 15_000 });
  await expect(rv).toHaveCount(0);
  expect(await st()).toBe("cancelled");
  await page.reload();
  await expect(main(page).getByLabel("2번째 줄 난이도"), "확정해 둔 시험은 그대로").toHaveValue("상", { timeout: 45_000 });
  await expect(rv).toHaveCount(0);
});

test("기록 가져오기: 미리 보기 → 묻기(기존 문항은 교체된다고 알림 · [취소]면 그대로) · 서버 오류·끊김이면 멈춘 곳을 알리고 다시 실행 가능 → 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, OWNER, SET);
  const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: "기록 가져오기" }) });
  const run = card.getByRole("button", { name: "가져오기 실행" }), ask = page.getByRole("dialog", { name: "가져오기 실행" });
  const csv = [["학교", "학기", "중간/기말", "학년", "번호", "난이도", "문항 내용"], [SCH, `${year}학년도 1학기`, "중간", "2", "1", "하", "가상 가져온 문항 하나"], [SCH, `${year}학년도 1학기`, "중간", "2", "2", "상", "가상 가져온 문항 둘"]].map((r) => r.join(",")).join("\n");
  const contents = async () => ((await call(request, "anaSheet", key("중간"))).questions as J[]).map((q) => q.content);
  await expect(card).toBeVisible({ timeout: 45_000 });
  await card.locator("input[type=file]").setInputFiles({ name: "가상 수학 기록.csv", mimeType: "text/csv", buffer: Buffer.from("\ufeff" + csv) });
  await card.getByRole("button", { name: "미리 보기" }).click();
  await expect(card).toContainText("수학 시험 1개·문항 2개");
  await run.click();
  await expect(ask).toContainText("기존 문항은 교체됩니다");
  await ask.getByRole("button", { name: "취소" }).click();
  expect(await contents(), "취소하면 그대로").toEqual(["가상 옛 문항"]);
  const press = async () => { await run.click(); await ask.getByRole("button", { name: "가져오기", exact: true }).click(); };
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "anaImport", how);
    await press();
    await expect.poll(() => f.hit.length, `${how}: 보냄`, { timeout: 15_000 }).toBeGreaterThan(0);
    f.off();
    await expect(card, `${how}: 멈춘 곳`).toContainText("0/1 시험까지 가져온 뒤 멈췄습니다");
    await noFalseSaved(page, /가져오기를 마쳤습니다/);
    await expect(run, `${how}: 다시 실행할 수 있음`).toBeEnabled({ timeout: 15_000 });
  }
  expect(await contents(), "실패하는 동안 그대로").toEqual(["가상 옛 문항"]);
  await press();
  await expect(lastToast(page)).toContainText("가져오기를 마쳤습니다", { timeout: 15_000 });
  await page.goto(input("중간"));
  await page.reload();
  await expect(main(page).getByLabel("2번째 줄 문항 내용")).toHaveValue("가상 가져온 문항 둘", { timeout: 45_000 });
  expect(await contents()).toEqual(["가상 가져온 문항 하나", "가상 가져온 문항 둘"]);
  await expect(main(page).getByLabel("문항 분석 총평"), "문항 파일만 가져오면 총평은 그대로").toHaveValue("기본 계산 위주의 시험이었습니다.");
});

/** 저장한 뒤: 창을 닫을 때 묻지 않는다 */
const quiet = (page: Page) => expect.poll(() => page.evaluate(() => window.dispatchEvent(new Event("beforeunload", { cancelable: true }))), { message: "저장한 뒤에는 묻지 않음", timeout: 15_000 }).toBe(true);
/** 로그아웃 → 저장되지 않은 글 물음 → [머무르기] */
async function logoutStay(page: Page, msg: string, photo: string): Promise<void> {
  await pressLogout(page);
  await expect(outAsk(page)).toContainText(msg, { timeout: 15_000 });
  await expect(outAsk(page)).toContainText("로그아웃하면 쓴 글이 없어집니다. 머무르면 글이 그대로 있고, [다시 저장]을 누르면 다시 저장합니다.");
  await expect(outAsk(page).getByRole("button", { name: "버리고 로그아웃", exact: true })).toBeVisible();
  await prPhoto(page, 896, photo);
  await outAsk(page).getByRole("button", { name: "머무르기" }).click();
  await expect(outAsk(page)).toHaveCount(0);
}

test("단원 설명: 글을 치고 창을 닫으면 묻고 머무르면 글 그대로 · 저장이 끊긴 채 로그아웃해도 물음 · 저장한 뒤에는 묻지 않음", async ({ page, request }) => {
  const unit = "[중2] 가상 닫기 단원";
  await call(request, "anaCodesSave", { kind: "unit", subject: "수학", level: "중", names: [unit] });
  await openAs(page, OWNER, SET);
  const c = page.getByLabel(`${unit} 설명`), again = page.getByRole("button", { name: "다시 저장" });
  await page.getByLabel("단원 설명 과목").selectOption("수학", { timeout: 45_000 });
  await expect(c).toBeEnabled({ timeout: 15_000 });
  await c.click(); await c.fill("닫기 앞에 친 글");
  expect(await reloadAsks(page)).toEqual(["beforeunload"]);
  await expect(c, "머무르면 글 그대로").toHaveValue("닫기 앞에 친 글");
  const f = await failAction(page, "anaUnitNoteSave", "cut");
  await c.blur();
  await expect(again).toBeVisible({ timeout: 15_000 });
  await logoutStay(page, `${unit} 설명`, "logout-unit-note");
  await expect(c).toHaveValue("닫기 앞에 친 글");
  f.off();
  await again.click();
  await expect(again).toHaveCount(0, { timeout: 15_000 });
  await quiet(page);
  expect((await call(request, "anaUnitNotes", { subject: "수학", level: "중" })).notes[unit]).toBe("닫기 앞에 친 글");
});

test("AI 대상 과목: 저장을 보내는 도중 창을 닫으면 묻고 로그아웃하면 답을 기다림 → 머무르면 고른 대로 저장되고, 그 뒤에는 묻지 않음", async ({ page, request }) => {
  await openAs(page, OWNER, SET);
  const box = main(page).getByLabel("과학 AI 분석 대상");
  await expect(box).toBeEnabled({ timeout: 45_000 });
  const was = await box.isChecked();
  let go = () => {}, sent = 0; const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "anaAiSubjectsSave") return r.fallback();
    sent++; await gate; return r.fallback();
  });
  await box.click();
  await expect.poll(() => sent, { timeout: 15_000 }).toBe(1);
  expect(await reloadAsks(page)).toEqual(["beforeunload"]);
  await pressLogout(page);
  const wait = page.getByRole("dialog", { name: "저장하는 중입니다…" });
  await expect(wait).toBeVisible({ timeout: 15_000 });
  await expect(wait).toContainText("저장이 끝나면 로그아웃합니다.");
  await prPhoto(page, 896, "logout-saving");
  await wait.getByRole("button", { name: "머무르기" }).click();
  await expect(wait).toHaveCount(0);
  expect(await box.isChecked(), "머무르면 고른 대로").toBe(!was);
  go();
  await expect(lastToast(page)).toContainText("AI 대상 과목을 저장했습니다", { timeout: 15_000 });
  await quiet(page);
  expect(((await call(request, "anaAiReady")).subjects as string[]).includes("과학")).toBe(!was);
});

test("AI 검수 초안: 칸에 글을 치고 창을 닫으면 묻고 머무르면 글 그대로 · 저장이 끊긴 채 로그아웃해도 물음 · 저장한 뒤에는 묻지 않음", async ({ page }) => {
  const id = await reviewRun("기말");
  await openAs(page, OWNER, input("기말"));
  const rv = page.getByRole("region", { name: "AI 분석 검수" }), c = rv.getByLabel("1번째 줄 문항 내용"), bad = rv.getByRole("alert").filter({ hasText: "저장 안 됨" });
  await expect(c).toHaveValue("가상 초안 1", { timeout: 45_000 });
  await c.click(); await c.fill("닫기 앞에 고친 초안");
  expect(await reloadAsks(page)).toEqual(["beforeunload"]);
  await expect(c, "머무르면 글 그대로").toHaveValue("닫기 앞에 고친 초안");
  const f = await failAction(page, "anaAiDraft", "cut");
  await c.blur();
  await expect(bad).toBeVisible({ timeout: 15_000 });
  await logoutStay(page, "AI 분석 검수 초안", "logout-ai-draft");
  await expect(c).toHaveValue("닫기 앞에 고친 초안");
  f.off();
  await bad.getByRole("button", { name: "다시 저장" }).click();
  await expect(bad).toHaveCount(0, { timeout: 15_000 });
  await quiet(page);
  expect((await db`select draft from exam_analysis.ai_runs where id = ${id}`)[0].draft.questions[0].content).toBe("닫기 앞에 고친 초안");
  await db`delete from exam_analysis.ai_runs where id = ${id}`;
});

test("끝: 시험 DB 분석 영역 다시 끄기", async () => { await db`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'analysis'`; });
