// 항목 117 PR4: 작업공간 B 의 이미 있는 학생을 외고·국제고 입시에 넣는 길 — 학생 화면 [학생 정보] 탭의 '외고·국제고 입시' 카드.
//   [입시 등록] 창 = 입시 학년도 + 입시 칸(지원학교·담당 강사·학급·참고용, #207 과 같은 칸) → 입시 목록·서버 값에 그대로.
//   이미 등록한 학년도는 다시 넣지 않음 · 끝냄·다시 관리 · 입시 입력 권한이 없으면 칸 대신 안내 · 등록할 수 없으면 단추 대신 안내 · 학생 입력 + 입시 입력이면 등록만(목록 19) ·
//   미등록 학생의 입시 탭 안내가 이 카드를 가리킴. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 stu_foreign_reg/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/stu_foreign_reg`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const SCH = "가상카드외고";
/** 입시 학년도(가상): 고르기에 늘 있는 값 = 올해 학년도(3월 기준, 한국 시간) + 2 */
const AY = (() => { const p = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date()); const y = Number(p.find((x) => x.type === "year")!.value); return String((Number(p.find((x) => x.type === "month")!.value) >= 3 ? y : y - 1) + 2); })();

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "yonsei", tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, path: string, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const card = (page: Page) => page.getByTestId("stu-foreign-reg");
/** 입시 목록에서 그 학생의 등록 줄(서버 값) */
async function admRow(rq: APIRequestContext, name: string): Promise<J | undefined> {
  const rows = (await call(rq, "admList", { school_year: Number(AY), include_done: true })).rows as J[];
  return rows.find((x) => String(x.name) === name);
}

test("준비: 입시 영역 켜기(시험 DB 만) · 작업공간 B 가상 학생 셋 · 계정 둘", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'yonsei'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).find((c) => c.workspace_id === "yonsei")!.id;
  for (const [k, n] of [["a", "가상카드갑"], ["b", "가상카드을"], ["c", "가상카드병"]]) {
    S[k] = String((await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id);
  }
  // 학생 관리 + 입시 열람(입시 칸 못 넣음) · 학생 입력 + 입시 입력(등록만 됨) · 학생 입력 + 입시 열람(입시 등록 못 함)
  await call(request, "userSave", { email: "freg-sa@test.kr", status: "approved", memberships: [
    { workspace_id: "yonsei", area: "students", role: "admin", center_ids: null }, { workspace_id: "yonsei", area: "admission", role: "viewer", center_ids: null }] });
  for (const [email, role] of [["freg-ed@test.kr", "editor"], ["freg-ev@test.kr", "viewer"]]) await call(request, "userSave", { email, status: "approved", memberships: [
    { workspace_id: "yonsei", area: "students", role: "editor", center_ids: null }, { workspace_id: "yonsei", area: "admission", role, center_ids: null }] });
});

test("미등록 학생: 카드에 '등록되지 않았습니다' · [생기부] 탭 안내가 이 카드를 가리킴", async ({ page }) => {
  await open(page, "owner@test.kr", `/#/yonsei/students/${S.a}`);
  await expect(card(page)).toContainText("외고·국제고 입시에 등록되지 않았습니다.");
  await expect(card(page).getByRole("button", { name: "입시 등록" })).toBeVisible();
  await shot(page, "미등록_카드_1440");
  await page.getByRole("tab", { name: /생기부/ }).click();
  await expect(page.getByTestId("stu-adm-none")).toContainText("[학생 정보] 탭의 '외고·국제고 입시' 카드(학생 관리, 또는 학생 입력 + 입시 입력 권한)에서 합니다.");
});

