// 6-11 화면 시험: 학생 링크 화면(로그인 없이 `/?student=<링크>`) — 첫 화면(메뉴 5개·경고 띠·자기 한 줄) · 자소서 쓰기(저장 확인 줄·덮어쓰기 경고·선생님 잠금·최종 제출 두 번 확인)
//   · 메모 저장 · 뷰어 · 예상질문 연습(바뀐 질문 표시·저장 확인) · 입학요강·기출 목록 · 사용안내 · 잘못된 링크(같은 말 하나) · 선생님이 로그인한 브라우저에서 열어도 학생 동작만 · 휴대폰 너비(390px).
// 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다(학생 화면에는 AI 단추가 없음). 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 admission_student/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { fakePdf } from "./fake_pdf";
import { prShot } from "./pr_shot";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { savedPdf } from "./print_audit";
import { menuPaper, stuPaper } from "./print_engines";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_student`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const SCH = "가상링크과고", Q1 = "가상 동기", Q2 = "가상 탐구";
const QS = [1, 2].map((i) => ({ qNum: String(i), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i}`, subTitle: `가상 소제목 ${i}`,
  mainQuestion: `🎯 가상 면접 질문 ${i} 입니다?`, intention: `💡 가상 출제 의도 ${i}`, tailQuestions: [`🔗 <꼬리질문> 가상 꼬리 질문 ${i}`] }));
const FAIL = "열 수 없는 링크입니다. 주소를 다시 확인하거나 선생님께 새 링크를 받아 주세요.";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 6-B: 다시 만든 화면은 칸·단추 높이·글자 크기 6단계(uiux 전체 점검 규칙)도 0건 */
async function sizes(page: Page, where: string) {
  const f = (await audit(page, true)).findings.filter((x) => x.rule.startsWith("규격_"));
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 규격(높이·글자) 위반`).toEqual([]);
}
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
/** 학생 화면 열기(로그인 없음). 부른 서버 동작 이름을 모은다 */
async function openStu(page: Page, link = S.link): Promise<string[]> {
  const acts: string[] = [];
  page.on("request", (r) => { if (r.url() === API && r.method() === "POST") { try { acts.push(String(JSON.parse(r.postData() ?? "{}").action)); } catch { /* 무시 */ } } });
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(link)}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  return acts;
}
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
/** 콘솔 오류·화면 오류 모으기(PR #151 검수 낮음 5 — 첨삭 색 층의 'ResizeObserver loop' 오류가 다시 나지 않게).
 *  그 오류는 던진 예외가 아니라 창의 error 사건으로만 오므로(pageerror 로 안 잡힘) 창 error 사건도 콘솔 오류로 옮겨 센다. openStu 보다 먼저 부른다 */
const watchErrors = async (page: Page): Promise<string[]> => {
  const out: string[] = [];
  await page.addInitScript(() => addEventListener("error", (e) => console.error(`[창 오류] ${e.message}`)));
  page.on("console", (m) => { if (m.type() === "error") out.push(m.text()); });
  page.on("pageerror", (e) => out.push(e.message));
  return out;
};
const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name, exact: true });

test("준비: 입시 영역 켜기(시험 DB 만)·가상 학생·지원학교 문항 2개·학생 링크·가상 예상질문·입학요강 파일", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  S.A = (await call(request, "studentSave", { name: "가상링학생", center_id: centers.find((c) => c.workspace_id === "weiz" && c.name === "송도").id, school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.A, school_year: 2028 });
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true,
    questions: [{ label: Q1, content: "가상 지원 동기 문항입니다.", limit_chars: 100, details: [] }, { label: Q2, content: "가상 탐구 문항입니다.", limit_chars: 100, details: [] }] });
  S.t = ((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.A).track_id;
  await call(request, "admProfileSave", { track_id: S.t, ver: 0, target_school: SCH, math_teacher: "가상수학", science_teacher: "가상과학" });
  S.link = (await call(request, "admLink", { track_id: S.t })).token;
  await db`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${S.t}, 'ps', ${db.json(QS)}, 'test-model', 'owner@test.kr')`;
  await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by)
    values ('weiz', 'guide', ${SCH}, '2028_가상링크과고_요강.pdf', 'materials', 'guide/1700000000001_aaaaaaaaaaaa.pdf', 1048576, 'owner@test.kr')`;
});

const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
test("잘못된 링크: 메뉴 없이 같은 쉬운 말 하나(없는 값·모양 틀림)", async ({ page }) => {
  for (const bad of ["AAAAAAAAAAAAAAAAAAAAAAAA", "가상"]) {
    await openStu(page, bad);
    await expect(page.getByRole("alert")).toHaveText(FAIL);
    await expect(page.getByRole("navigation", { name: "학생 메뉴" })).toHaveCount(0);
  }
  await clean(page, "잘못된 링크");
  await shot(page, "01_잘못된_링크");
});

