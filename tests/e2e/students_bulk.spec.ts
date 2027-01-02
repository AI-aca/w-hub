// 학생 › 학생 등록 › 여러 명(원본 생기부분석 viewNew '학생 등록(여러 명)') 화면 시험.
//   처음 3줄 · [+ 5줄] · 줄 ✕ · 줄마다 결과(저장된 줄은 빠지고, 이름 비어 있음·같은 학생으로 보임은 남아 사유가 보임) · 한 줄 실패해도 나머지 저장 ·
//   같은 학생은 사람이 고름(이미 있는 학생으로 / 동명이인으로 새로 / 빼기) · '영재학교·과학고 입시 등록까지 함께'(관리만) · 입력 권한 · 입시 화면에서 가는 길 · 390px.
// 자료는 모두 지어낸 가상 자료(가상 이름·가상 학교). 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 students_bulk/.
import { execFileSync } from "node:child_process";
import { testDb } from "./test_db";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/students_bulk`;
const shot = async (page: Page, name: string, full = false) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const Y = calYear;
/** 학년 해(3월부터 — web/src/shared/core/grade.ts gradeYear 와 같은 셈). 1~2월에는 Y − 1 */
const GY = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", month: "numeric" }).format(new Date())) >= 3 ? Y : Y - 1;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const form = (page: Page) => page.getByLabel("여러 명 등록");
/** [등록]·[취소]는 창 아래 줄(.df — 줄이 늘어도 늘 보임, #199 검수 7) */
const regBtn = (page: Page) => page.getByRole("dialog", { name: "학생 등록" }).locator(".df").getByRole("button", { name: "등록", exact: true });
const row = (page: Page, i: number, what: string) => form(page).getByLabel(`${i}번째 줄 ${what}`, { exact: true });
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
const P: J = {};
/** 명부(서버 studentList — 관리 토큰)에서 그 이름의 학생들 */
async function people(rq: APIRequestContext, name: string, ws = "weiz"): Promise<J[]> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action: "studentList", token: P.owner, ws } })).json();
  return (j.rows as J[]).filter((r) => r.name === name);
}
const count = async (rq: APIRequestContext, name: string, ws = "weiz") => (await people(rq, name, ws)).length;
const call1 = async (rq: APIRequestContext) => await (await rq.post(API, { headers: { origin: WEB }, data: { action: "me", token: P.owner } })).json() as J;
const centerName = (id: number) => (P.centers as J[]).find((c) => c.id === id)?.name;

test("준비: 입력 계정(학생 입력만)·입시 영역 켜기(시험 DB 만)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  const owner = P.owner = await token(request, "owner@test.kr", "원장");
  P.centers = ((await (await request.post(API, { headers: { origin: WEB }, data: { action: "me", token: owner } })).json()).centers as J[]).filter((c) => c.workspace_id === "weiz");
  for (const [email, name, role] of [["sb-ed@test.kr", "학생입력", "editor"], ["sb-vw@test.kr", "입시보기", "viewer"]]) {
    await token(request, email, name);
    const r = await request.post(API, { headers: { origin: WEB }, data: { action: "userSave", token: owner, email, status: "approved",
      memberships: [{ workspace_id: "weiz", area: "students", role: "editor", center_ids: null }, { workspace_id: "weiz", area: "admission", role, center_ids: null }] } });
    expect(r.status()).toBe(200);
  }
});

test("여러 명(관리): 3줄 → + 5줄 → 한 번에 등록 · 이름 비어 있음 줄만 남음 · 입시 등록까지 함께", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/weiz/students/new"); // 옛 등록 주소 = 목록 위 [학생 등록] 창(항목 117 — 뼈대 9절)
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg.getByRole("tab")).toHaveText(["한 명", "여러 명"]);
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await expect(form(page).getByRole("row")).toHaveCount(3);
  await form(page).getByRole("button", { name: "+ 5줄", exact: true }).click();
  await expect(form(page).getByRole("row")).toHaveCount(8);
  await row(page, 8, "삭제").click();
  await expect(form(page).getByRole("row")).toHaveCount(7);
  await form(page).getByLabel("모두 이 센터로").selectOption({ label: "송도" });
  await row(page, 1, "이름").fill("벌크가");
  await row(page, 1, "학교").fill("가상중학교");
  await row(page, 1, "학년").selectOption({ label: "중2" });
  await row(page, 2, "학교").fill("나무중"); // 이름 없음
  await row(page, 3, "이름").fill("벌크나");
  await row(page, 3, "센터").selectOption({ label: "청라" });
  await form(page).getByLabel("영재학교·과학고 입시 등록까지 함께").check();
  await form(page).getByLabel("입시 학년도").selectOption(String(Y + 2));
  // 실전특강·내신이 저절로 붙는다는 설명과 학년 → 중1 입학 연도 설명은 창에 늘 깔지 않고 사용 안내 s-add 로(항목 117 A3·A4)
  await expect(form(page)).not.toContainText("저절로 붙습니다");
  await expect(form(page)).not.toContainText("기준으로 '중1 입학 연도'를 정해 저장합니다");
  await clean(page, "여러 명 등록");
  await shot(page, "01_여러명_입력");
  await regBtn(page).click();
  await expect(form(page)).toContainText("2명을 등록했습니다. 표에 남은 1줄은 등록되지 않았습니다(줄 아래 사유 확인).");
  await expect(form(page).getByRole("row")).toHaveCount(1);
  await expect(form(page).getByRole("row")).toContainText("이름 비어 있음");
  await shot(page, "02_여러명_남은줄");
  const [ga] = await people(request, "벌크가"), [na] = await people(request, "벌크나");
  expect([ga.entry_year, ga.school_name, centerName(ga.center_id), centerName(na.center_id)]).toEqual([GY - 1, "가상중", "송도", "청라"]);
  // 입시 Y+2학년도 등록 → 연도 Y·Y+1 에 영재학교·과학고(설계 60번)
  expect([ga.years[String(Y)], na.years[String(Y + 1)]]).toEqual([["manage"], ["manage"]]);
  // 남은 줄에 이름을 넣고 다시 → 다 비면 명단으로
  await row(page, 1, "이름").fill("벌크다");
  await regBtn(page).click();
  await expect(page.locator("#toasts")).toContainText(`1명을 등록했습니다. (입시 ${Y + 2}학년도 등록까지)`);
  await expect(page).toHaveURL(/#\/weiz\/students(\?|$)/); // 고른 조건(?…)은 주소에 남는다
  expect(await count(request, "벌크다")).toBe(1);
});

test("같은 학생으로 보이는 줄: 저장하지 않고 고르게 — 이미 있는 학생으로 · 동명이인으로 새로 · 빼기", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/weiz/students/new/many");
  await form(page).getByLabel("모두 이 센터로").selectOption({ label: "송도" });
  await row(page, 1, "이름").fill("벌크가");
  await row(page, 1, "학교").fill("가상중");
  await row(page, 2, "이름").fill("벌크나");
  await row(page, 2, "센터").selectOption({ label: "청라" });
  await row(page, 3, "이름").fill("벌크다");
  await row(page, 3, "학교").fill("나무중학교"); // 앞 시험에서 학교 '나무중'으로 등록된 학생(학교 이름을 정리해 같은 학생으로 봄)
  await regBtn(page).click();
  await expect(form(page).getByText("같은 학생으로 보입니다:")).toHaveCount(3);
  await expect(form(page)).toContainText("등록한 학생이 없습니다. 표에 남은 3줄의 줄 아래 사유를 확인하세요.");
  await expect(form(page).getByRole("row").nth(0)).toContainText("같은 학생으로 보입니다: 벌크가 · 가상중 · 송도. 어떻게 할까요?");
  await shot(page, "03_같은학생_고르기");
  await regBtn(page).click();
  await expect(form(page)).toContainText("같은 학생으로 보이는 줄을 어떻게 할지 먼저 고르세요.");
  await form(page).getByRole("row").nth(0).getByLabel("이미 있는 학생으로(새로 만들지 않음)").check();
  await form(page).getByRole("row").nth(1).getByLabel("이름이 같은 다른 학생으로 새로(이름 뒤 번호 1)").check();
  await form(page).getByRole("row").nth(2).getByLabel("빼기").check();
  await regBtn(page).click();
  await expect(page.locator("#toasts")).toContainText("1명을 등록했습니다. 이미 있는 학생 벌크가를 골라 새로 만들지 않았습니다. 뺀 줄 1개는 등록하지 않았습니다."); // 새로 만든 학생과 고른 학생을 따로 센다
  expect([await count(request, "벌크가"), await count(request, "벌크나"), await count(request, "벌크다")]).toEqual([1, 2, 1]);
  expect((await people(request, "벌크나")).map((r) => r.name_no).sort()).toEqual([0, 1]);
});

test("학생 입력 + 입시 보기: 학생만 저장(입시 등록 켜기는 꺼져 있고 이유가 보임) · 입시 화면 왼쪽 위 [+ 학생 등록] 창의 '여러 명' 탭", async ({ page, request }) => {
  await open(page, "sb-vw@test.kr", "/#/weiz/record");
  // 항목 117: 입시 목록의 [학생 여러 명 등록] 링크 → 왼쪽 위 [+ 학생 등록] 창(한 명 / 여러 명 탭, 같은 칸)
  await page.getByRole("button", { name: "+ 학생 등록" }).click();
  await page.getByRole("dialog", { name: "학생 등록" }).getByRole("tab", { name: "여러 명" }).click();
  await expect(form(page).getByLabel("영재학교·과학고 입시 등록까지 함께")).toBeDisabled();
  await expect(form(page)).toContainText("입시 등록까지 하려면 입시 입력 권한이 필요합니다.");
  await row(page, 1, "이름").fill("벌크라");
  await form(page).getByLabel("모두 이 센터로").selectOption({ index: 2 }); // 기본 센터는 비어 있어 골라야 넣음(0 고르세요 · 1 센터 없음 · 2 첫 센터)
  await regBtn(page).click();
  await expect(page.locator("#toasts")).toContainText("1명을 등록했습니다.");
  expect(await count(request, "벌크라")).toBe(1);
});

test("학생 입력 + 입시 입력(관리 아님): 입시 메뉴의 [+ 학생 등록]에서 입시 등록이 켜진 채 열리고 등록하면 목록에 나옴 · 학생 화면에는 [입시 등록]만 있고 [끝냄] · [보관]은 없음(목록 19)", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await open(page, "sb-ed@test.kr", "/#/weiz/apply");
  await page.getByRole("button", { name: "+ 학생 등록" }).click();
  const d = page.getByRole("dialog", { name: "학생 등록" });
  await expect(d.getByLabel("영재학교·과학고 입시 등록까지 함께")).toBeChecked();
  await expect(d.getByLabel("영재학교·과학고 입시 등록까지 함께")).toBeEnabled();
  await d.getByLabel("1번째 줄 이름").fill("벌크선생");
  await d.getByLabel("입시 학년도").selectOption(await page.locator(".head").getByRole("combobox", { name: "입시 학년도" }).inputValue()); // 학년을 모르면 다음 학년도가 처음 값(보던 명단과 다를 수 있음) — 보던 명단에 넣기
  await d.evaluate((e) => Promise.all(e.getAnimations({ subtree: true }).map((a) => a.finished))); // 창이 다 열린 뒤
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/shots"}/adm_reg_teacher_1707.png` });
  await regBtn(page).click();
  await expect(page.locator("#toasts")).toContainText("등록까지)");
  await expect(page.locator(".content table.t tbody tr").filter({ hasText: "벌크선생" })).toHaveCount(1, { timeout: 20_000 }); // 등록 뒤 목록을 다시 받음
  await page.goto("/#/weiz/students");
  await page.locator(".content table.t tbody").getByText("벌크선생").first().click();
  await expect(page.getByRole("button", { name: "다른 학년도 입시 등록" })).toBeVisible();
  await expect(page.getByRole("button", { name: "끝냄", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "명단에서 빼기", exact: true })).toHaveCount(0);
  await expect(page.locator("main")).toContainText("여기서 입시를 끝내거나 다시 관리하려면 학생 관리 권한이 필요합니다. 입시 관리 권한이 있으면 지원·합격의 '지원학교 · 담당' 창에서 할 수 있습니다.");
});