test("[입시 등록] 창: 학년도 + 지원학교·담당 선생님·학급 → 카드 '관리 중' · 입시 목록·서버 값에 그대로", async ({ page, request }) => {
  await open(page, "owner@test.kr", `/#/yonsei/students/${S.a}`);
  await card(page).getByRole("button", { name: "입시 등록" }).click();
  const dlg = page.getByRole("dialog", { name: "입시 등록" });
  await dlg.getByLabel("외고·국제고 입시 학년도").selectOption(AY);
  const box = dlg.getByRole("group", { name: "지원학교 · 담당" });
  await box.getByLabel("지원학교").fill(SCH);
  await box.getByLabel("담당 선생님").fill("가상강사");
  await box.getByLabel("학급").selectOption("B반");
  await shot(page, "등록창_1440");
  await dlg.getByRole("button", { name: "입시 등록" }).click();
  await expect(dlg).toHaveCount(0, { timeout: 15_000 });
  await expect(card(page)).toContainText(`입시 ${AY}학년도`);
  await expect(card(page)).toContainText("관리 중");
  await expect(card(page).getByRole("button", { name: "다른 학년도 입시 등록" })).toBeVisible();
  await shot(page, "등록뒤_카드_1440");
  const r = await admRow(request, "가상카드갑");
  expect(r, "입시 목록에 있음").toBeTruthy();
  expect([r!.target_school, r!.teacher_name, r!.class_group, r!.is_reference]).toEqual([SCH, "가상강사", "B반", false]);
  // 작업공간 B 입시 화면(자소서) 목록에도 보임
  await page.goto("/#/yonsei/essay");
  await expect(page.locator(".content table.t tbody tr").filter({ hasText: "가상카드갑" })).toHaveCount(1, { timeout: 15_000 });
});

test("같은 학년도는 다시 넣지 않음(창이 다른 학년도를 처음 값으로 · 같은 학년도를 고르면 까닭) · 끝냄 · 다시 관리", async ({ page, request }) => {
  await open(page, "owner@test.kr", `/#/yonsei/students/${S.a}`);
  await card(page).getByRole("button", { name: "다른 학년도 입시 등록" }).click();
  const dlg = page.getByRole("dialog", { name: "입시 등록" });
  const sel = dlg.getByLabel("외고·국제고 입시 학년도");
  await expect(sel).not.toHaveValue(AY);
  await sel.selectOption(AY);
  await dlg.getByRole("button", { name: "입시 등록" }).click();
  await expect(dlg.getByRole("alert")).toContainText(`이미 입시 ${AY}학년도에 등록되어 있습니다.`);
  await dlg.getByRole("button", { name: "취소" }).click();
  await expect(dlg).toHaveCount(0);
  // [끝냄]: 확인 창에 학생 링크가 닫힌다는 말 · 끝난 뒤 닫은 링크 수 알림 · 링크가 실제로 닫힘(#220 검수 4)
  const tr = Number((await admRow(request, "가상카드갑"))!.track_id);
  const tok = String((await call(request, "admLink", { track_id: tr })).token);
  const stuHome = async () => (await (await request.post(API, { headers: { origin: WEB }, data: { action: "stuHome", link: tok } })).json()) as J;
  expect((await stuHome()).ok, "끝내기 전 학생 링크 열림").not.toBe(false);
  await card(page).getByRole("button", { name: "끝냄" }).click();
  const ask = page.getByRole("dialog", { name: "입시 끝내기" });
  await expect(ask).toContainText("관리 중인 다른 학년도가 없으면 이 학생의 학생 링크가 닫힙니다.");
  await ask.getByRole("button", { name: "끝내기" }).click();
  await expect(page.getByText(`입시 ${AY}학년도 관리를 끝냈습니다. 학생 링크 1개를 닫았습니다.`)).toBeVisible({ timeout: 15_000 });
  await expect(card(page)).toContainText("끝냄", { timeout: 15_000 });
  expect((await stuHome()).code, "끝낸 뒤 학생 링크 닫힘").toBe("link_closed");
  await expect(card(page).getByRole("button", { name: "다시 관리" })).toBeVisible();
  expect(((await call(request, "studentGet", { id: S.a })).adm_regs as J[]).map((g) => [g.school_year, g.status])).toEqual([[Number(AY), "done"]]);
  await card(page).getByRole("button", { name: "다시 관리" }).click();
  await expect(card(page).getByRole("button", { name: "끝냄" })).toBeVisible({ timeout: 15_000 });
});

