// 답만 잃은 뒤 고쳐서 다시 넣기(2027-01-01) — 내신 성적 입력의 새 줄 · 명부에 새 학생 만들기 · 새 과목 · 홈페이지로 명단 보내기.
//   서버에는 들어갔는데 답이 끊기면 화면에는 '저장 안 됨'이 남는다. 학년 · 학생 · 이름을 고쳐 다시 넣으면 앞의 것을 고쳐 하나로 남는다(앞은 고친 것과 앞 것이 둘 다 남음).
//   그사이 다른 분이 그 줄을 고쳤으면 덮지 않고 알린다. 합치기: 새 줄에서 고친 상태 · 담당 선생님도 들어간다. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { homepageOn } from "./homepage_on";
import { naesinYear as year } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {}, long = { timeout: 20_000 };
async function call(rq: APIRequestContext, action: string, body: J = {}, token = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const login = async (rq: APIRequestContext, email: string) => (await call(rq, "login", { credential: await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text() }, "")).token as string;
const exam = async (rq: APIRequestContext) => (await call(rq, "naesinExamGet", { id: S.e })).rows as J[];
const saved = async (rq: APIRequestContext) => (await exam(rq)).map((r) => `${r.name} ${r.grade_at} ${r.score ?? "-"} ${r.status || "정상"} ${r.teacher_name}`.trim()).sort();
/** 이 동작의 답을 times 번 잃는다: 서버까지 가서 저장된 뒤 끊김 */
async function lose(page: Page, action: string, times = 1): Promise<{ lost: number }> {
  const s = { lost: 0 };
  await page.route(API, async (r) => {
    if (r.request().method() !== "POST" || r.request().postDataJSON()?.action !== action || s.lost >= times) return r.fallback();
    await r.fetch(); s.lost++; await r.abort("internetdisconnected");
  });
  return s;
}
async function open(page: Page, to = "input"): Promise<void> {
  await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/naesin/${to}?c=${S.c}&y=${year}&s=${encodeURIComponent("수학")}&e=1-중간`);
}
async function sheet(page: Page): Promise<void> {
  sql(`delete from assess.attempt_log; delete from assess.attempts`); await open(page); await expect(page.getByRole("table", { name: "내신 성적" })).toBeVisible(long);
  await page.getByLabel("학교", { exact: true }).selectOption({ index: 1 });
  await page.getByLabel("학년", { exact: true }).selectOption("2"); await expect(page.getByLabel("새 줄 점수").first()).toBeVisible();
}
const news = (page: Page) => page.locator("tr[data-new]"), first = (page: Page) => news(page).first();
async function pick(page: Page, name: string): Promise<void> {
  const box = first(page).getByLabel("새 줄 이름"); await box.click(); await box.fill(name);
  await page.locator("[role=listbox] [role=option]").filter({ hasText: name }).filter({ hasNotText: "새 학생으로 만들기" }).first().click(long);
}
const dlg = (page: Page) => page.locator("dialog[open]").last(), press = (page: Page, name: string) => dlg(page).getByRole("button", { name, exact: true }).click();
/** 점수를 적고 학생을 골라 넣었는데 답이 끊김 → 새 줄에 '저장 안 됨' */
async function lostLine(page: Page, name: string, score: string): Promise<void> {
  const s = await lose(page, "naesinRowAdd"); await first(page).getByLabel("새 줄 점수").fill(score); await pick(page, name);
  await expect.poll(() => s.lost, long).toBe(1); await expect(first(page)).toContainText("저장 안 됨", long);
}

/** 답을 못 받은 뒤 표를 새로 받아 앞서 들어간 줄이 보임(보이기 전에 다른 학생을 고르면 묻지 않고 그 줄을 고친다) */
const shows = (page: Page, name: string) => expect(page.getByLabel(new RegExp(`${name} 점수$`))).toBeVisible(long);

test("준비", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area in ('scores_naesin', 'analysis')`);
  S.owner = await login(request, "owner@test.kr");
  S.c = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.c, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c}, '소라중', '중')`);
  for (const n of ["다시가", "다시나", "다시다"]) S[n] = (await call(request, "studentSave", { name: n, center_id: S.c, school_name: "소라중", entry_year: year - 1 })).id;
  S.sc = ((await call(request, "naesinPick", {})).schools as J[]).find((x) => x.name === "소라중")!.id;
  S.e = (await call(request, "naesinExamEnsure", { center_id: S.c, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  await login(request, "two@test.kr").catch(() => {}); // 첫 로그인은 승인 전이라 막힌다(계정만 생김)
  await call(request, "userSave", { email: "two@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_naesin", role: "admin" }] }); S.two = await login(request, "two@test.kr");
});

test("새 줄: 답만 잃은 뒤 학년을 고치면 앞 줄이 고쳐져 한 줄 · [다시]만 누르면 그대로 한 줄(합치기 창 없음)", async ({ page, request }) => {
  await sheet(page); await lostLine(page, "다시가", "90"); expect(await saved(request)).toEqual(["다시가 중2 90 정상"]);
  await first(page).getByLabel("새 줄 학년").selectOption("3");
  await expect.poll(() => saved(request), long).toEqual(["다시가 중3 90 정상"]); await expect(news(page).filter({ hasText: "저장 안 됨" })).toHaveCount(0); await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await page.unrouteAll({ behavior: "wait" }); await lostLine(page, "다시나", "80"); await first(page).getByRole("button", { name: "다시", exact: true }).click();
  await expect(news(page).filter({ hasText: "저장 안 됨" })).toHaveCount(0, long); await expect(page.locator("dialog[open]")).toHaveCount(0); expect(await saved(request)).toEqual(["다시가 중3 90 정상", "다시나 중2 80 정상"]);
});

test("새 줄: 답만 잃은 뒤 다른 학생을 고르면 묻는다 — [그 줄을 고치기]는 한 줄, [새 줄로 넣기]는 두 줄, 닫으면 그대로", async ({ page, request }) => {
  await sheet(page); await lostLine(page, "다시가", "90"); await shows(page, "다시가");
  await pick(page, "다시나"); await expect(dlg(page)).toContainText("앞서 보낸 줄이 들어가 있습니다", long);
  await prPhoto(page, 0, "resend-ask-line", 1707); await prPhoto(page, 0, "resend-ask-line-1280", 1280); await page.setViewportSize({ width: 1707, height: 897 });
  await page.keyboard.press("Escape"); await expect(page.locator("dialog[open]")).toHaveCount(0); expect(await saved(request)).toEqual(["다시가 중2 90 정상"]);
  await first(page).getByRole("button", { name: "다시", exact: true }).click(); await press(page, "그 줄을 고치기"); await expect.poll(() => saved(request), long).toEqual(["다시나 중2 90 정상"]);
  await page.unrouteAll({ behavior: "wait" }); await lostLine(page, "다시가", "70"); await shows(page, "다시가"); await pick(page, "다시다"); await press(page, "새 줄로 넣기");
  await expect.poll(() => saved(request), long).toEqual(["다시가 중2 70 정상", "다시나 중2 90 정상", "다시다 중2 70 정상"]);
});

test("새 줄: 그사이 다른 분이 그 줄을 고쳤으면 덮지 않고 알린다", async ({ page, request }) => {
  await sheet(page); await lostLine(page, "다시가", "90"); const r = (await exam(request))[0];
  await call(request, "naesinCell", { id: S.e, attempt_id: r.id, field: "score", value: "95", from: 90 }, S.two);
  await first(page).getByLabel("새 줄 학년").selectOption("3"); await expect(page.locator("#toasts")).toContainText("그 뒤에 다른 곳에서 바뀌었습니다", long);
  await expect(first(page)).toContainText("저장 안 됨"); expect(await saved(request)).toEqual(["다시가 중2 95 정상"]);
});

test("합치기: 새 줄에서 고친 상태 · 담당 선생님이 들어가고 바꾼 것을 알린다 · 고치지 않은 상태 · 담당은 그대로", async ({ page, request }) => {
  await sheet(page); const add = (name: string, o: J) => call(request, "naesinRowAdd", { id: S.e, school_id: S.sc, grade_at: "중2", student_id: S[name], ...o }, S.two);
  await add("다시가", { score: "", status: "정상", teacher_name: "김하나" });
  await first(page).getByLabel("새 줄 상태").selectOption("미응시"); await first(page).getByLabel("새 줄 담당 선생님").fill("이두리"); await pick(page, "다시가"); await press(page, "이 줄로 합치기");
  await expect.poll(() => saved(request), long).toEqual(["다시가 중2 - 미응시 이두리"]); await expect(page.locator("#toasts")).toContainText("담당 선생님 김하나 → 이두리");
  await add("다시나", { score: "60", status: "휴회", teacher_name: "박세나" }); await first(page).getByLabel("새 줄 점수").fill("88"); await pick(page, "다시나"); await press(page, "이 줄로 합치기");
  await expect.poll(() => saved(request), long).toEqual(["다시가 중2 - 미응시 이두리", "다시나 중2 88 휴회 박세나"]);
});

test("새 학생 만들기: 답만 잃은 뒤 이름을 고치면 앞서 만든 학생이 고쳐진다(명부에 한 명)", async ({ page, request }) => {
  await sheet(page); const s = await lose(page, "naesinStudentAdd"), box = first(page).getByLabel("새 줄 이름"); await box.click(); await box.fill("가상오타");
  await page.getByRole("option", { name: /명부에 새 학생으로 만들기/ }).click(long); await press(page, "만들고 고르기"); await expect.poll(() => s.lost, long).toBe(1);
  await expect(dlg(page).getByRole("button", { name: "만들고 고르기" })).toBeEnabled(long); await dlg(page).getByLabel("새 학생 이름").fill("가상바름"); await press(page, "만들고 고르기");
  await expect.poll(() => saved(request), long).toEqual(["가상바름 중2 - 정상"]);
  const names = async (q: string) => ((await call(request, "naesinStudents", { id: S.e, q })).rows as J[]).map((x) => x.name); expect([await names("가상오타"), await names("가상바름")]).toEqual([[], ["가상바름"]]);
});

test("새 과목: 답만 잃은 뒤 이름을 고치면 앞서 만든 과목이 고쳐진다 · 목록에 보인 뒤에 더하면 하나 더", async ({ page, request }) => {
  await open(page, "qsettings"); const box = page.getByLabel("새 과목 이름"), add = page.getByRole("button", { name: "+ 과목 추가" }), subs = async () => ((await call(request, "naesinPick", { area: "analysis" })).subjects as J[]).filter((x) => x.center_id === S.c).map((x) => x.name).sort();
  const s = await lose(page, "naesinSubjectSave", 1); await box.fill("국여", long); await add.click(); await expect.poll(() => s.lost, long).toBe(1); await expect(add).toBeEnabled(long); expect(await subs()).toEqual(["국여", "수학"]);
  await box.fill("국어"); await add.click(); await expect(box).toHaveValue("", long); expect(await subs()).toEqual(["국어", "수학"]);
  await box.fill("사회"); await add.click(); await expect(box).toHaveValue("", long); expect(await subs()).toEqual(["국어", "사회", "수학"]);
});

test("홈페이지로 명단 보내기: 답을 못 받은 뒤 설명을 고쳐 보내면 먼저 묻고, 같은 내용이면 묻지 않는다(창을 닫았다 열어도)", async ({ page, request }) => {
  sql(`delete from assess.attempt_log; delete from assess.attempts`); await call(request, "naesinRowAdd", { id: S.e, school_id: S.sc, grade_at: "중2", student_id: S["다시가"], score: "95", status: "정상" });
  const sent: string[] = []; let live = false;
  await page.route(API, async (r) => { const b = r.request().method() === "POST" ? r.request().postDataJSON() as J : null; if (b?.action !== "naesinPushHonorsList") return r.fallback(); // 바깥으로 나가지 않는다 — 여기서 흉내 낸 답만
    sent.push(b.caption); if (!live) return r.abort("internetdisconnected"); await r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": WEB }, body: JSON.stringify({ ok: true, deduplicated: false, post_id: "l-1", review_url: null }) }); });
  await homepageOn(page); await open(page, "honor"); const btn = page.locator(".head").getByRole("button", { name: "홈페이지에 명단 보내기" }), send = () => press(page, "보내기"), agree = async (t: string) => { await dlg(page).getByRole("textbox").fill(t); await dlg(page).getByRole("checkbox").check(); };
  await btn.click(long); await agree("가상 설명"); await send(); await expect.poll(() => sent, long).toEqual(["가상 설명"]); await expect(dlg(page).getByRole("alert")).toBeVisible(long);
  await send(); await expect.poll(() => sent.length, long).toBe(2); await expect(dlg(page).getByRole("alert")).toBeVisible(long);
  await press(page, "취소"); await press(page, "버리고 닫기"); await expect(page.locator("dialog[open]")).toHaveCount(0); await btn.click(); await agree("고친 설명"); await send();
  await expect(dlg(page)).toContainText("앞서 보낸 것이 들어갔을 수 있습니다", long); await prPhoto(page, 0, "resend-ask-push", 1707); await prPhoto(page, 0, "resend-ask-push-1280", 1280); await page.setViewportSize({ width: 1707, height: 897 });
  await press(page, "취소"); expect(sent.length).toBe(2); await expect(dlg(page).getByRole("button", { name: "보내기", exact: true })).toBeEnabled(long);
  live = true; await send(); await press(page, "그래도 보내기"); await expect(dlg(page)).toContainText("홈페이지 검토 대기로 보냈습니다", long); expect(sent.at(-1)).toBe("고친 설명");
});