test("좁은 화면(390px): 한 줄의 칸이 아래로 접히고 옆으로 넘치지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "owner@test.kr", "/#/weiz/students/new/many");
  await row(page, 1, "이름").fill("벌크마");
  await row(page, 1, "학교").fill("가상중학교");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "옆으로 넘치지 않음").toBe(true);
  await shot(page, "04_여러명_390", true);
});

// 검수 Tz4K 2-2 뒤: 그래도 물리면(다른 저장이 같은 학생 잠금을 거꾸로 쥠) 서버 오류 대신 쉬운 말이 화면에 보이고, 표의 줄은 그대로 남아 다시 누를 수 있음.
//   시험 쪽 연결이 둘째 이름 잠금을 쥐고, 화면의 등록이 첫째 이름을 잡은 뒤 둘째를 기다릴 때 시험 쪽이 첫째를 청함 → 먼저 기다린 등록 쪽이 끊김(시험 쪽은 늦게 알아채게).
for (const ws of ["weiz", "yonsei"]) {
  test(`작업공간 ${ws === "weiz" ? "A" : "B"} 물림(409): '다른 분이 같은 학생을 저장하는 중입니다'가 화면에 보이고 줄이 남음 · 다시 누르면 등록`, async ({ page, request }) => {
    const db = testDb(), c0 = ((await call1(request)).centers as J[]).find((c) => c.workspace_id === ws && c.active !== false && c.kind !== "past")!;
    try {
      await open(page, "owner@test.kr", `/#/${ws}/students/new/many`);
      if (ws === "weiz") await form(page).getByLabel("모두 이 센터로").selectOption({ label: c0.name }); // 작업공간 B 는 센터가 하나라 고르기가 없음
      await row(page, 1, "이름").fill("물림가");
      await row(page, 2, "이름").fill("물림나");
      const lk = (n: string) => `student-name|${ws}|${c0.id}|${n}`;
      await db.begin(async (t) => {
        await t`set local deadlock_timeout = '10s'`;
        await t`select pg_advisory_xact_lock(hashtext(${lk("물림나")}))`;
        const done = page.waitForResponse((r) => r.request().postData()?.includes("studentBulkSave") ?? false);
        await regBtn(page).click();
        await page.waitForTimeout(500);
        await t`select pg_advisory_xact_lock(hashtext(${lk("물림가")}))`;
        expect((await done).status()).toBe(409);
      });
      await expect(form(page)).toContainText("다른 분이 같은 학생을 저장하는 중입니다. 잠시 뒤 다시 눌러 주세요.");
      await expect(form(page).getByRole("row")).toHaveCount(3);
      await expect(row(page, 1, "이름")).toHaveValue("물림가");
      expect(await count(request, "물림가", ws)).toBe(0);
      await shot(page, `05_물림_409_${ws}`);
      await regBtn(page).click();
      await expect(page.locator("#toasts")).toContainText("2명을 등록했습니다.");
      expect([await count(request, "물림가", ws), await count(request, "물림나", ws)]).toEqual([1, 1]);
    } finally { await db.end(); }
  });
}

test("끝: 시험 DB 입시 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});
