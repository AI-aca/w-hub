// 대조표 118·142 한 창 등록(원본 입시 화면의 '등록 완료' — 학생 한 명을 지원학교·참고용과 함께 한 번에): 입시 메뉴 왼쪽 위 [+ 학생 등록] 창의 [한 명] 탭.
//   입시 등록을 켜면 입시 정보 칸이 보이고(A = 영재학교·과학고 지원학교·참고용, B = 지원학교·담당·학급·참고용), 등록하면
//   입시 목록 · [입시 정보] 창 · 연락처·담당 표에 그대로 나온다. 서버는 입시 정보 창과 같은 규칙(lib/admission_info.ts, 서버 시험 admission_reginfo_test).
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 adm_reg/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { expectBad, loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_reg`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const SCH_A = "가상등록과고", GIF_A = "가상등록영재", SCH_B = "가상등록외고";
/** 입시 학년도(가상): 고르기(올해 학년도 ~ 3년 뒤, 117 2절 표 20)에 늘 있는 값 = 올해 학년도(3월 기준, 한국 시간) + 2 */
const AY = (() => { const p = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date()); const y = Number(p.find((x) => x.type === "year")!.value); return String((Number(p.find((x) => x.type === "month")!.value) >= 3 ? y : y - 1) + 2); })();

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
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg.getByLabel("1번째 줄 이름")).toBeVisible();
  return reg;
}
/** 입시 목록에서 그 학생의 등록 줄(서버 값) */
async function admRow(rq: APIRequestContext, ws: string, name: string): Promise<J> {
  const rows = (await call(rq, "admList", { school_year: Number(AY) }, ws)).rows as J[];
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
  // 학생 입력 + 입시 열람(입시 등록 못 함) · 입시 권한이 한 센터뿐 · 작업공간 B 학생 관리 + 입시 입력(입시 영역을 끈 때 보기)
  const cens = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).filter((c) => c.workspace_id === "weiz").map((c) => c.id);
  expect(cens.length, "작업공간 A 의 센터 둘 이상(센터 범위 시험)").toBeGreaterThanOrEqual(2);
  S.c1 = String(cens[0]); S.c2 = String(cens[1]);
  await call(request, "userSave", { email: "reg-ed@test.kr", status: "approved", memberships: [
    { workspace_id: "weiz", area: "students", role: "editor", center_ids: null }, { workspace_id: "weiz", area: "admission", role: "viewer", center_ids: null }] });
  await call(request, "userSave", { email: "reg-c1@test.kr", status: "approved", memberships: [
    { workspace_id: "weiz", area: "students", role: "admin", center_ids: null }, { workspace_id: "weiz", area: "admission", role: "editor", center_ids: [cens[0]] }] });
  await call(request, "userSave", { email: "reg-b@test.kr", status: "approved", memberships: [
    { workspace_id: "yonsei", area: "students", role: "admin", center_ids: null }, { workspace_id: "yonsei", area: "admission", role: "editor", center_ids: null }] });
});

test("118 작업공간 A: [한 명] 탭에서 입시 등록 + 지원학교·참고용 + 연락처를 한 번에 → 입시 목록·[입시 정보] 창·연락처에 그대로", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/weiz/essay");
  const reg = await regOpen(page);
  await expect(reg.getByLabel("영재학교·과학고 입시 등록까지 함께")).toBeChecked();
  await reg.getByLabel("입시 학년도").selectOption(AY);
  const box = reg.getByRole("group", { name: "지원학교 · 담당" });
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
  await page.getByRole("button", { name: "가상등록갑 지원학교 · 담당 고치기" }).click();
  const info = page.getByRole("dialog", { name: "지원학교 · 담당" });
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

test("학년을 고르면 입시 학년도가 따라 바뀜(중3 = 다음 학년도) · 학년도를 손으로 고친 뒤에는 그대로 · 여러 명 탭은 학년이 모두 같을 때만", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/yonsei/essay");
  const reg = await regOpen(page), yr = reg.getByLabel("입시 학년도"), g = (n: number) => reg.getByLabel(`${n}번째 줄 학년`), GY = Number(AY) - 2;
  const first = await yr.inputValue();
  for (const [v, y] of [["m2", 2], ["m1", 3], ["m3", 1]] as const) { await g(1).selectOption(v); await expect(yr, `${v} 학년도`).toHaveValue(String(GY + y)); }
  await g(1).selectOption(""); await expect(yr, "학년을 비우면 처음 값").toHaveValue(first);
  await g(1).selectOption("m2"); await shot(page, "B_학년따라_학년도");
  await yr.selectOption(String(GY + 3)); await g(1).selectOption("m3");
  await expect(yr, "손으로 고친 뒤에는 그대로").toHaveValue(String(GY + 3));
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await g(1).selectOption("m1"); await expect(yr).toHaveValue(String(GY + 3));
  await g(2).selectOption("m2"); await expect(yr, "학년이 섞이면 처음 값").toHaveValue(first);
  await g(1).selectOption("m2"); await expect(yr).toHaveValue(String(GY + 2));
});

test("118 입시 칸은 [한 명] 탭 · 입시 등록을 켰을 때만(끄면 숨고, 여러 명 탭엔 없음) · 입시 입력 권한이 없으면 칸 대신 안내", async ({ page }) => {
  test.setTimeout(60_000); // 두 번째 창(다른 계정 로그인)까지 — 여럿을 함께 돌리면 30초를 넘김
  await open(page, "owner@test.kr", "/#/weiz/essay");
  const reg = await regOpen(page);
  const box = reg.getByRole("group", { name: "지원학교 · 담당" });
  await expect(box).toBeVisible();
  await reg.getByLabel("영재학교·과학고 입시 등록까지 함께").uncheck();
  await expect(box).toHaveCount(0);
  await reg.getByLabel("영재학교·과학고 입시 등록까지 함께").check();
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await expect(reg.getByLabel("3번째 줄 이름")).toBeVisible();
  await expect(reg.getByRole("group", { name: "지원학교 · 담당" }), "여러 명 탭엔 입시 칸 없음").toHaveCount(0);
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
  const box2 = reg2.getByRole("group", { name: "지원학교 · 담당" });
  await expect(box2).toContainText("지원학교 · 담당을 넣으려면 입시 입력 권한이 필요합니다.");
  await expect(box2, "넣을 수 없는 계정에는 '비워도 됩니다' 안내 없음").not.toContainText("비워도 됩니다");
  await expect(box2.getByRole("textbox")).toHaveCount(0);
  await shot(p2, "A_입시열람_안내_1440");
  await p2.close();
});

test("142 작업공간 B: 외고·국제고 입시 등록(구분 고르기 없음) + 지원학교(고르기)·담당·학급·참고용 → 입시 목록·[연락처] 표·[입시 정보] 창에 그대로", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/yonsei/essay");
  const reg = await regOpen(page);
  await expect(reg.getByLabel("외고·국제고 입시 등록까지 함께")).toBeChecked();
  await expect(reg.getByRole("combobox", { name: "입시 구분" }), "B 는 입시 관리 하나뿐").toHaveCount(0);
  await reg.getByLabel("입시 학년도").selectOption(AY);
  const box = reg.getByRole("group", { name: "지원학교 · 담당" });
  await expect(box.getByLabel("지원학교").locator("option")).toHaveText(["미정(아직 정하지 않음)", SCH_B]);
  await reg.getByLabel("1번째 줄 이름").fill("가상등록을");
  await reg.getByLabel("1번째 줄 학교").fill("가상중학교");
  await box.getByLabel("지원학교").selectOption(SCH_B);
  await box.getByLabel("담당 선생님").fill("가상담당을");
  await box.getByLabel("학급").selectOption("B반");
  // 켤 때 먼저 묻는다(작업공간 B — 옛 사이트와 같음): 취소하면 체크가 풀리고, 다시 켜서 표시하면 남음
  const refAsk = page.getByRole("dialog", { name: "참고용 학생으로 표시" });
  await box.getByLabel("참고용 학생").click();
  await expect(refAsk).toContainText("쓰지 않습니다");
  await refAsk.getByRole("button", { name: "취소" }).click();
  await expect(box.getByLabel("참고용 학생")).not.toBeChecked();
  await box.getByLabel("참고용 학생").click();
  await refAsk.getByRole("button", { name: "참고용으로 표시" }).click();
  await expect(box.getByLabel("참고용 학생")).toBeChecked();
  await reg.getByLabel("학부모 연락처").fill("010-0000-1422");
  await shot(page, "B_한명_입시정보_1440");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page, "가상등록을")).toHaveCount(1, { timeout: 15_000 });
  // 지원·합격 › [연락처·담당] 표(항목 167)
  await page.goto("/#/yonsei/apply");
  await page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: "연락처" }).click();
  await expect(row(page, "가상등록을")).toHaveCount(1);
  await expect(await cell(page, "가상등록을", "학급")).toHaveText("B반");
  await expect(await cell(page, "가상등록을", "지원학교")).toHaveText(SCH_B);
  await expect(await cell(page, "가상등록을", "담당 선생님")).toHaveText("가상담당을");
  await expect(await cell(page, "가상등록을", "학부모 연락처")).toHaveText("010-0000-1422");
  await shot(page, "B_연락처담당_1440");
  // [입시 정보] 창
  await page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: "지원 결과" }).click();
  await page.getByRole("button", { name: "가상등록을 지원학교 · 담당 고치기" }).click();
  const info = page.getByRole("dialog", { name: "지원학교 · 담당" });
  await expect(info.getByLabel("지원학교")).toHaveValue(SCH_B);
  await expect(info.getByLabel("담당 선생님")).toHaveValue("가상담당을");
  await expect(info.getByLabel("학급")).toHaveValue("B반");
  await expect(info.getByRole("checkbox")).toBeChecked();
  const r = await admRow(request, "yonsei", "가상등록을");
  expect(r.is_reference).toBe(true);
});

// ── #207 검수 고침 시험 ─────────────────────────────────────────────────────────
test("검수 1: 고른 값은 입시 등록을 껐다 켜거나 탭을 오가도 화면 = 보내는 값(B 지원학교·학급) → 등록하면 그 값", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/yonsei/essay");
  const reg = await regOpen(page);
  await reg.getByLabel("입시 학년도").selectOption(AY);
  await reg.getByLabel("1번째 줄 이름").fill("가상등록병");
  const box = reg.getByRole("group", { name: "지원학교 · 담당" });
  await box.getByLabel("지원학교").selectOption(SCH_B);
  await box.getByLabel("학급").selectOption("C반");
  const sci = reg.getByLabel("외고·국제고 입시 등록까지 함께");
  await sci.uncheck();
  await sci.check();
  await expect(box.getByLabel("지원학교")).toHaveValue(SCH_B);
  await expect(box.getByLabel("학급")).toHaveValue("C반");
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await reg.getByRole("tab", { name: "한 명" }).click();
  await expect(box.getByLabel("지원학교")).toHaveValue(SCH_B);
  await expect(box.getByLabel("학급")).toHaveValue("C반");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0, { timeout: 15_000 });
  const r = await admRow(request, "yonsei", "가상등록병");
  expect([r.target_school, r.class_group]).toEqual([SCH_B, "C반"]);
});

test("검수 2: 입시 영역이 꺼진 작업공간에서는(원장 아닌 계정) 입시 등록 칸·입시 정보 칸이 없음 · 원장은 그대로", async ({ page }) => {
  sql(`update core.workspace_areas set ready = false where area = 'admission' and workspace_id = 'yonsei'`);
  try {
    await open(page, "reg-b@test.kr", "/#/yonsei/students");
    await page.getByRole("button", { name: "+ 학생 등록" }).click();
    const reg = page.getByRole("dialog", { name: "학생 등록" });
    await expect(reg.getByLabel("1번째 줄 이름")).toBeVisible();
    await expect(reg.getByLabel("외고·국제고 입시 등록까지 함께")).toHaveCount(0);
    await expect(reg.getByRole("group", { name: "지원학교 · 담당" })).toHaveCount(0);
  } finally { sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'yonsei'`); }
});