test("첫 화면: 메뉴 5개 · 경고 띠 · 자기 한 줄(원본 칸) · 학생용 동작만 부름", async ({ page }) => {
  const acts = await openStu(page);
  await expect(page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button")).toHaveText(["자소서", "예상질문 연습", "입학요강", "기출문제", "사용안내"]);
  // 경고 띠는 지켜야 할 것 한 줄만 · 크롬 권장 글은 사용안내로(항목 170 A11)
  await expect(page.getByRole("note")).toHaveText("공용 PC 에서는 다 쓴 뒤 브라우저를 닫아 주세요. 이 화면의 주소는 다른 사람에게 보내지 마세요.");
  const card = page.getByLabel("내 자소서");
  // 학년도 · 학생명은 화면 맨 위 한 줄에만(같은 정보 두 번 — 항목 170 A11)
  await expect(card.locator("dt")).toHaveText(["센터명", "현재 학교", "지원학교", "최종여부", "쓴 글자 수(모든 문항)", "자소서 보기", "쓰기"]);
  await expect(page.locator(".stu-top")).toContainText("가상링학생 학생");
  await expect(card.getByRole("button", { name: "보기", exact: true }), "보기 = 글 링크").toHaveClass(/\blnk\b/);
  await expect(card).toContainText("0 / 200자");
  await clean(page, "첫 화면");
  await sizes(page, "첫 화면");
  await shot(page, "02_첫화면");
  expect(acts.every((a) => a.startsWith("stu") || a === "brandGet"), `학생용 동작과 로고(로그인 없이 주는 brandGet)만: ${acts.join(",")}`).toBe(true);
});

test("자소서 쓰기: 저장 확인 줄(칩: 저장 대기·저장 불가 — 그림 글자 없음, 항목 170) → 저장 · 메모 저장 · 덮어쓰기 경고 · 콘솔 오류 0", async ({ page, request }) => {
  const errs = await watchErrors(page);
  await openStu(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(page.getByRole("heading", { name: "자소서 쓰기" })).toBeVisible();
  await expect(page.locator(".ps-row").filter({ hasText: "지원학교:" }), "학교가 하나면 학교 탭이 없어 학교 줄을 둔다").toHaveCount(1);
  await expect(page.getByLabel("학생 메모", { exact: true }), "기준일은 다른 곳과 같은 날짜 글(네 자리 연도)").toContainText(/\(기준일: (-|\d{4}-\d{2}-\d{2} \(.\) \d{2}:\d{2})\)/);
  await expect(page.getByText("아직 선생님 의견이 없습니다.")).toBeVisible();
  await page.getByLabel("자소서 글").fill("가상 학생이 링크로 쓴 첫 글입니다.");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  const d = dlg(page, "자소서 저장");
  await expect(d).toContainText(`저장 대기 ${Q1} : 내용 바뀜`);
  await expect(d, "확인 창에 그림 글자 없음").not.toContainText(/\p{Extended_Pictographic}/u);
  await expect(d).toContainText(`저장 불가 ${Q2} : 빈 칸`);
  await shot(page, "03_저장_확인창", false);
  await d.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText("전체 문항의 저장이 성공적으로 완료되었습니다.")).toBeVisible();
  await expect(page.locator(".ps-top .savest"), "공용 저장 표시: 서버가 답한 뒤 저장됨").toHaveText("저장됨");
  await expect(page.locator(".ps-top .btn.pri")).toHaveText("저장");
  expect((await db`select writer from admission.essays where track_id = ${S.t} and question_label = ${Q1}`).map((r) => r.writer)).toEqual(["학생"]);
  await page.getByLabel("학생 메모 글").fill("가상 학생 메모");
  const reread = page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes('"stuEssayGet"'));
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.getByText("메모를 저장했습니다.")).toBeVisible();
  await (await reread).finished(); // 메모 저장 뒤 다시 불러오기가 끝난 다음에 선생님이 저장한다(그 전이면 선생님 글이 이 화면에 보여 덮어쓰기가 아님)
  await expect(page.getByLabel("학생 메모", { exact: true }), "저장 뒤 기준일 = 네 자리 연도 날짜·시각").toContainText(/\(기준일: \d{4}-\d{2}-\d{2} \(.\) \d{2}:\d{2}\)/);
  // 선생님이 먼저 저장 → 학생 저장은 덮어쓰기 경고 → 취소하면 저장 안 됨
  await call(request, "admEssaySave", { track_id: S.t, base: 0, force: true, items: [{ school: SCH, label: Q1, content: "가상 선생님이 고친 글입니다." }] });
  await page.getByLabel("자소서 글").fill("가상 학생 두 번째 글입니다.");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click();
  const w = dlg(page, "다른 분이 먼저 저장했습니다");
  await expect(w).toContainText("이전 버전 목록에 남습니다");
  await w.getByRole("button", { name: "취소" }).click();
  expect((await db`select count(*)::int as n from admission.essays where content = '가상 학생 두 번째 글입니다.'`)[0].n).toBe(0);
  await clean(page, "자소서 쓰기");
  await sizes(page, "자소서 쓰기");
  await shot(page, "04_자소서_쓰기");
  expect(errs, "학생 링크 자소서: 콘솔 오류 0건").toEqual([]);
});

