// 이름이 같은 학생을 학생 · 입시(생기부 · 자소서 · 면접 · 지원·합격) · 홈 · 변경 기록에서도 같은 글로 가른다(첫째도 '(1)', 학교가 다르면 학교 — 모의고사 · 내신과 같은 규칙).
//   찾기는 새 꼴('이름 (2)') · 옛 꼴('이름1') · 이름만. 저장된 동명 번호는 바꾸지 않는다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 same_name_menus/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 25_000 }), OPEN = { timeout: 60_000 };
test.describe.configure({ timeout: 150_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const S: J = {}, shot = shooter("same_name_menus"), OWNER = "owner@test.kr", YR = 2028, db = testDb({ max: 1 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);
// 이름 칸에 보일 글: 학교 · 센터는 같은 줄의 자기 칸에 있으므로 이름에 다시 붙이지 않고, 모두 같을 때의 번호만 남는다(총괄 msg_f3b0d83b470b). 센터쌍은 센터가 여럿인 작업공간 A 에만
const KIDS = [["쌍둥이", 0, "가상가중"], ["쌍둥이", 1, "가상가중"], ["학교쌍", 0, "가상가중"], ["학교쌍", 0, "가상나중"], ["홀로가상", 0, "가상가중"], ["센터쌍", 0, "가상가중"], ["센터쌍", 0, "가상가중"]] as const;

test.beforeAll(async () => {
  test.setTimeout(150_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('admission', 'students')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  S.cen = ((await call("me")).centers as J[]).filter((c) => c.workspace_id === "weiz").sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  for (const ws of ["weiz", "yonsei"]) {
    S[ws] = [];
    for (const [i, [name, name_no, school_name]] of KIDS.entries()) {
      if (ws === "yonsei" && name === "센터쌍") continue;
      const id = (await call("studentSave", { name, name_no, school_name, ...(ws === "weiz" ? { center_id: S.cen[i === 6 ? 1 : 0].id } : {}) }, ws)).id;
      S[ws].push(id);
      await call("studentTrackSave", { student_id: id, school_year: YR }, ws);
      const t = (await db`select id::int as id from people.student_tracks where student_id = ${id}`)[0].id;
      await db`insert into admission.profiles (track_id) values (${t}) on conflict (track_id) do nothing`;
      await db`insert into admission.targets (track_id, school_name) values (${t}, ${ws === "weiz" ? "가상칸과학고" : "가상칸국제고"}) on conflict do nothing`;
    }
  }
});
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });
/** 표가 뜬 뒤 사진을 찍고, 줄마다 이름 칸 글 · 학교 칸 · 센터 칸을 본다 */
async function names(page: Page, name: string, A: boolean): Promise<void> {
  const rows = page.locator(".content table tbody tr"), head = page.locator(".content table thead th");
  await expect(rows.filter({ hasText: "홀로가상" })).toHaveCount(1, OPEN);
  await shot(page, name);
  const heads = (await head.allInnerTexts()).map((t) => t.trim()), at = (re: RegExp) => heads.findIndex((t) => re.test(t));
  const n = at(/^(이름|학생)/), s = at(/학교$/), c = at(/^센터/);
  expect(Math.min(n, s), heads.join("|")).toBeGreaterThanOrEqual(0);
  const got = await rows.evaluateAll((trs, [n, s, c]) => trs.map((tr) => [n, s, c].map((i) => (i! < 0 ? "" : ((tr as HTMLTableRowElement).cells[i!]?.innerText ?? "").trim()))), [n, s, c]);
  const one = S.cen[0].name as string, two = S.cen[1].name as string, want = [
    ["쌍둥이 (1)", "가상가중", one], ["쌍둥이 (2)", "가상가중", one], ["학교쌍", "가상가중", one], ["학교쌍", "가상나중", one], ["홀로가상", "가상가중", one],
    ...(A ? [["센터쌍", "가상가중", one], ["센터쌍", "가상가중", two]] : [])].map((x) => (A ? x : [x[0], x[1], ""]));
  const flat = (x: string[][]) => x.map((r) => r.join(" | ")).sort();
  expect(flat(got.map((r) => [r[0]!.split("\n")[0]!.trim(), r[1]!, r[2]!]))).toEqual(flat(want as string[][]));
}

test("학생 목록: 같은 글 · 새 꼴과 옛 꼴로 찾기", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/students", 60_000);
  await names(page, "1_학생목록", true);
  const box = page.getByRole("searchbox").or(page.getByPlaceholder(/이름/)).first(), rows = page.locator(".content tbody tr");
  for (const [q, n] of [["쌍둥이 (2)", "쌍둥이 (2)"], ["쌍둥이1", "쌍둥이 (2)"], ["학교쌍 (가상나중)", "가상나중"], [`센터쌍 (${S.cen[1].name})`, S.cen[1].name]]) { // 옛 꼴의 1 = 저장된 번호 1 = 둘째
    await box.fill(q); await expect(rows).toHaveCount(1); await expect(rows).toContainText(n);
  }
  await box.fill("쌍둥이"); await expect(rows).toHaveCount(2);
});

for (const [ws, k] of [["weiz", "A"], ["yonsei", "B"]]) test(`학생 화면(작업공간 ${k}): 명단의 (1) · (2)를 누르면 제목 · 정보 칸 · 바뀐 내역 · [명단에서 빼기] 묻는 글이 모두 누른 그 번호`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/students`, 60_000);
  const rail = page.getByRole("navigation", { name: "학생 명단", exact: true }).locator("a.item.stu"), title = page.locator(".main .head h1");
  await page.locator(".content tbody tr").filter({ hasText: "쌍둥이 (2)" }).getByRole("link", { name: /^쌍둥이/ }).first().click(OPEN);
  for (const [i, no] of [[1, 2], [0, 1]] as const) {
    if (i === 0) await rail.filter({ hasText: "쌍둥이 (1)" }).click();
    await expect(page).toHaveURL(new RegExp(S[ws][i]), OPEN);
    await expect(title).toContainText(`쌍둥이 (${no})`, OPEN);
    await expect(rail.and(page.locator("[aria-current=page]"))).toContainText(`쌍둥이 (${no})`);
    await expect(page.getByTestId("stu-info")).toContainText(`쌍둥이 (같은 이름 구별 번호 ${no})`);
    await shot(page, `7_${k}_제목_${no}`);
    await page.getByRole("button", { name: "명단에서 빼기" }).click();
    const ask = page.getByTestId("stu-archive");
    await expect(ask).toContainText(`쌍둥이 (${no}) 학생을 명단에서 뺄까요?`);
    await shot(page, `7_${k}_빼기_${no}`);
    await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, `7_${k}_빼기_${no}_1280`); await page.setViewportSize({ width: 1707, height: 897 });
    await page.getByRole("dialog", { name: "명단에서 빼기" }).getByRole("button", { name: "취소" }).click();
    await page.getByRole("button", { name: "바뀐 내역" }).first().click();
    await expect(page.getByRole("dialog", { name: "바뀐 내역" })).toContainText(`쌍둥이 (${no})`);
    await page.keyboard.press("Escape");
  }
  // 이름만 같고 학교가 다른 학생 · 혼자인 학생에게는 번호가 없음
  await page.goto(`/#/${ws}/students/${S[ws][3]}`);
  await expect(title).toContainText("학교쌍 (가상나중)", OPEN);
  await expect(page.getByTestId("stu-info")).not.toContainText("구별 번호");
  await page.goto(`/#/${ws}/students/${S[ws][4]}`);
  await expect(title).toHaveText(/^\s*홀로가상(?! \()/, OPEN);
});

for (const [ws, k] of [["weiz", "A"], ["yonsei", "B"]]) test(`입시 네 목록(작업공간 ${k}): 같은 글`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/record`, 60_000);
  await names(page, `2_${k}_생기부`, k === "A");
  for (const [m, n] of [["essay", "자소서"], ["interview", "면접"], ["apply", "지원합격"]]) { await page.goto(`/#/${ws}/${m}${ws === "weiz" && m !== "essay" ? "?kind=sci" : ""}`); await names(page, `2_${k}_${n}`, k === "A"); }
});