test("학생 관리 권한 + 입시 열람: 창에 입시 칸 대신 안내 · 학년도만으로 등록됨", async ({ page, request }) => {
  await open(page, "freg-sa@test.kr", `/#/yonsei/students/${S.b}`);
  await card(page).getByRole("button", { name: "입시 등록" }).click();
  const dlg = page.getByRole("dialog", { name: "입시 등록" });
  await expect(dlg.getByRole("group", { name: "지원학교 · 담당" })).toHaveCount(0);
  await expect(dlg).toContainText("입시 입력 권한");
  await dlg.getByLabel("외고·국제고 입시 학년도").selectOption(AY);
  await dlg.getByRole("button", { name: "입시 등록" }).click();
  await expect(dlg).toHaveCount(0, { timeout: 15_000 });
  await expect(card(page)).toContainText(`입시 ${AY}학년도`);
  expect(await admRow(request, "가상카드을"), "입시 목록에 있음").toBeTruthy();
});

test("학생 입력 + 입시 입력: [입시 등록]은 있고, 관리 중인 줄에 [끝냄]은 없음(목록 19)", async ({ page }) => {
  await open(page, "freg-ed@test.kr", `/#/yonsei/students/${S.b}`);
  await expect(card(page)).toContainText("관리 중");
  await expect(card(page).getByRole("button", { name: "다른 학년도 입시 등록" })).toBeVisible();
  await expect(card(page).getByRole("button", { name: "끝냄" })).toHaveCount(0);
  await expect(card(page)).toContainText("여기서 입시를 끝내거나 다시 관리하려면 학생 관리 권한이 필요합니다. 입시 관리 권한이 있으면 지원·합격의 '지원학교 · 담당' 창에서 할 수 있습니다.");
  for (const w of [1707, 1280] as const) await prPhoto(page, 967, `reg-end-note-${w}`, w);
});

test("입시 화면의 [정보 고치기]: 학생 입력 + 입시 입력이면 있음 · 입시 입력만이면 그 까닭(센터 밖이라고 하지 않음) · 메뉴가 꺼진 때의 홈 글", async ({ page, browser, request }) => {
  test.setTimeout(90_000);
  await open(page, "freg-ed@test.kr", "/#/yonsei/apply?y=all", 1707);
  await page.getByRole("button", { name: "가상카드을 지원학교 · 담당 고치기" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "정보 고치기" })).toBeVisible();
  await call(request, "userSave", { email: "freg-ao@test.kr", status: "approved", memberships: [{ workspace_id: "yonsei", area: "admission", role: "editor", center_ids: null }] });
  const p2 = await browser.newPage();
  await open(p2, "freg-ao@test.kr", "/#/yonsei/apply?y=all", 1707);
  await p2.getByRole("button", { name: "가상카드을 지원학교 · 담당 고치기" }).click();
  await expect(p2.getByRole("dialog").getByTestId("adm-away")).toContainText("학생 권한이 없어 학생 화면은 열 수 없습니다");
  await expect(p2.getByRole("dialog")).not.toContainText("센터 밖");
  await expect(p2.getByRole("dialog").getByRole("button", { name: "정보 고치기" })).toHaveCount(0);
  // 권한은 있는데 메뉴가 꺼진 때의 홈
  sql(`update core.workspace_areas set ready = false where area = 'admission' and workspace_id = 'yonsei'`);
  await p2.goto("about:blank"); await p2.goto("/#/yonsei/home");
  await expect(p2.locator(".home-none")).toHaveText("권한은 받았지만 이 작업공간에서 아직 켜지 않은 메뉴입니다. 원장님이 메뉴를 켜면 위에 나타납니다.", { timeout: 20_000 });
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'yonsei'`);
  await p2.close();
});

test("학생 입력 + 입시 열람: 카드는 보이되 [입시 등록] 단추 대신 안내 · 휴대폰 너비에서 카드가 넘치지 않음", async ({ page }) => {
  await open(page, "freg-ev@test.kr", `/#/yonsei/students/${S.c}`, 390);
  await expect(card(page)).toContainText("외고·국제고 입시에 등록되지 않았습니다.");
  await expect(card(page).getByRole("button", { name: /입시 등록/ })).toHaveCount(0);
  await expect(card(page)).toContainText("입시 등록은 학생 관리 권한, 또는 학생 입력과 입시 입력 권한이 함께 있어야 합니다.");
  const over = await card(page).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(over, "카드 가로 넘침 없음").toBeLessThanOrEqual(1);
  await shot(page, "입력권한_카드_390");
});

