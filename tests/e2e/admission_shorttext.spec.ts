// 작업공간 B: 바꾼 글자가 진단 최소(100자, 서버 FO_MIN_TEXT)보다 짧은 생기부는 [진단하기]·[진단]을 누를 수 없고 그 자리에 까닭이 보인다(총괄 msg_7708709a43c2 2).
//   걸음 시험(adm_walk)에서 짧은 PDF 를 올리자 목록에 [진단하기]가 보였고, 누른 뒤에야 서버가 "너무 짧습니다"로 실패했다. 서버 막이는 그대로 둔다.
//   목록 줄 = [진단하기]가 고를 파일(진단 안 한 가장 최근 글자 파일)이 짧을 때 · 학생 화면 파일 표 = 파일마다.
// 자료는 모두 가상. 입시 영역·AI 키 자리는 이 시험 DB 에만 넣고 끝에 끈다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const WS = "yonsei";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const NAME = "가상짧은글";
const SHOTS = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_shorttext`;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const addFile = (text: string, name: string) => db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by)
  values (${S.stu}, 'ALL', ${`${S.stu}/${name}`}, ${name}, 1234, ${text}, now(), 'owner@test.kr')`;
const row = (page: Page) => page.locator(".content table.t tbody tr").filter({ has: page.getByText(NAME, { exact: true }) });
/** 사진에 작업공간 이름이 보이지 않게(공개 저장소 — 사진은 CI 산출물로 남음) */
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
async function open(page: Page, path: string) {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = '${WS}'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
});
test.afterAll(async () => {
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model')`);
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
  await db.end();
});

test("준비: 가상 학생 하나(작업공간 B 입시 등록)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  S.stu = (await call(request, "studentSave", { name: NAME, center_id: cid, school_name: "가상중학교" })).id as string;
  await call(request, "studentTrackSave", { student_id: S.stu, school_year: 2028 });
});

test("짧은 글자 파일: 목록 [진단하기] 대신 까닭 · 학생 화면 [진단] 대신 까닭 → 긴 파일을 새로 올리면 [진단하기]", async ({ page }) => {
  test.setTimeout(90_000);
  // 앞뒤 빈칸·줄바꿈을 빼면 99자 — 진단 최소 100자에 하나 모자람
  await addFile(`  \n${NAME}가상중${"가".repeat(96 - NAME.length)}\n  `, "짧은.pdf");
  await open(page, `/#/${WS}/record`);
  const why = row(page).locator('[data-act="record-short"]');
  await expect(why).toHaveText("글자가 너무 짧아 진단할 수 없음");
  await expect(row(page).locator('[data-act="record-diag"]'), "누를 수 있는 [진단하기]가 없음").toHaveCount(0);
  // [다시 올리기]는 '생기부 올리기' 칸에(항목 117 점검 63) — '진단하기' 칸에는 까닭만
  const reup = row(page).locator('[data-act="record-reup"]');
  await expect(reup).toHaveText("다시 올리기");
  await expect(why.getByRole("link"), "진단하기 칸 까닭에는 링크가 없음").toHaveCount(0);
  await maskWs(page);
  await page.screenshot({ path: `${SHOTS}/01_목록_짧은글자.png` });
  // [다시 올리기] → 학생 화면(생기부 진단 탭) — 파일 줄도 [진단] 대신 까닭, 위 [생기부 다시 올리기] 단추는 그대로
  await reup.click();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const stuUrl = page.url();
  expect(stuUrl, "학생 화면 주소").toContain(S.stu);
  const fileRow = page.locator("table.t tbody tr").filter({ hasText: "짧은.pdf" });
  await expect(fileRow.locator('[data-act="record-short"]')).toHaveText("글자가 너무 짧아 진단할 수 없음 — 다시 올리기");
  await expect(fileRow.locator('[data-act="record-diag"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "생기부 다시 올리기" })).toBeVisible();
  await maskWs(page);
  await page.screenshot({ path: `${SHOTS}/02_학생화면_짧은글자.png` });

  // 100자(경계) 파일을 새로 올림 → 목록은 [진단하기](새 파일을 고름) · 학생 화면은 짧은 줄은 까닭, 새 줄은 [진단]
  await addFile(NAME + "가상중" + "나".repeat(97 - NAME.length), "긴.pdf");
  await page.goto(`/#/${WS}/record`);
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page).locator('[data-act="record-diag"]')).toBeVisible();
  await expect(row(page).locator('[data-act="record-short"]')).toHaveCount(0);
  await page.goto(stuUrl);
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator("table.t tbody tr").filter({ hasText: "짧은.pdf" }).locator('[data-act="record-short"]')).toBeVisible();
  await expect(page.locator("table.t tbody tr").filter({ hasText: "긴.pdf" }).locator('[data-act="record-diag"]'), "긴 줄은 [진단] 단추(지시문이 없는 시험 DB 라 잠김은 따로)").toBeVisible();
});
