// 사이트 전체 훑기(항목 117 2절 표) PR 2 — 같은 값을 넣는 칸의 꼴 맞추기. 화면에서 확인하는 것:
//   20 입시 학년도 = 고르기(올해 학년도 ~ 3년 뒤 + 이미 있는 학년도) — 학생 정보 › 입시 등록 창 · 학생 등록 창(입시 등록까지)
//   30 입시 등록 창의 처음 값 = 학생 학년으로(중3 → 다음 학년도 입시, 중1 → 3년 뒤, 학년 모름 → 다음 학년도)
//   22 연락처 = 전화 칸(type=tel) + 예시 글 — 학생 등록 · 정보 고치기
//   21 실제 면접일 = 날짜 칸 — admission_yonsei.spec(모의면접 일정)이 확인
// 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "weiz";
const I: J = {};
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/site_fields`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
/** 올해 학년도(3월 기준, 한국 시간 — web/src/shared/core/grade.ts 와 같은 셈) */
const GY = (() => { const p = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date()); const y = Number(p.find((x) => x.type === "year")!.value); return Number(p.find((x) => x.type === "month")!.value) >= 3 ? y : y - 1; })();
/** 학년을 모를 때 = 달력 해 + 1(1월에 넘어감 — grade.ts nextAdmYear). 1 ~ 2월에는 GY + 2 와 같다 */
const NEXT = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date())) + 1;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: I.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const open = async (page: Page, path: string) => { await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr"); await page.goto(path); };
const calm = (page: Page) => expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });

test("준비: 중3 · 중1 · 학년 모름 학생(가상)", async ({ request }) => {
  I.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area = 'admission'`);
  const c = ((await call(request, "me")).centers as J[]).filter((x) => x.workspace_id === WS)[0].id;
  I.m3 = (await call(request, "studentSave", { name: "칸모양삼", center_id: c, school_name: "가상중", entry_year: GY - 2 })).id;
  I.m1 = (await call(request, "studentSave", { name: "칸모양일", center_id: c, school_name: "가상중", entry_year: GY })).id;
  I.none = (await call(request, "studentSave", { name: "칸모양모름", center_id: c, school_name: "가상중" })).id;
});

/** 처음이면 로그인, 이미 로그인한 쪽이면 주소만 옮김(같은 시험 안에서 학생을 바꿀 때) */
const regDialog = async (page: Page, sid: string, again = false) => {
  if (again) await page.goto(`/#/${WS}/students/${sid}`); else await open(page, `/#/${WS}/students/${sid}`);
  await calm(page);
  await page.getByLabel("학생 구분").getByRole("button", { name: "입시 등록", exact: true }).click();
  return page.getByRole("dialog", { name: "입시 등록" });
};

test("20·30 입시 등록 창: 학년도는 고르기, 처음 값은 학생 학년으로(중3 → 다음 학년도 · 중1 → 3년 뒤 · 모름 → 다음 학년도)", async ({ page }) => {
  let d = await regDialog(page, I.m3);
  const yr = d.getByLabel("영재학교·과학고 입시 학년도");
  await expect(yr).toHaveJSProperty("tagName", "SELECT");
  await expect(yr).toHaveValue(String(GY + 1));
  expect(await yr.locator("option").allInnerTexts()).toEqual([0, 1, 2, 3].map((i) => `${GY + i}학년도`));
  await shot(page, "01_입시등록창_중3");
  await d.getByRole("button", { name: "입시 등록", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByLabel("학생 구분")).toContainText(`입시 ${GY + 1}학년도`);
  d = await regDialog(page, I.m1, true);
  await expect(d.getByLabel("영재학교·과학고 입시 학년도")).toHaveValue(String(GY + 3));
  d = await regDialog(page, I.none, true);
  await expect(d.getByLabel("영재학교·과학고 입시 학년도")).toHaveValue(String(NEXT));
});

test("20·22 학생 등록 창: 입시 학년도 고르기 · 연락처는 전화 칸 + 예시 글", async ({ page }) => {
  await open(page, `/#/${WS}/students`);
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  for (const n of ["학생 연락처", "학부모 연락처"]) {
    await expect(reg.getByLabel(n)).toHaveAttribute("type", "tel");
    await expect(reg.getByLabel(n)).toHaveAttribute("placeholder", "010-0000-0000");
  }
  await reg.getByText("영재학교·과학고 입시 등록까지 함께").click();
  await expect(reg.getByLabel("입시 학년도", { exact: true })).toHaveJSProperty("tagName", "SELECT");
  await shot(page, "02_학생등록창_연락처_학년도");
});

test("22 정보 고치기 창: 연락처는 전화 칸 + 예시 글", async ({ page }) => {
  await open(page, `/#/${WS}/students/${I.none}`);
  await page.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
  const d = page.getByRole("dialog", { name: "학생 정보 고치기" });
  for (const n of ["student_phone", "parent_phone"]) {
    await expect(d.locator(`input[name="${n}"]`)).toHaveAttribute("type", "tel");
    await expect(d.locator(`input[name="${n}"]`)).toHaveAttribute("placeholder", "010-0000-0000");
  }
});

test("20 범위 밖 학년도(2020)는 [입시 정보] 창 고르기에 남고, 다른 칸만 고쳐 저장해도 학년도는 그대로", async ({ page, request }) => {
  await call(request, "studentTrackSave", { student_id: I.m1, school_year: 2020, status: "active" });
  await open(page, `/#/${WS}/apply`);
  await calm(page);
  await page.getByRole("combobox", { name: "입시 학년도", exact: true }).selectOption("");
  await page.getByRole("button", { name: "칸모양일 지원학교 · 담당 고치기" }).click();
  const d = page.getByRole("dialog", { name: "지원학교 · 담당" });
  const yr = d.getByLabel("입시 학년도");
  await expect(yr).toHaveValue("2020");
  expect(await yr.locator("option").allInnerTexts()).toContain("2020학년도");
  await d.getByLabel("과학고 지원학교").fill("가상범위과고");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0, { timeout: 15_000 });
  const regs = ((await call(request, "studentGet", { id: I.m1 })).tracks as J).sci_regs as J[];
  expect(regs.map((g) => g.school_year)).toEqual([2020]);
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area = 'admission'`);
});