test("쓰는 중에 뒤늦게 온 다시 불러오기: 그 답에 선생님 글이 실려 와도 못 본 글이므로 덮기 전에 묻는다", async ({ page, request }) => {
  await openStu(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(page.getByLabel("자소서 글")).toHaveValue("가상 선생님이 고친 글입니다.");
  let go = () => {}, held = 0;
  const gate = new Promise<void>((ok) => { go = ok; });
  await page.route((u) => u.href === API, async (r) => { if (r.request().postDataJSON()?.action === "stuEssayGet") { held++; await gate; } await r.continue(); });
  await page.getByLabel("학생 메모 글").fill("가상 학생 메모 둘째");
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect.poll(() => held, "메모 저장 뒤 다시 불러오는 중").toBe(1);
  await page.getByLabel("자소서 글").fill("가상 학생 세 번째 글입니다.");
  const g = await call(request, "admEssayGet", { track_id: S.t });
  await call(request, "admEssaySave", { track_id: S.t, base: g.base, items: [{ school: SCH, label: Q1, content: "가상 선생님이 그사이 또 고친 글입니다." }] });
  const back = page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes('"stuEssayGet"'));
  go();
  await (await back).finished();
  await expect(page.getByLabel("이전 버전").locator("option").nth(1), "답이 화면에 들어옴").toContainText("선생님 저장 (최신)");
  await expect(page.getByLabel("자소서 글"), "쓰던 글은 그대로").toHaveValue("가상 학생 세 번째 글입니다.");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await dlg(page, "다른 분이 먼저 저장했습니다").getByRole("button", { name: "취소" }).click();
  expect((await db`select content from admission.essays where track_id = ${S.t} and question_label = ${Q1} order by id desc limit 1`)[0].content, "덮이지 않음").toBe("가상 선생님이 그사이 또 고친 글입니다.");
});

test("선생님 잠금: 안내와 메모 · 칸 읽기만 · 저장·제출 단추 없음 · 과거 버전 '· 선생님 저장'", async ({ page, request }) => {
  await call(request, "admEssayLock", { track_id: S.t, lock: true, note: "가상 잠금 메모입니다." });
  await openStu(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "[지금은 못 고침]" })).toContainText("선생님 메모: 가상 잠금 메모입니다.");
  await expect(page.getByLabel("자소서 글")).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" })).toHaveCount(0);
  await expect(page.getByLabel("이전 버전").locator("option").nth(1)).toContainText("· 선생님 저장 (최신)");
  await clean(page, "선생님 잠금");
  await shot(page, "05_선생님_잠금");
  await call(request, "admEssayLock", { track_id: S.t, lock: false });
});

