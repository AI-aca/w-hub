// 학생 링크 자소서를 끝에서 끝까지(총괄 msg_359c0fe7c4a9): 선생님이 화면에서 링크 복사 → 학생이 그 주소로 열어 쓰기·저장·새로 고침 → 선생님 편집창에 학생 글
//   → 선생님 첨삭 → 학생 화면에 색·메모 → 선생님 [새 링크 만들기] → 옛 링크는 막히고 새 링크는 열림 → 아주 긴 글(2만 자 넘음)은 저장 거절 · 쓴 글 그대로.
//   이미 다른 시험이 덮는 것은 여기서 다시 하지 않음: 다른 학생 번호로 바꿔 부르기 = admission_student_test ③ · 학생↔선생님 동시 저장 =
//   admission_student.spec(자소서 쓰기 — 선생님이 먼저 → 학생 덮어쓰기 경고) · admission_essay.spec(편집창 — 학생이 먼저 → 선생님 덮어쓰기 경고).
// 자료는 모두 가상. 입시 영역은 이 시험 DB 에만 켜고 끝에 끈다. 사진은 작업공간 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_stulink_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const NAME = "가상링걸음", SCH = "가상링걸음과고", Q1 = "가상 지원 동기";
const FAIL = "열 수 없는 링크입니다. 주소를 다시 확인하거나 선생님께 새 링크를 받아 주세요.";
const TXT = "가상 학생이 링크로 쓴 지원 동기입니다. 과학 탐구를 좋아해서 실험 동아리를 만들었습니다.";
const MEMO = "가상 학생 메모: 면접 전에 동아리 활동을 다시 정리하고 싶어요.";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
async function shot(page: Page, name: string) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.screenshot({ path: `${OUT}/${name}.png` }); }
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
/** 선생님 화면: 클립보드를 가로채 복사한 글을 모은다 */
async function teacher(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
}
const copied = async (page: Page) => (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1) ?? "";
/** 학생 화면(로그인 없는 다른 브라우저 창) — 복사한 주소 그대로 연다 */
async function student(page: Page, url: string) {
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url);
  await idle(page);
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
});
test.afterAll(async () => {
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
  await db.end();
});

test("준비: 가상 학생 하나 · 지원학교 문항 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  S.sid = (await call(request, "studentSave", { name: NAME, center_id: cid, school_name: "가상중학교" })).id as string;
  await call(request, "studentTrackSave", { student_id: S.sid, school_year: 2028 });
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 지원 동기 문항입니다.", limit_chars: 800, details: [] }] });
  S.tid = String(((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.sid)!.track_id);
  await call(request, "admProfileSave", { track_id: Number(S.tid), ver: 0, target_school: SCH });
});

