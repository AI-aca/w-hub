// 작업공간 B 내신(영어)을 선생님이 하는 일 순서로 화면에서 걷는다(총괄 task_b4d7ca819fd2 (다)) — 작업공간 A 와 다른 점만 본다.
//   성적 입력(새 줄 · 칸 자동 저장) → 새로 고침 → 성적 통계(평균 · 최고 · 최저 손 계산) → 우수자 명단(90점 이상 · 만점)
//   A 와 다른 점: 센터 고르기 없음(조건 줄) · 홈페이지 단추와 글 없음(우수자 명단 honor.ts · 사용 안내 help.ts = 작업공간 A 만).
// 자료는 모두 가상. 내신 영역은 이 시험 DB 에만 켜고 끝에 끈다. 사진은 작업공간 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { naesinYear } from "./naesin_year";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsb_naesin_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const WS = "yonsei", SCH = "가상내신중";
const year = naesinYear;
/** 가상 학생과 점수(중2) */
const STU: [string, string][] = [["가상내신갑", "95"], ["가상내신을", "88.5"], ["가상내신병", "100"]];

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_naesin' and workspace_id = '${WS}'`);
});
test.afterAll(() => {
  sql(`update core.workspace_areas set ready = false where area = 'scores_naesin'`);
});

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v as never); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`); clicks = 0; typed = 0; };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const nav = (page: Page) => page.getByRole("navigation", { name: "내신 화면" });
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.chip.wsname{font-size:0}.chip.wsname::after{font-size:12px;content:'작업공간 B'}" });
let n = 0;
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await maskWs(page);
  await page.mouse.move(1, 1);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}.png` });
}

