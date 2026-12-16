// 대조표 118·142 한 창 등록(원본 입시 화면의 '등록 완료' — 학생 한 명을 지원학교·참고용과 함께 한 번에): 입시 메뉴 왼쪽 위 [+ 학생 등록] 창의 [한 명] 탭.
//   입시 등록을 켜면 입시 정보 칸이 보이고(A = 영재학교·과학고 지원학교·참고용, B = 지원학교·담당·학급·참고용), 등록하면
//   입시 목록 · [입시 정보] 창 · 연락처·담당 표에 그대로 나온다. 서버는 입시 정보 창과 같은 규칙(lib/admission_info.ts, 서버 시험 admission_reginfo_test).
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 adm_reg/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_reg`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const SCH_A = "가상등록과고", GIF_A = "가상등록영재", SCH_B = "가상등록외고";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz", tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, path: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
/** 표 머리 이름으로 그 학생 줄의 칸(모든 학년도를 보이면 앞에 학년도 칸이 더 붙어 자리로 세지 않음) */
async function cell(page: Page, name: string, head: string) {
  const heads = (await page.locator(".content table.t thead th").allInnerTexts()).map((t) => t.trim());
  const i = heads.indexOf(head);
  expect(i, `머리 ${head} (${heads.join(" · ")})`).toBeGreaterThanOrEqual(0);
  return row(page, name).locator("td").nth(i);
}
/** 입시 메뉴 왼쪽 위 [+ 학생 등록] → 창 */
async function regOpen(page: Page) {
  await page.locator(".side").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg.getByLabel("1번째 줄 이름")).toBeVisible();
  return reg;
}
/** 입시 목록에서 그 학생의 등록 줄(서버 값) */
async function admRow(rq: APIRequestContext, ws: string, name: string): Promise<J> {
  const rows = (await call(rq, "admList", { school_year: 2028 }, ws)).rows as J[];
  const r = rows.find((x) => String(x.name) === name);
  expect(r, `${name} 이 입시 목록에 있음`).toBeTruthy();
  return r!;
}

test("준비: 입시 영역 켜기(시험 DB 만)·지원학교 문항(두 작업공간)·입시 입력 권한이 없는 학생 관리 계정", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  for (const [ws, sch] of [["weiz", SCH_A], ["yonsei", SCH_B]]) {
    await call(request, "admEssaySchoolSave", { school_name: sch, school_year: null, include_spaces: true, questions: [{ label: "가상 동기", content: "가상 지원 동기를 쓰세요.", limit_chars: 300, details: [] }] }, ws);
  }
  await call(request, "userSave", { email: "reg-st@test.kr", status: "approved", memberships: [
    { workspace_id: "weiz", area: "students", role: "admin", center_ids: null }, { workspace_id: "weiz", area: "admission", role: "viewer", center_ids: null }] });
});

test("118 작업공간 A: [한 명] 탭에서 입시 등록 + 지원학교·참고용 + 연락처를 한 번에 → 입시 목록·[입시 정보] 창·연락처에 그대로", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/weiz/essay");
  const reg = await regOpen(page);
  await expect(reg.getByLabel("영재학교·과학고 입시 등록까지 함께")).toBeChecked();
  await reg.getByLabel("입시 학년도").fill("2028");
  const box = reg.getByRole("group", { name: "입시 정보" });
  await expect(box).toBeVisible();
  // 꼭 쓸 칸(이름·학교·학년) 아래 입시 정보, 그 아래 연락처(#199 의 칸)
  const nameY = (await reg.getByLabel("1번째 줄 이름").boundingBox())!.y, boxY = (await box.boundingBox())!.y, phoneY = (await reg.getByLabel("학생 연락처").boundingBox())!.y;
  expect(nameY < boxY && boxY < phoneY, "이름 < 입시 정보 < 연락처 차례").toBe(true);
  await reg.getByLabel("1번째 줄 이름").fill("가상등록갑");
  await reg.getByLabel("1번째 줄 학교").fill("가상중학교");
  await reg.getByLabel("1번째 줄 학년").selectOption("m3");
  await box.getByLabel("영재학교 지원학교").fill(GIF_A);
  await box.getByLabel("과학고 지원학교").fill(SCH_A);
  await reg.getByLabel("학생 연락처").fill("010-0000-1181");
  await reg.getByLabel("학부모 연락처").fill("010-0000-1182");
  await shot(page, "A_한명_입시정보_1440");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0, { timeout: 15_000 });
  // 입시 목록(자소서): 지원학교가 그대로
  await expect(row(page, "가상등록갑")).toHaveCount(1, { timeout: 15_000 });
  await expect(row(page, "가상등록갑")).toContainText(SCH_A);
  // 지원·합격 › [입시 정보] 창: 두 지원학교 · 참고용 꺼짐
  await page.goto("/#/weiz/apply");
  await page.getByRole("button", { name: "가상등록갑 입시 정보" }).click();
  const info = page.getByRole("dialog", { name: "입시 정보" });
  await expect(info.getByLabel("영재학교 지원학교")).toHaveValue(GIF_A);
  await expect(info.getByLabel("과학고 지원학교")).toHaveValue(SCH_A);
  await expect(info.getByRole("checkbox")).not.toBeChecked();
  await shot(page, "A_입시정보창_1440");
  // 서버 값: 입시 관리 등록 줄 하나 · 연락처
  const r = await admRow(request, "weiz", "가상등록갑");
  expect([r.target_school, r.gifted_school, r.is_reference]).toEqual([SCH_A, GIF_A, false]);
  const st = await call(request, "studentGet", { id: r.student_id });
  expect([(st.student as J).student_phone, (st.student as J).parent_phone]).toEqual(["010-0000-1181", "010-0000-1182"]);
});

test("118 입시 칸은 [한 명] 탭 · 입시 등록을 켰을 때만(끄면 숨고, 여러 명 탭엔 없음) · 입시 입력 권한이 없으면 칸 대신 안내", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/weiz/essay");
  const reg = await regOpen(page);
  const box = reg.getByRole("group", { name: "입시 정보" });
  await expect(box).toBeVisible();
  await reg.getByLabel("영재학교·과학고 입시 등록까지 함께").uncheck();
  await expect(box).toHaveCount(0);
  await reg.getByLabel("영재학교·과학고 입시 등록까지 함께").check();
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await expect(reg.getByLabel("3번째 줄 이름")).toBeVisible();
  await expect(reg.getByRole("group", { name: "입시 정보" }), "여러 명 탭엔 입시 칸 없음").toHaveCount(0);
  // 입시 칸만 쓴 채 닫으면 묻는다(쓴 것이 있음)
  await reg.getByRole("tab", { name: "한 명" }).click();
  await box.getByLabel("과학고 지원학교").fill("가상닫기과고");
  await reg.locator(".df").getByRole("button", { name: "취소" }).click();
  const ask = page.getByRole("dialog", { name: "닫을까요?" });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(box.getByLabel("과학고 지원학교"), "머무르면 쓴 칸 그대로").toHaveValue("가상닫기과고");
  // 학생 관리 권한은 있고 입시는 열람만: 입시 등록은 켤 수 있으나 입시 칸 대신 안내
  const p2 = await page.context().browser()!.newPage();
  await open(p2, "reg-st@test.kr", "/#/weiz/students");
  await p2.getByRole("button", { name: "+ 학생 등록" }).click();
  const reg2 = p2.getByRole("dialog", { name: "학생 등록" });
  await reg2.getByLabel("영재학교·과학고 입시 등록까지 함께").check();
  const box2 = reg2.getByRole("group", { name: "입시 정보" });
  await expect(box2).toContainText("입시 입력 권한이 있어야");
  await expect(box2.getByRole("textbox")).toHaveCount(0);
  await shot(p2, "A_입시열람_안내_1440");
  await p2.close();
});

test("142 작업공간 B: 외고·국제고 입시 등록(구분 고르기 없음) + 지원학교(고르기)·담당·학급·참고용 → 입시 목록·[연락처·담당] 표·[입시 정보] 창에 그대로", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/yonsei/essay");
  const reg = await regOpen(page);
  await expect(reg.getByLabel("외고·국제고 입시 등록까지 함께")).toBeChecked();
  await expect(reg.getByRole("combobox", { name: "입시 구분" }), "B 는 입시 관리 하나뿐").toHaveCount(0);
  await reg.getByLabel("입시 학년도").fill("2028");
  const box = reg.getByRole("group", { name: "입시 정보" });
  await expect(box.getByLabel("지원학교").locator("option")).toHaveText(["미정(아직 정하지 않음)", SCH_B]);
  await reg.getByLabel("1번째 줄 이름").fill("가상등록을");
  await reg.getByLabel("1번째 줄 학교").fill("가상중학교");
  await box.getByLabel("지원학교").selectOption(SCH_B);
  await box.getByLabel("담당 강사").fill("가상담당을");
  await box.getByLabel("학급").selectOption("B반");
  await box.getByLabel("참고용 학생").check();
  await reg.getByLabel("학부모 연락처").fill("010-0000-1422");
  await shot(page, "B_한명_입시정보_1440");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page, "가상등록을")).toHaveCount(1, { timeout: 15_000 });
  // 지원·합격 › [연락처·담당] 표(항목 167)
  await page.goto("/#/yonsei/apply");
  await page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: "연락처·담당" }).click();
  await expect(row(page, "가상등록을")).toHaveCount(1);
  await expect(await cell(page, "가상등록을", "학급")).toHaveText("B반");
  await expect(await cell(page, "가상등록을", "지원학교")).toHaveText(SCH_B);
  await expect(await cell(page, "가상등록을", "담당 강사")).toHaveText("가상담당을");
  await expect(await cell(page, "가상등록을", "학부모 연락처")).toHaveText("010-0000-1422");
  await shot(page, "B_연락처담당_1440");
  // [입시 정보] 창
  await page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: /합불/ }).click();
  await page.getByRole("button", { name: "가상등록을 입시 정보" }).click();
  const info = page.getByRole("dialog", { name: "입시 정보" });
  await expect(info.getByLabel("지원학교")).toHaveValue(SCH_B);
  await expect(info.getByLabel("담당 강사")).toHaveValue("가상담당을");
  await expect(info.getByLabel("학급")).toHaveValue("B반");
  await expect(info.getByRole("checkbox")).toBeChecked();
  const r = await admRow(request, "yonsei", "가상등록을");
  expect(r.is_reference).toBe(true);
});