test("저장 중 연결 끊김: 쓰던 글·[저장 안 됨] 그대로 → 연결이 돌아오면 눌러서 다시 저장 → 저장됨·DB 반영", async ({ page }) => {
  const TXT = "가상 끊김 뒤 다시 저장한 글입니다.";
  await openStu(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await page.getByLabel("자소서 글").fill(TXT);
  const isApi = (u: URL) => u.href === API;
  await page.route(isApi, (r) => r.abort());
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click();
  const retry = page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" });
  await expect(retry, "공용 저장 표시: 끊기면 저장 안 됨(다시 시도 단추)").toBeVisible();
  await expect(page.getByLabel("자소서 글"), "쓰던 글은 칸에 그대로").toHaveValue(TXT);
  await expect(page.getByRole("heading", { name: "자소서 쓰기" })).toBeVisible();
  expect((await db`select count(*)::int as n from admission.essays where content = ${TXT}`)[0].n).toBe(0);
  await shot(page, "05b_저장_끊김");
  await page.unroute(isApi);
  await retry.click();
  await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(page.locator(".ps-top .savest")).toHaveText("저장됨");
  expect((await db`select writer from admission.essays where track_id = ${S.t} and content = ${TXT}`).map((r) => r.writer)).toEqual(["학생"]);
});

test("최종 제출: 빈 문항이면 거부 → 두 번 확인 → 먼저 저장하고 제출 → 읽기만 · 뷰어 · 콘솔 오류 0", async ({ page }) => {
  const errs = await watchErrors(page);
  await openStu(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await page.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
  await expect(page.getByText(`제출 거부: [${Q2}] 내용이 작성되지 않았습니다.`)).toBeVisible();
  await page.getByLabel("문항").selectOption({ label: Q2 });
  await page.getByLabel("자소서 글").fill("가상 탐구 글입니다.");
  await page.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
  await dlg(page, "최종 제출 — 1차 경고").getByRole("button", { name: "진행" }).click();
  await dlg(page, "최종 제출 — 최종 경고").getByRole("button", { name: "최종 제출" }).click();
  await expect(page.getByText("제출 전에 고친 글(1개 문항)을 먼저 저장했습니다.")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "[최종 제출 완료]" })).toBeVisible();
  await expect(page.getByLabel("자소서 글")).toHaveAttribute("readonly", "");
  expect((await db`select essay_status from admission.profiles where track_id = ${S.t}`)[0].essay_status).toBe("최종제출");
  await shot(page, "06_최종제출_뒤");
  await page.getByRole("button", { name: "← 닫기" }).click();
  await page.getByRole("button", { name: "보기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "가상링학생 학생의 자소서" })).toBeVisible();
  await expect(page.locator(".ev-page")).toContainText("가상 탐구 글입니다.");
  await clean(page, "뷰어");
  await shot(page, "07_뷰어");
  expect(errs, "학생 링크 최종 제출·뷰어: 콘솔 오류 0건").toEqual([]);
  // 인쇄: 글이 종이 폭을 채움 — 학생 화면(.stu-main 세로 flex) 안에서 내용 폭으로 줄어 가운데 좁은 칸이 되지 않음(출력물 둘러보기 둘째 차례)
  await page.emulateMedia({ media: "print" });
  expect(await page.locator(".adm-ev").evaluate((e) => [Math.round(e.getBoundingClientRect().width), Math.round(e.closest(".stu-main")!.getBoundingClientRect().width)])).toEqual(await page.locator(".stu-main").evaluate((m) => [Math.round(m.getBoundingClientRect().width), Math.round(m.getBoundingClientRect().width)]));
  await page.emulateMedia({ media: "screen" });
  // [인쇄] = 공용 종이 틀(출력물 둘러보기 12-17 결정 (가)): 제목 · 누구 것(이름 · 학교) · 만든 날 · 머리 작업공간 자리 = 센터 이름 · 로고 없음
  const t1 = await stuPaper(page, page.getByRole("button", { name: "인쇄", exact: true }), "자기소개서", "가상링학생 · 가상중", async (pp) => {
    await expect(pp.locator(".paper-org"), "머리 작업공간 자리 = 학생 화면 자료의 센터 이름").not.toHaveText("");
    await expect(pp).toContainText("가상 탐구 글입니다.");
    await expect(pp.locator("button")).toHaveCount(0);
    // 누구 것인지 한 줄 끝에 날짜 기준 · 본문 첫머리 제목·정보 두 줄은 종이에서 빠짐(선생님 종이 A10 과 같은 꼴 — 항목 170 A11)
    await expect(pp.locator(".paper-info")).toHaveText(/ · \d{4}학년도 입시 · \d{4}-\d{2}-\d{2} \(.\) 기준$/);
    await page.emulateMedia({ media: "print" });
    await expect(pp.locator(".ev-title")).toBeHidden();
    await expect(pp.locator(".ev-meta")).toBeHidden();
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "인쇄 바탕 = 종이색(회색 아님)").toBe("rgb(255, 255, 255)");
    await page.emulateMedia({ media: "screen" });
  });
  expect(t1).toMatch(/^\[자소서\] 가상링학생\(/);
  await savedPdf(page, page.getByRole("button", { name: "PDF로 저장", exact: true }), `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, "학생_자기소개서", /^\[자소서\] 가상링학생\(.+\)\.pdf$/); // 학생 링크 화면도 바로 파일로
  // 출력물 로고(작업공간 공통)를 올리면 학생 링크 종이 머리에도 그 로고(원장님 12-24) — 지어낸 1×1 점 그림
  await db`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height) values ('weiz', 'doc', null, 'image/png', decode(${DOT}, 'base64'), 1, 1)`;
  try {
    await page.reload();
    await page.getByRole("button", { name: "보기", exact: true }).click();
    await stuPaper(page, page.getByRole("button", { name: "인쇄", exact: true }), "자기소개서", "가상링학생 · 가상중", async (pp) => {
      await expect(pp.locator(".paper-logo")).toHaveAttribute("src", `data:image/png;base64,${DOT}`);
    }, 1);
  } finally { await db`delete from core.brand_assets where workspace_id = 'weiz' and slot = 'doc' and center_id is null`; }
});

test("예상질문 연습: 연습하기 → 답 쓰기 → 바뀐 질문 표시 → 저장 확인 → 저장 · 콘솔 오류 0", async ({ page }) => {
  const errs = await watchErrors(page);
  await openStu(page);
  await nav(page, "예상질문 연습").click();
  const card = page.getByLabel("내 예상질문 연습");
  await expect(card.locator("dt")).toHaveText(["센터명", "현재 학교", "지원학교", "수학 선생님", "과학 선생님", "생기부로 만든 질문", "자소서로 만든 질문"]);
  await expect(card).toContainText("아직 없음");
  await card.getByRole("button", { name: "연습하기" }).click();
  await expect(page.getByLabel("고른 질문")).toContainText("가상 출제 의도 1");
  await expect(page.getByLabel("고른 질문")).toContainText("가상 꼬리 질문 1");
  await expect(page.locator("body"), "저장된 꼬리 질문 앞의 표시 글자는 보여 줄 때 뗌").not.toContainText("<꼬리질문>");
  await page.getByLabel("내 답").fill("가상 학생 면접 답입니다.");
  await expect(page.getByLabel("저장 상태")).toContainText("저장 반영 답이 바뀐 질문 : Q1");
  await expect(page.locator("body"), "학생 링크 예상질문 화면에 그림 글자 없음").not.toContainText(/\p{Extended_Pictographic}/u);
  await page.getByRole("button", { name: "답 저장" }).click();
  const d = dlg(page, "답 저장");
  await expect(d).toContainText("답이 바뀌지 않은 질문(저장 미반영) : Q2");
  await d.getByRole("button", { name: "저장" }).click();
  await expect(page.getByText("작성하신 모든 답을 저장했습니다.")).toBeVisible();
  expect((await db`select answer from admission.interview_answers where track_id = ${S.t}`).map((r) => r.answer)).toEqual(["가상 학생 면접 답입니다."]);
  await clean(page, "예상질문 연습");
  await sizes(page, "예상질문 연습");
  await shot(page, "08_예상질문_연습");
  expect(errs, "학생 링크 예상질문 연습: 콘솔 오류 0건").toEqual([]);
  // [인쇄] = 공용 종이 틀: 질문(꼬리 질문) | 학생 답 — 출제 의도는 넣지 않음(원본 PDF 와 같음)
  await menuPaper(page, "자소서 예상 면접 질문"); // 브라우저 메뉴 인쇄(Ctrl+P)도 같은 종이(연습 화면 글은 모두 noprint 라 종이가 없으면 빈 쪽)
  await stuPaper(page, page.getByRole("button", { name: "인쇄", exact: true }), "자소서 예상 면접 질문", "가상링학생 · 가상중", async (pp) => {
    await expect(pp.locator("tbody tr")).toHaveCount(2);
    await expect(pp).toContainText("가상 학생 면접 답입니다.");
    await expect(pp).toContainText("가상 꼬리 질문 1");
    await expect(pp).not.toContainText(/<꼬리질문>|\p{Extended_Pictographic}/u);
    await expect(pp).toContainText("지원학교");
  });
});

const ans = async () => (await db`select answer from admission.interview_answers where track_id = ${S.t} and kind = 'ps'`).map((r) => r.answer);
async function practiceOpen(page: Page) {
  await openStu(page);
  await nav(page, "예상질문 연습").click();
  await page.getByLabel("내 예상질문 연습").getByRole("button", { name: "연습하기" }).click();
  await expect(page.getByLabel("내 답")).toBeVisible();
}
async function saveAns(page: Page) {
  await page.getByRole("button", { name: "답 저장" }).click();
  await dlg(page, "답 저장").getByRole("button", { name: "저장" }).click();
}

test("예상질문 동시 수정(409): 다른 창이 먼저 저장 → 저장 거절 · 내 답은 칸에 그대로 · [내 내용 유지] 다시 저장 / [최신 불러오기]", async ({ page }) => {
  await practiceOpen(page);
  const ta = page.getByLabel("내 답"), box = page.getByRole("alert", { name: "저장 충돌" }), st = page.locator(".ps-top .savest");
  await expect(ta).toHaveValue("가상 학생 면접 답입니다.");
  await ta.fill("가상 내 창 답입니다.");
  // 그사이 다른 창(또는 선생님)이 같은 종류 답을 저장 → 서버의 마지막 저장 시각이 바뀜
  await db`update admission.interview_answers set answer = '가상 다른 창 답입니다.', updated_at = now() + interval '1 second' where track_id = ${S.t}`;
  await saveAns(page);
  await expect(box).toContainText("다른 창이나 선생님이 이 답을 먼저 저장했습니다");
  await expect(st).toHaveText("저장 안 됨");
  await expect(ta, "내 답은 화면에 그대로").toHaveValue("가상 내 창 답입니다.");
  await expect(page.getByRole("button", { name: "답 저장" })).toBeDisabled();
  expect(await ans(), "덮어쓰지 않음").toEqual(["가상 다른 창 답입니다."]);
  await clean(page, "409 충돌");
  await shot(page, "14_예상질문_충돌");
  // [내 내용 유지] → 최신 저장 시각을 받고 다시 확인 창 → 저장 → 내 답이 최신본
  await box.getByRole("button", { name: "내 내용 유지" }).click();
  await dlg(page, "답 저장").getByRole("button", { name: "저장" }).click();
  await expect(st).toHaveText("저장됨");
  await expect(box).toHaveCount(0);
  expect(await ans()).toEqual(["가상 내 창 답입니다."]);
  // 저장 응답의 새 시각(answers_updated_at)으로 다음 저장도 충돌 없음
  await ta.fill("가상 내 창 둘째 답입니다.");
  await expect(st, "다시 고치면 저장됨 표시를 지움").toHaveCount(0);
  await saveAns(page);
  await expect(st).toHaveText("저장됨");
  expect(await ans()).toEqual(["가상 내 창 둘째 답입니다."]);
  // 다시 충돌 → [최신 불러오기] → 먼저 저장된 답이 칸에(내 고친 답은 확인 뒤 버림)
  await ta.fill("가상 버릴 답입니다.");
  await db`update admission.interview_answers set answer = '가상 다른 창 셋째 답입니다.', updated_at = now() + interval '2 second' where track_id = ${S.t}`;
  await saveAns(page);
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "다시 불러오기" }).click();
  await dlg(page, "다시 불러오기").getByRole("button", { name: "불러오기" }).click();
  await expect(ta).toHaveValue("가상 다른 창 셋째 답입니다.");
  await expect(box).toHaveCount(0);
  await expect(st).toHaveCount(0);
  expect(await ans()).toEqual(["가상 다른 창 셋째 답입니다."]);
});

// 6-14(예상질문 답 첨삭, 문서 65): 선생님이 단 첨삭(서버 admIqAnnotSave)을 학생 링크가 읽기만 — 칩 · 내 답 아래 색칠 · 질문 목록 아래 '첨삭 메모'.
//   답을 고치면(저장 전) 바로 다시 찾아 '원문 수정됨', 되돌리면 다시 색. 선생님이 지우면 다시 열 때 상자·미리 보기 모두 사라짐. 학생은 첨삭을 바꾸는 동작을 부르지 않음.
test("6-14 답 첨삭(학생 읽기만): 색칠·목록 · 답을 고치면 바로 '학생이 글을 고침 · 자리 확인' · 선생님이 지우면 숨김 · 390px", async ({ page, request }) => {
  const title = "📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1";
  const a = await call(request, "admIqAnnotSave", { track_id: S.t, kind: "ps", question_title: title, quote: "셋째 답", occurrence: 0, color: "blue", memo: "가상 답 첨삭 메모" });
  await page.setViewportSize({ width: 1440, height: 900 });
  const errs = await watchErrors(page);
  const acts = await openStu(page);
  await nav(page, "예상질문 연습").click();
  await page.getByLabel("내 예상질문 연습").getByRole("button", { name: "연습하기" }).click();
  const d = page.getByLabel("고른 질문"), notes = page.getByLabel("첨삭 메모"), ta = page.getByLabel("내 답");
  await expect(page.getByLabel("질문 목록").locator(".iq-item").first()).toContainText("첨삭 1");
  await expect(d.locator(".an-bd mark.an-mk.blue")).toHaveText("셋째 답");
  await expect(notes).toContainText("첨삭 메모 1");
  await expect(notes).toContainText("가상 답 첨삭 메모");
  for (const b of ["고치기", "삭제", "색·메모 달기"]) await expect(page.getByRole("button", { name: b, exact: true })).toHaveCount(0);
  await clean(page, "6-14 첨삭(학생)");
  await sizes(page, "6-14 첨삭(학생)");
  await shot(page, "15_첨삭_학생_1440");
  const orig = await ta.inputValue();
  await ta.fill("가상 고친 답입니다.");
  await expect(notes.locator(".ps-alist li")).toContainText("학생이 글을 고침 · 자리 확인");
  await expect(d.locator("mark")).toHaveCount(0);
  await expect(page.getByLabel("첨삭 미리 보기"), "칠할 곳이 없으면 같은 글을 두 번 보이지 않음").toHaveCount(0);
  await shot(page, "16_첨삭_학생_원문수정됨");
  await ta.fill(orig);
  await expect(notes.locator(".ps-alist li")).not.toContainText("학생이 글을 고침 · 자리 확인");
  await expect(d.locator(".an-bd mark.an-mk.blue")).toHaveText("셋째 답");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "390px 옆으로 밀리지 않음").toBe(true);
  const [l, q, n] = [await page.getByLabel("질문 목록").boundingBox(), await d.boundingBox(), await notes.boundingBox()];
  expect([q!.y > l!.y + l!.height - 1, n!.y > q!.y + q!.height - 1], "질문 목록 → 고른 질문 → 첨삭 메모 차례").toEqual([true, true]);
  await clean(page, "6-14 첨삭(학생 390)");
  await shot(page, "17_첨삭_학생_390");
  expect(acts.filter((x) => /Annot/.test(x)), "학생 화면은 첨삭 쓰기 동작을 부르지 않음").toEqual([]);
  await call(request, "admIqAnnotDelete", { track_id: S.t, id: a.id, ver: a.ver });
  await page.getByRole("button", { name: "← 닫기" }).click();
  await page.getByLabel("내 예상질문 연습").getByRole("button", { name: "연습하기" }).click();
  await expect(ta).toBeVisible();
  await expect(page.getByLabel("첨삭 미리 보기"), "첨삭이 없으면 빈 상자 없음").toHaveCount(0);
  await expect(page.getByLabel("첨삭 메모")).toHaveCount(0);
  await expect(page.getByLabel("질문 목록")).not.toContainText("첨삭");
  expect(errs, "학생 링크 답 첨삭(색 층 · 390): 콘솔 오류 0건").toEqual([]);
});

test("입학요강을 누르고 답이 오기 전에 기출문제를 누르면, 늦게 온 입학요강 목록은 버림", async ({ page }) => {
  await page.goto(`/?student=${encodeURIComponent(S.link)}`);
  let go = () => {}; const held = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => { const b = r.request().postData() ?? ""; if (b.includes('"stuMatList"') && b.includes('"guide"')) await held; await r.fallback(); });
  await nav(page, "입학요강").click(); await nav(page, "기출문제").click();
  const card = page.getByLabel("기출문제 목록"); await expect(card.locator(".loading")).toHaveCount(0); const before = await card.innerText();
  const late = page.waitForResponse((x) => (x.request().postData() ?? "").includes('"guide"')); go(); await late; await page.waitForTimeout(300);
  expect(await card.innerText(), "기출문제 자리는 그대로").toBe(before);
  await nav(page, "입학요강").click(); await expect(page.getByLabel("입학요강 목록").locator(".stu-files li").first()).toBeVisible();
});
test("입학요강·지난 입학시험·사용안내: 목록(보기만) · 매뉴얼 문구", async ({ page }) => {
  await openStu(page);
  await nav(page, "입학요강").click();
  await expect(page.getByRole("heading", { name: "입학요강 목록" })).toBeVisible();
  await expect(page.getByRole("button", { name: "2028_가상링크과고_요강.pdf 보기" })).toBeVisible();
  await expect(page.getByRole("button", { name: /내려받기|업로드|올리기|숨기기/ })).toHaveCount(0);
  await clean(page, "입학요강");
  await shot(page, "09_입학요강");
  // [보기] = 새 창이 아니라 화면 안 창(옛 과학고 학생 모드와 같음). 좁은 휴대폰 폭에서도 가로로 넘치지 않음
  await page.route(`${WEB}/__fake_pdf/**`, (r) => r.fulfill({ status: 200, contentType: "application/pdf", body: fakePdf(2), headers: { "access-control-allow-origin": "*" } }));
  await page.route(API, (r) => ((r.request().postData() ?? "").includes('"stuMatUrl"') ? r.fulfill({ json: { ok: true, url: `${WEB}/__fake_pdf/stu.pdf`, seconds: 600 } }) : r.fallback()));
  const pops: string[] = [];
  page.on("popup", (p) => pops.push(p.url()));
  await page.getByRole("button", { name: "2028_가상링크과고_요강.pdf 보기" }).click();
  const view = dlg(page, "2028_가상링크과고_요강.pdf");
  await expect(view.getByRole("document").getByRole("img", { name: "1쪽 / 2쪽" })).toHaveAttribute("data-drawn", "1", { timeout: 15_000 });
  await expect(view.getByRole("button", { name: "새 창으로 열기" })).toBeVisible();
  expect(pops).toEqual([]);
  await clean(page, "입학요강 보기 창");
  const was = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, "09b_입학요강_보기창_390");
  await page.setViewportSize(was);
  await page.keyboard.press("Escape");
  await expect(view).toHaveCount(0);
  await nav(page, "기출문제").click();
  await expect(page.getByText("파일이 없습니다.")).toBeVisible();
  await nav(page, "사용안내").click();
  await expect(page.getByRole("heading", { name: "학생 시스템 이용 매뉴얼" })).toBeVisible();
  await expect(page.locator(".stu-guide")).toContainText("2. 면접 예상질문 직접 답 쓰기 (중요)");
  await page.getByRole("heading", { name: "2. 면접 예상질문 직접 답 쓰기 (중요)" }).scrollIntoViewIfNeeded();
  await prShot(page, 904, "student-help");
  await expect(page.locator(".stu-guide"), "크롬 권장 글은 경고 띠에서 사용안내로 옮김(항목 170 A11)").toContainText("크롬(Chrome) 브라우저에서 쓰는 것이 가장 편합니다");
  await clean(page, "사용안내");
  await shot(page, "10_사용안내");
});

test("선생님이 로그인한 브라우저에서 열어도 학생 화면만 · 학생용 동작만 부름", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const acts = await openStu(page);
  await expect(page.getByRole("navigation", { name: "학생 메뉴" })).toBeVisible();
  await expect(page.locator(".top, .side")).toHaveCount(0);
  await nav(page, "예상질문 연습").click();
  await nav(page, "자소서").click();
  expect(acts.length).toBeGreaterThan(0);
  expect(acts.every((a) => a.startsWith("stu") || a === "brandGet"), `학생용 동작과 로고(로그인 없이 주는 brandGet)만: ${acts.join(",")}`).toBe(true);
});

// #163 검수 L2: 좁은 화면 차림 기준을 600 → 767px 로 옮겼다 — 그 경계 양쪽(768·900px)에서 첫 화면·쓰는 창이 넘치지 않는지
test("중간 폭(768·900px): 첫 화면·쓰는 창 · 옆으로 밀리지 않음", async ({ page }) => {
  await openStu(page);
  for (const w of [768, 900]) {
    await page.setViewportSize({ width: w, height: 900 });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(await wide(), `${w}: 첫 화면`).toBe(true);
    await clean(page, `첫 화면 ${w}`);
    await shot(page, `11m_첫화면_${w}`);
    await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
    await expect(page.getByLabel("자소서 글")).toBeVisible();
    expect(await wide(), `${w}: 쓰는 창`).toBe(true);
    await shot(page, `12m_쓰는창_${w}`);
    await page.getByRole("button", { name: "← 닫기" }).click();
  }
});

test("휴대폰 너비(390px): 첫 화면·쓰는 창·연습 창이 한 칸 · 옆으로 밀리지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errs = await watchErrors(page);
  await openStu(page);
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(await wide(), "첫 화면").toBe(true);
  await shot(page, "11_첫화면_390");
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(page.getByLabel("자소서 글")).toBeVisible();
  const [a, b] = [await page.getByLabel("자소서 쓰는 칸").boundingBox(), await page.getByLabel("학생 메모", { exact: true }).boundingBox()];
  expect(b!.y, "메모가 쓰는 칸 아래로").toBeGreaterThan(a!.y + a!.height - 1);
  expect(await wide(), "쓰는 창").toBe(true);
  await shot(page, "12_쓰는창_390");
  await page.getByRole("button", { name: "← 닫기" }).click();
  await page.getByRole("button", { name: "보기", exact: true }).click();
  await expect(page.locator(".ev-meta")).toBeVisible();
  await clean(page, "뷰어 390(날짜 가운데 꺾임 없음)");
  await shot(page, "12b_뷰어_390");
  await page.getByRole("button", { name: "← 닫기" }).click();
  await nav(page, "예상질문 연습").click();
  await page.getByLabel("내 예상질문 연습").getByRole("button", { name: "연습하기" }).click();
  await expect(page.getByLabel("내 답")).toBeVisible();
  expect(await wide(), "연습 창").toBe(true);
  await clean(page, "연습 창 390");
  await shot(page, "13_연습창_390");
  expect(errs, "학생 링크 390: 콘솔 오류 0건").toEqual([]);
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});