test("링크 복사 → 학생 쓰기·저장·새로 고침 → 선생님 편집창 → 첨삭 → 학생에게 보임 → 새 링크(옛 링크 막힘) → 아주 긴 글", async ({ browser }) => {
  test.setTimeout(480_000);
  const tc = await browser.newContext(), sc = await browser.newContext();
  const tp = await tc.newPage(), sp = await sc.newPage();

  // 1. 선생님: 지원·합격 › 합격·링크 → [링크 복사]
  await teacher(tp);
  await tp.goto("/#/weiz/apply");
  await idle(tp);
  const trow = tp.locator(".content table.t tbody tr").filter({ hasText: NAME });
  await trow.getByRole("button", { name: `${NAME} 링크 복사` }).click();
  await expect.poll(() => copied(tp)).toContain("?student=");
  const url1 = await copied(tp);
  expect(url1.startsWith(WEB), "복사한 주소는 이 사이트 주소").toBe(true);

  // 2. 학생: 그 주소로 열기 → 본인 자소서 쓰기 → 저장 → 새로 고침해도 글이 남음
  await student(sp, url1);
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await sp.getByLabel("자소서 글").fill(TXT);
  await sp.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(sp, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(sp.locator(".ps-top .savest")).toHaveText("저장됨");
  await sp.reload();
  await idle(sp);
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(sp.getByLabel("자소서 글"), "새로 고친 뒤 학생 글").toHaveValue(TXT);
  await shot(sp, "01_학생_저장_새로고침");
  // 학생 메모(기능 지도 390): 학생만 쓰고 → 선생님 편집창 오른쪽 '학생 메모'에 읽기만으로 보임
  await sp.getByLabel("학생 메모 글").fill(MEMO);
  await sp.getByRole("button", { name: "메모 저장" }).click();
  await expect(sp.locator("#toasts")).toContainText("메모를 저장했습니다.");

  // 3. 선생님: 편집창에 학생 글 → 문장을 골라 첨삭
  await tp.goto(`/#/weiz/essay/${S.sid}/${S.tid}`);
  await idle(tp);
  const ta = tp.getByRole("textbox", { name: "자소서 글" });
  await expect(ta, "선생님 편집창에 학생 글").toHaveValue(TXT);
  const memo = tp.getByLabel("학생 메모", { exact: true });
  await expect(memo, "학생이 쓴 메모가 선생님 화면에").toContainText(MEMO);
  await expect(memo.getByRole("textbox"), "선생님은 읽기만").toHaveCount(0);
  await tp.getByRole("tab", { name: /문장 표시/ }).click();
  await ta.evaluate((el: HTMLTextAreaElement) => { const s = el.value.indexOf("실험 동아리"); el.focus(); el.setSelectionRange(s, s + 6); el.dispatchEvent(new Event("mouseup", { bubbles: true })); });
  await tp.getByRole("button", { name: "색·메모 달기" }).click();
  const ad = dlg(tp, "첨삭 달기");
  await ad.getByLabel("메모(2,000자까지)").fill("가상 첨삭: 동아리에서 한 일을 더 적어 보세요");
  await ad.getByRole("button", { name: "저장" }).click();
  await expect(tp.locator(".toast").last()).toContainText("첨삭을 달았습니다.");

  // 4. 학생: 새로 고치면 첨삭 색·메모가 보임
  await sp.reload();
  await idle(sp);
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await sp.getByRole("tab", { name: /문장 표시/ }).click();
  await expect(sp.locator(".ps-side")).toContainText("가상 첨삭: 동아리에서 한 일을 더 적어 보세요");
  await expect(sp.locator("mark.ps-mk")).toContainText("실험 동아리");
  await shot(sp, "02_학생_첨삭_보임");

  // 5. 선생님: 입시 정보 고치기 → [새 링크 만들기] → 확인 → 새 주소 복사
  await tp.goto("/#/weiz/apply");
  await idle(tp);
  await trow.getByRole("button", { name: `${NAME} 지원학교 · 담당 고치기` }).click();
  await dlg(tp, "지원학교 · 담당").getByRole("button", { name: "새 링크 만들기" }).click();
  await dlg(tp, "새 링크 만들기").getByRole("button", { name: "새 링크 만들기" }).click();
  await expect(tp.locator(".toast").last()).toContainText("새 링크를 만들어 복사했습니다. 앞 링크는 이제 열리지 않습니다.");
  const url2 = await copied(tp);
  expect(url2, "새 주소").not.toBe(url1);

  // 6. 학생: 옛 주소는 막힘(메뉴 없이 같은 쉬운 말) · 새 주소는 열리고 글은 그대로
  await sp.goto(url1);
  await sp.reload();
  await idle(sp);
  await expect(sp.getByRole("alert")).toHaveText(FAIL);
  await expect(sp.getByRole("navigation", { name: "학생 메뉴" })).toHaveCount(0);
  await shot(sp, "03_옛링크_막힘");
  await sp.goto(url2);
  await sp.reload();
  await idle(sp);
  await sp.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(sp.getByLabel("자소서 글"), "새 링크로도 같은 글").toHaveValue(TXT);

  // 7. 아주 긴 글(2만 1자): 저장 거절 · 쉬운 말 · 쓴 글은 칸에 그대로 · DB 는 앞 글
  const LONG = "가".repeat(20001);
  await sp.getByLabel("자소서 글").fill(LONG);
  await sp.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(sp, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(sp.getByText(`'${Q1}' 문항 글이 너무 깁니다(2만 자까지).`).first()).toBeVisible();
  await expect(sp.getByLabel("자소서 글"), "쓴 글은 그대로").toHaveValue(LONG);
  await expect(sp.locator(".ps-cnt.over"), "2만 자를 넘어 저장되지 않는 글에 '저장은 됩니다'라고 하지 않음").toContainText("2만 자를 넘어 저장되지 않습니다");
  await expect(sp.getByRole("button", { name: "저장", exact: true }), "저장 중이 풀려 다시 누를 수 있음").toBeEnabled();
  expect((await db`select content from admission.essays where track_id = ${Number(S.tid)} and question_label = ${Q1} order by id desc limit 1`)[0].content, "DB 는 앞 글").toBe(TXT);
  await shot(sp, "04_아주긴글_거절");
  await tc.close(); await sc.close();
});