test("저장 중 창을 닫은 뒤 실패하면 알림으로 알림(#220 검수 1)", async ({ page }) => {
  await open(page, "owner@test.kr", `/#/yonsei/students/${S.c}`);
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "studentBulkSave") return r.continue();
    await new Promise((x) => setTimeout(x, 1500));
    await r.fulfill({ json: { ok: true, results: [{ key: "0", result: "failed", message: "가상 실패 까닭" }] } });
  });
  await card(page).getByRole("button", { name: "입시 등록" }).click();
  const dlg = page.getByRole("dialog", { name: "입시 등록" });
  await dlg.getByRole("button", { name: "입시 등록" }).click();
  await expect(dlg.getByRole("button", { name: "등록 중…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "닫을까요?" }).locator("button.pri", { hasText: "닫기" }).click(); // 창 머리 ✕ 도 이름이 '닫기'
  await expect(dlg).toHaveCount(0);
  await expect(page.getByText("등록 — 가상 실패 까닭")).toBeVisible({ timeout: 10_000 });
  await page.unroute(API);
});

test("보관한 학생: [입시 등록]·[다시 관리] 대신 한 줄 · 서버도 새 등록·다시 관리 거절(여러 명 등록 창 길도) · 끝냄은 받음(#220 검수 5)", async ({ page, request }) => {
  // 을: 관리 중 → 보관해도 [끝냄]은 됨 → 끝낸 뒤 [다시 관리] 없음 · 서버 거절
  const regB = ((await call(request, "studentGet", { id: S.b })).adm_regs as J[])[0];
  await call(request, "studentArchive", { id: S.b, archived: true });
  await call(request, "studentTrackSave", { student_id: S.b, school_year: Number(AY), status: "done", ver: regB.ver });
  await expect(call(request, "studentTrackSave", { student_id: S.b, school_year: Number(AY), status: "active", ver: Number(regB.ver) + 1 })).rejects.toThrow("명단에서 뺀 학생입니다.");
  // 병: 등록 없음 → 보관 → 한 명 길·여러 명 길 모두 거절
  await call(request, "studentArchive", { id: S.c, archived: true });
  await expect(call(request, "studentTrackSave", { student_id: S.c, school_year: Number(AY) })).rejects.toThrow("명단에서 뺀 학생입니다.");
  const bulk = await call(request, "studentBulkSave", { rows: [{ key: "0", existing_id: S.c, name: "가상카드병" }], sci: true, school_year: Number(AY) });
  expect((bulk.results as J[])[0]).toMatchObject({ result: "failed", message: expect.stringContaining("명단에서 뺀 학생입니다.") });
  await open(page, "owner@test.kr", `/#/yonsei/students/${S.c}`);
  await expect(card(page)).toContainText("명단에서 뺀 학생입니다. 명단에 다시 넣으면 입시에 등록할 수 있습니다.");
  await expect(card(page).getByRole("button", { name: /입시 등록/ })).toHaveCount(0);
  await page.goto(`/#/yonsei/students/${S.b}`);
  await expect(card(page)).toContainText("끝냄", { timeout: 15_000 });
  await expect(card(page).getByRole("button", { name: "다시 관리" })).toHaveCount(0);
  await shot(page, "보관학생_카드_1440");
});