test("홈 · 변경 기록: 같은 글", async ({ page }) => {
  await call("studentSave", { ...(await call("studentGet", { id: S.weiz[1] })).student, memo: "가상 메모" });
  await openAs(page, OWNER, "/#/weiz/home", 60_000);
  await expect(page.locator(".content")).toContainText("쌍둥이", OPEN);
  await shot(page, "3_홈");
  await expect(page.locator(".content")).toContainText("쌍둥이 (2)");
  await page.goto("/#/weiz/admin/logs");
  await expect(page.locator(".content")).toContainText("쌍둥이", OPEN);
  await shot(page, "4_변경기록");
  await expect(page.locator(".content")).toContainText("쌍둥이 (2)");
});

test("일일보고: 고르는 목록만 새 꼴 · 저장되는 글은 옛 꼴 그대로 · 이미 저장된 줄은 그대로", async ({ page }) => {
  sql("update core.workspace_areas set ready = true where area = 'daily' and workspace_id = 'yonsei'");
  const D = "2026-03-10", names = () => db`select student_name, student_id::text as sid from daily.entries where workspace_id = 'yonsei' and day = ${D}::date and deleted_at is null order by id`;
  await call("dailyEntrySave", { day: D, values: { type: "new", course: "regular", student_name: "쌍둥이(1)", student_id: S.yonsei[1], school_name: "가상가중", grade: null, class_name: "", amount: 100000, memo: "" } }, "yonsei");
  await openAs(page, OWNER, `/#/yonsei/daily/day?d=${D}`, 60_000);
  await expect(page.getByLabel("1번째 줄 학생", { exact: true })).toHaveValue("쌍둥이(1)", OPEN);
  await page.getByRole("button", { name: "+ 그날 줄" }).first().click();
  const who = page.getByLabel("2번째 줄 학생", { exact: true }), opts = () => page.locator("#daily-stu option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).filter((v) => v.includes("명부")));
  await who.fill("학교쌍");
  await expect.poll(opts).toEqual(["학교쌍 · 명부 · 가상가중", "학교쌍 · 명부 · 가상나중"]);
  await who.fill("쌍둥이");
  await expect.poll(opts).toEqual(["쌍둥이 (1) · 명부 · 가상가중", "쌍둥이 (2) · 명부 · 가상가중"]);
  await who.fill("쌍둥이 (2) · 명부 · 가상가중"); // 후보를 고르면 그 글이 칸에 들어온다
  await who.press("Tab");
  await expect(who).toHaveValue("쌍둥이(1)");
  await page.getByLabel("2번째 줄 유형", { exact: true }).selectOption({ index: 1 });
  await page.getByLabel("2번째 줄 수강료", { exact: true }).fill("100000");
  await page.getByLabel("2번째 줄 수강료", { exact: true }).press("Tab");
  await expect.poll(async () => (await names()).map((r) => [r.student_name, r.sid])).toEqual([["쌍둥이(1)", S.yonsei[1]], ["쌍둥이(1)", S.yonsei[1]]]);
  await shot(page, "5_일일보고");
});

// 학생 화면의 왼쪽 명단: 어느 메뉴에서 열어도 글이 똑같은 줄이 둘 있으면 안 된다(다른 학생을 고르게 됨)
for (const [ws, k] of [["weiz", "A"], ["yonsei", "B"]]) test(`학생 화면 왼쪽 명단(작업공간 ${k}): 홈 · 입시 · 학생에서 열어도 같은 이름이 갈림`, async ({ page }) => {
  const rail = page.getByRole("navigation", { name: "학생 명단", exact: true }).locator("a.item.stu");
  await openAs(page, OWNER, `/#/${ws}/home`, 60_000);
  for (const [m, n] of [["home", "홈"], ["record", "생기부"], ["essay", "자소서"], ["students", "학생"]]) {
    await page.goto(`/#/${ws}/${m}`);
    await expect(page.locator(".content")).toContainText("학교쌍", OPEN);
    await page.evaluate((h) => { location.hash = h; }, `#/${ws}/${m === "home" ? "record" : m}/${S[ws][0]}`);
    await expect(rail.filter({ hasText: "학교쌍" })).toHaveCount(2, OPEN);
    await shot(page, `6_${k}_왼쪽명단_${n}`);
    const got = (await rail.allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
    expect.soft(got.filter((g, i) => got.indexOf(g) !== i), `${n}: 글이 같은 줄이 없음 — ${got.join(" / ")}`).toEqual([]);
    for (const x of ["쌍둥이 (1)", "쌍둥이 (2)"]) expect.soft(got.filter((g) => g.startsWith(x)), `${n}: ${x}`).toHaveLength(1);
  }
});