test("준비: 선생님 계정(작업공간 B 내신 관리 · 학생 열람) · 영어 과목 · 가상 학교 · 가상 학생 셋(중2)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS)!.id as number;
  S.cid = String(cid);
  await token(request, "wn-adm@test.kr", "가상내신쌤");
  await call(request, "userSave", { email: "wn-adm@test.kr", status: "approved", memberships: [
    { workspace_id: WS, area: "scores_naesin", role: "admin", center_ids: null }, { workspace_id: WS, area: "students", role: "viewer", center_ids: null }] });
  await call(request, "naesinSubjectSave", { center_id: cid, name: "영어", layout: "english" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${WS}', ${cid}, '${SCH}', '중')`);
  for (const [nm] of STU) await call(request, "studentSave", { name: nm, center_id: cid, school_name: SCH, entry_year: year - 1 });
});

test("작업공간 B 내신(영어): 성적 입력 → 새로 고침 → 성적 통계 → 우수자 명단", async ({ browser }) => {
  test.setTimeout(300_000);
  const ctx = await browser.newContext({ baseURL: WEB, viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  await prepare(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, "wn-adm@test.kr", "가상내신쌤");
  await page.goto(`/#/${WS}/home`);
  await idle(page);

  // 1. 성적 입력: 위 메뉴 [내신] → 조건 줄(센터 고르기 없음) → 새 줄에 학교·학년·이름·점수
  await press(page.locator(".top .menu").getByRole("link", { name: "내신", exact: true }));
  await expect(page.getByLabel("학년도")).toBeVisible();
  await expect(page.locator(".main h1")).toHaveText("성적 입력");
  const cond = page.getByRole("group", { name: "조건" });
  console.log("조건 줄:", (await cond.innerText()).replace(/\s+/g, " "));
  console.log("주소:", decodeURIComponent(page.url()));
  const centerCnt = await page.getByLabel("센터").count();
  await shot(page, "성적입력_첫화면");
  for (const [nm, sc] of STU) {
    await pick(page.getByLabel("새 줄 학교").first(), { label: SCH });
    await pick(page.getByLabel("새 줄 학년").first(), "2");
    await type(page.getByLabel("새 줄 이름").first(), nm);
    await press(page.getByRole("option", { name: new RegExp(`^${nm}`) }).first());
    const cell = page.getByLabel(`${SCH} 중2 ${nm} 점수`);
    await expect(cell).toBeVisible();
    await type(cell, sc);
    await cell.blur();
    await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  }
  await shot(page, "성적입력_셋");
  await page.reload();
  await idle(page);
  for (const [nm, sc] of STU) await expect(page.getByLabel(`${SCH} 중2 ${nm} 점수`), `새로 고친 뒤 ${nm}`).toHaveValue(sc);
  done("성적 입력(내신 → 새 줄마다 학교 · 학년 · 이름 고르기 · 점수 × 3명)", "점수 셋 남음", `센터 고르기 칸 ${centerCnt}개(A 는 센터가 둘 이상이면 고르기)`);

  // 2. 성적 통계: 평균 · 최고 · 최저(손 계산)
  await press(nav(page).getByRole("link", { name: "성적 통계" }));
  await expect(page.locator(".main h1")).toHaveText("성적 통계");
  await idle(page);
  const flat = async () => (await page.locator(".main").innerText()).replace(/\s+/g, "");
  await expect.poll(flat).toContain("평균94.5점");
  const body = (await page.locator(".main").innerText()).replace(/\s+/g, " ");
  console.log("통계 본문:", body.slice(0, 1200));
  const avg = (95 + 88.5 + 100) / 3; // 94.5
  for (const t of ["최고100·최저88.5", "만점1명응시한학생의33.3%", "90점이상2명응시한학생의66.7%", "가상내신중2394.51266.7%"]) expect(await flat(), t).toContain(t);
  await shot(page, "성적통계");
  done("성적 통계(왼쪽 [성적 통계])", "-", `손 계산 평균 ${avg} · 최고 100 · 최저 88.5`);

  // 3. 우수자 명단: 90점 이상 둘(갑 95 · 병 100) · 만점 하나(병)
  await press(nav(page).getByRole("link", { name: "우수자 명단" }));
  await expect(page.locator(".main h1")).toHaveText("우수자 명단");
  await idle(page);
  await page.waitForTimeout(1_000);
  const hb = (await page.locator(".main").innerText()).replace(/\s+/g, " ");
  console.log("우수자 본문:", hb.slice(0, 1500));
  // 작업공간 B 는 홈페이지로 보내지 않는다: 단추도, 홈페이지를 말하는 글도 없다(이 화면 · 사용 안내 규칙)
  expect(hb, "작업공간 B 우수자 명단에는 홈페이지 단추 · 글이 없음(A 만)").not.toContain("홈페이지");
  for (const w of [1707, 1280] as const) await prPhoto(page, 0, `b-honor-${w}`, w);
  await press(page.getByRole("button", { name: "사용 안내" }));
  const guide = page.locator("dialog[open]");
  await press(guide.getByRole("tab", { name: /규칙/ }));
  await expect(guide).toContainText("화면에서 이름 다 보기는 관리 권한만 됩니다.");
  expect(await guide.innerText(), "작업공간 B 내신 사용 안내에는 홈페이지 글이 없음").not.toContain("홈페이지");
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  expect(centerCnt, "작업공간 B 조건 줄에 센터 고르기 없음").toBe(0);
  const list = async () => (await page.locator(".main").innerText()).replace(/\s+/g, " ").split("명단 이름 가림")[1]?.trim() ?? "";
  await expect.poll(list, { message: "90점 이상: 점수 높은 차례 · 이름 가림" }).toBe("이름 학교 학년 점수 가OOO병 가상내신중 중2 100 가OOO갑 가상내신중 중2 95");
  await shot(page, "우수자명단_90");
  done("우수자 명단(왼쪽 [우수자 명단], 기준 90점 이상)", "-", "2명(병 100 · 갑 95), 이름 가림");
  await press(page.getByRole("button", { name: "만점만" }));
  await expect.poll(list, { message: "만점만" }).toBe("이름 학교 학년 점수 가OOO병 가상내신중 중2 100");
  await page.reload();
  await idle(page);
  await expect.poll(list, { message: "새로 고친 뒤에도 만점만" }).toBe("이름 학교 학년 점수 가OOO병 가상내신중 중2 100");
  await shot(page, "우수자명단_만점");
  done("우수자 명단 [만점만]", "기준 만점 남음(주소)", "1명(병 100)");
  await ctx.close();
});

test("걸음 표 출력", () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
  console.log(["| 걸음 | 누름 | 글자 칸 | 새로 고친 뒤 | 메모 |", "|---|---|---|---|---|", ...steps.map((s) => `| ${s.step} | ${s.clicks} | ${s.typed} | ${s.kept} | ${s.note} |`)].join("\n"));
});