test("검수 3·8: 입시 권한이 한 센터뿐이면 그 밖 센터를 고를 때 칸 대신 안내 · 그 센터로 돌리면 칸 · 학생 입력만이면 입시 등록 못 켬", async ({ page }) => {
  test.setTimeout(60_000); // 두 계정 로그인
  await open(page, "reg-c1@test.kr", "/#/weiz/students");
  await page.getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await reg.getByLabel("영재학교·과학고 입시 등록까지 함께").check();
  const box = reg.getByRole("group", { name: "지원학교 · 담당" });
  await reg.getByLabel("센터", { exact: true }).selectOption(S.c2);
  await expect(box).toContainText("이 센터 학생의 지원학교 · 담당을 넣으려면 그 센터 입시 권한이 필요합니다.");
  await expect(box.getByRole("textbox")).toHaveCount(0);
  await reg.getByLabel("센터", { exact: true }).selectOption(S.c1);
  await expect(box.getByLabel("과학고 지원학교")).toBeVisible();
  // 학생 입력 + 입시 열람: 입시 등록 칸이 잠겨 있고 입시 정보 칸 없음
  const p2 = await page.context().browser()!.newPage();
  await open(p2, "reg-ed@test.kr", "/#/weiz/essay");
  await p2.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg2 = p2.getByRole("dialog", { name: "학생 등록" });
  await expect(reg2.getByLabel("영재학교·과학고 입시 등록까지 함께")).toBeDisabled();
  await expect(reg2.getByLabel("영재학교·과학고 입시 등록까지 함께")).not.toBeChecked();
  await expect(reg2.getByRole("group", { name: "지원학교 · 담당" })).toHaveCount(0);
  await p2.close();
});

test("검수 6·8: 서버가 줄을 실패시키면(이미 그 학년도에 등록된 학생 + 입시 칸) 사유가 [등록] 가까이와 입시 정보 상자 안에 · 창은 열린 채", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/weiz/essay");
  const reg = await regOpen(page);
  await reg.getByLabel("입시 학년도").selectOption(AY);
  await reg.getByLabel("1번째 줄 이름").fill("가상등록갑");
  await reg.getByLabel("1번째 줄 학교").fill("가상중학교");
  await reg.getByRole("group", { name: "지원학교 · 담당" }).getByLabel("과학고 지원학교").fill("가상다른과고");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await reg.getByRole("radio", { name: /이미 있는 학생으로/ }).check();
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  const why = `이미 입시 ${AY}학년도에 등록되어 있어`;
  await expect(reg.getByRole("group", { name: "지원학교 · 담당" }).getByRole("alert")).toContainText(why);
  // [등록] 단추 가까이(창 아래 오류 자리) — 줄 아래 메모 밑에는 따로 두지 않음
  const note = reg.locator("[role=status]").filter({ hasText: why });
  await expect(note).toHaveCount(1);
  const noteY = (await note.boundingBox())!.y, memoY = (await reg.getByLabel("메모").boundingBox())!.y;
  expect(noteY > memoY, "사유는 메모 아래(창 아래 오류 자리)").toBe(true);
  await shot(page, "A_서버실패_사유_1440");
  // 까닭이 한 칸 때문이면(글이 그 칸 이름으로 시작) 그 칸에 빨간 바깥선 — 칸의 글자 수 제한 때문에 화면으로는 못 만들어 서버 답을 바꿔 본다
  await page.route((u) => u.href === API, async (r) => {
    if (!String(r.request().postData() ?? "").includes('"studentBulkSave"')) return r.fallback();
    const res = await r.fetch(), j = await res.json();
    await r.fulfill({ response: res, json: JSON.parse(JSON.stringify(j).replace(/이 학생은 이미 입시[^"]*/, "지원학교는 60자까지입니다. 줄여서 다시 등록하세요.")) });
  });
  await reg.getByRole("button", { name: "등록", exact: true }).click(); // 실패한 줄은 같은 학생 고르기부터 다시
  await reg.getByRole("radio", { name: /이미 있는 학생으로/ }).check();
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expectBad(reg.getByLabel("과학고 지원학교"));
  await page.unroute((u) => u.href === API);
});

test("검수 7·A·B: 입시 등록을 끈 채 숨은 입시 칸은 닫을 때 묻지 않음 · 지원학교 목록 칸의 Enter 는 등록하지 않음 · 생기부 진단만은 입시 칸 없음", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/weiz/essay");
  let reg = await regOpen(page);
  const box = reg.getByRole("group", { name: "지원학교 · 담당" });
  // A: 과학고 지원학교 칸에서 Enter → 등록하지 않음(이름도 있음)
  await reg.getByLabel("1번째 줄 이름").fill("가상엔터");
  await box.getByLabel("과학고 지원학교").fill(SCH_A);
  await box.getByLabel("과학고 지원학교").press("Enter");
  await page.waitForTimeout(800);
  await expect(reg).toBeVisible();
  expect(((await call(request, "studentList")).rows as J[]).filter((x) => x.name === "가상엔터").length, "Enter 로 등록되지 않음").toBe(0);
  // B: 생기부 진단만 → 입시 칸 없음, 입시 관리로 돌리면 다시
  await reg.getByRole("combobox", { name: "입시 구분" }).selectOption("record");
  await expect(box).toHaveCount(0);
  await reg.getByRole("combobox", { name: "입시 구분" }).selectOption("manage");
  await expect(box.getByLabel("과학고 지원학교")).toHaveValue(SCH_A);
  // 7: 이름을 지우고 입시 등록을 끄면(입시 칸만 남음, 숨음) 닫을 때 묻지 않음
  await reg.getByLabel("1번째 줄 이름").fill("");
  await reg.getByLabel("영재학교·과학고 입시 등록까지 함께").uncheck();
  await reg.locator(".df").getByRole("button", { name: "취소" }).click();
  await expect(page.getByRole("dialog", { name: "닫을까요?" })).toHaveCount(0);
  await expect(reg).toHaveCount(0);
  reg = await regOpen(page);
  await expect(reg.getByRole("group", { name: "지원학교 · 담당" })).toBeVisible();
});

test("검수 5·8: 작업공간 B — 입시 메뉴의 [여러 명] 탭은 입시 등록이 켜진 채 시작해 입시 목록에 나옴 · [학생] 메뉴에서 열면 꺼진 채 시작 · 390px 한 명 탭", async ({ page, request }) => {
  await open(page, "owner@test.kr", "/#/yonsei/essay");
  const reg = await regOpen(page);
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await expect(reg.getByLabel("외고·국제고 입시 등록까지 함께")).toBeChecked();
  await expect(reg.getByRole("group", { name: "지원학교 · 담당" })).toHaveCount(0);
  await reg.getByLabel("입시 학년도").selectOption(AY);
  await reg.getByLabel("1번째 줄 이름").fill("가상여럿갑");
  await reg.getByLabel("2번째 줄 이름").fill("가상여럿을");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0, { timeout: 15_000 });
  for (const n of ["가상여럿갑", "가상여럿을"]) await admRow(request, "yonsei", n);
  // [학생] 메뉴에서 열면 입시 등록은 꺼진 채
  await page.goto("/#/yonsei/students");
  await page.getByRole("button", { name: "+ 학생 등록" }).click();
  const reg2 = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg2.getByLabel("외고·국제고 입시 등록까지 함께")).not.toBeChecked();
  await expect(reg2.getByRole("group", { name: "지원학교 · 담당" })).toHaveCount(0);
  await reg2.locator(".df").getByRole("button", { name: "취소" }).click();
  // 390px: 입시 정보 칸이 창 안에서 옆으로 넘치지 않음(입시 메뉴에서 연 창을 좁힘)
  await page.goto("/#/yonsei/essay");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const reg3 = await regOpen(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(reg3.getByRole("group", { name: "지원학교 · 담당" }).getByLabel("담당 선생님")).toBeVisible();
  const over = await page.evaluate(() => { const d = document.querySelector("dialog.stu-reg"); return d ? d.scrollWidth - d.clientWidth : -1; });
  expect(over, "창이 옆으로 넘치지 않음").toBeLessThanOrEqual(0);
  await shot(page, "B_한명_390");
});

test("1월에 여는 등록 창: 학년을 모르면 입시 학년도 처음 값이 달력 연도 + 1 · 학년을 고르면 그 학년의 학년도(3월 전이라 앞 해 학년)", async ({ page }) => {
  const Y = Number(AY) - 2; // 올해 학년도(3월 기준). 화면 시계만 그다음 해 1월 15일로(서버 자료는 그대로)
  await open(page, "owner@test.kr", "/#/weiz/essay");
  await page.clock.setFixedTime(new Date(`${Y + 1}-01-15T10:00:00+09:00`));
  const reg = await regOpen(page), yr = reg.getByLabel("입시 학년도");
  await expect(yr, "학년을 모름: 1월 1일에 넘어감").toHaveValue(String(Y + 2));
  await prPhoto(page, 883, "register-january", 1707);
  await reg.getByLabel("1번째 줄 학년").selectOption("m3");
  await expect(yr, "1월의 중3 = 그해 입시").toHaveValue(String(Y + 1));
  await reg.getByLabel("1번째 줄 학년").selectOption("m2");
  await expect(yr, "1월의 중2 = 다음 해 입시").toHaveValue(String(Y + 2));
});
