// 저장 중 이어 쓴 글(고칠 것 29번, 12-27): 저장 단추를 누르고 답이 늦게 오는 동안 더 쓴 글이 '저장했습니다'와 함께 창이 닫히며(칸이 덮이며) 사라지지 않는다.
//   입시 영역에서 글을 써 넣고 [저장]을 누르는 곳마다 같은 길 셋: ① 그냥 저장(원래 되던 길) ② 답이 600ms 늦는 동안 더 씀 → 글이 남고 알림 ③ [저장] 한 번 더 → 서버에 더 쓴 글 · 창 닫힘.
//   자료는 모두 지어낸 가상 자료(시험 DB). 입시 영역은 이 시험 DB 에서만 켠다. AI 는 부르지 않는다.
import { execFileSync } from "node:child_process";
import { expect as base, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 300_000 });
const expect = base.configure({ timeout: 30_000 });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const S: J = {}, LATE = 600, OWNER = "owner@test.kr";
const SCH = "가상이어과고", Q1 = "가상 동기", TXT = "가상 학생이 쓴 지어낸 글입니다. 탐구를 좋아해서 가상 실험을 했습니다.", ANS = "가상 학생의 지어낸 답 하나";
const MORE = "저장하는 동안 더 고친 내용은 아직 저장 전입니다";
const shot = shooter("form_more");
const call = (rq: APIRequestContext, action: string, body: J = {}, ws = "weiz") => apiCall(rq, action, body, S.owner, ws);
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const one = async (q: Promise<J[]>): Promise<string> => String((await q)[0]?.v ?? "");

interface Case {
  action: string;
  /** 창 열기(칸만 있는 화면은 없음) */
  open?: () => Promise<void>;
  /** 창(칸만 있는 화면은 없음 — 닫히지 않음) */
  box?: Locator; field: Locator; save: Locator; stored: () => Promise<string>;
  /** 넣을 글 셋(보통 저장 · 누른 때 · 더 쓴 것) */
  v: [string, string, string]; pic?: string;
}
async function walk(page: Page, c: Case): Promise<void> {
  let ms = 0;
  // 저장 뒤 목록을 새로 받는 것까지 끝난 뒤에 다시 연다
  const on = new Set<unknown>();
  page.on("request", (q) => { if (q.url() === API) on.add(q); });
  for (const e of ["requestfinished", "requestfailed"] as const) page.on(e as "requestfinished", (q) => { on.delete(q); });
  const quiet = async () => { await page.waitForTimeout(200); await expect.poll(() => on.size, { timeout: 30_000 }).toBe(0); await page.waitForTimeout(200); };
  await page.route(API, async (r) => { // 서버는 바로 저장하고 답만 늦게(느린 인터넷)
    if (!ms || !(r.request().postData() ?? "").includes(`"action":"${c.action}"`)) return r.fallback();
    const res = await r.fetch(); await new Promise((ok) => setTimeout(ok, ms)); await r.fulfill({ response: res });
  });
  const press = async () => { await expect(c.save).toBeEnabled(); await c.save.click(); };
  const shut = async () => { if (c.box) await expect(c.box, "저장하면 창이 닫힘").toHaveCount(0); };
  // ① 원래 되던 길
  await c.open?.();
  await c.field.fill(c.v[0]);
  await press(); await shut();
  await expect.poll(c.stored, "보통 저장").toBe(c.v[0]);
  await quiet();
  // ② 답이 늦는 동안 더 씀
  await c.open?.();
  await expect(c.field).toHaveValue(c.v[0]);
  await expect(c.save).toBeEnabled();
  await c.field.fill(c.v[1]);
  ms = LATE;
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes(`"action":"${c.action}"`)), back = page.waitForResponse((q) => (q.request().postData() ?? "").includes(`"action":"${c.action}"`));
  await c.save.click(); await sent;
  await c.field.fill(c.v[2]);
  await back; ms = 0;
  await page.waitForTimeout(500);
  await expect(c.field, "더 쓴 글이 남음").toHaveValue(c.v[2]);
  await expect(page.getByText(MORE).first(), "아직 저장 전이라고 알림").toBeVisible();
  expect(await c.stored(), "서버 = 누른 때의 글").toBe(c.v[1]);
  if (c.pic) await shot(page, c.pic);
  // ③ 한 번 더
  await press(); await shut();
  await expect.poll(c.stored, "더 쓴 글도 저장").toBe(c.v[2]);
  await quiet();
  await page.unrouteAll({ behavior: "ignoreErrors" });
}

test("준비: 입시 영역 켜기(두 작업공간) · 가상 학생 · 문항 · 글 · 답 · 합격 사례 · 자료 · 모의면접 날짜", async ({ request }) => {
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`], { stdio: "inherit" });
  S.owner = await token(request, OWNER, "원장");
  const cs = (await call(request, "me")).centers as J[];
  for (const [ws, k] of [["weiz", "a"], ["yonsei", "b"]]) {
    S[k] = (await call(request, "studentSave", { name: `가상이어${k === "a" ? "갑" : "을"}`, center_id: cs.find((c) => c.workspace_id === ws).id, school_name: "가상중학교" }, ws)).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 }, ws);
    await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 지원 동기를 쓰세요.", limit_chars: 300, details: [] }] }, ws);
    S["t" + k] = ((await call(request, "admList", {}, ws)).rows as J[]).find((r) => r.student_id === S[k]).track_id;
    await call(request, "admProfileSave", { track_id: S["t" + k], ver: 0, target_school: SCH }, ws);
  }
  const g = await call(request, "admEssayGet", { track_id: S.ta });
  await call(request, "admEssaySave", { track_id: S.ta, base: g.base, items: [{ school: SCH, label: Q1, content: TXT }] });
  await db`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${S.ta}, 'record', ${db.json([{ qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 면접 질문", intention: "가상 의도", tailQuestions: [] }])}, 'test-model', ${OWNER})`;
  const title = ((await call(request, "admIqGet", { track_id: S.ta })).sets as J[] | undefined)?.[0]?.questions?.[0]?.title ?? "[가상 대분류 - 가상 중분류] 가상 소제목";
  S.title = title;
  const [f] = await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, parsed_text, created_by)
    values ('weiz', 'gifted_final', '가상합격생', '가상중학교', 'exemplars', 'weiz/more-1.pdf', 1000, 'done', '가상 글', ${OWNER}) returning id::int as id`;
  await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', ${f.id}, 'sci_research', 'text', 'gifted_final', '가상 사례 문장', ${OWNER})`;
  await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by) values ('weiz', 'guide', '', '가상 요강.pdf', 'materials', 'weiz/more-2.pdf', 1000, ${OWNER})`;
  await call(request, "admMockDaySave", { school_year: 2028, kind: "gifted", day_date: "2027-07-10", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["면접관 1"] });
});

for (const ws of ["yonsei", "weiz"]) test(`자소서 문항 고치기 창(${ws === "weiz" ? "작업공간 A" : "작업공간 B"}) · 새 학교도`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/essay/settings`);
  const box = dlg(page, "자소서 문항 고치기");
  const content = (name: string) => () => one(db`select q.content as v from admission.essay_questions q join admission.essay_schools s on s.id = q.school_id where s.workspace_id = ${ws} and s.school_name = ${name} order by q.sort limit 1`);
  await walk(page, { action: "admEssaySchoolSave", open: () => page.getByRole("button", { name: `${SCH} 기본 고치기` }).click(), box, field: box.getByLabel("1번 문항 내용"), save: box.getByRole("button", { name: "자소서 문항 저장" }),
    stored: content(SCH), v: ["가상 문항 하나", "가상 문항 둘", "가상 문항 둘에 이어 쓴 글"], pic: `문항_${ws}` });
  // 새 학교: 저장되는 동안 더 써도 학교가 둘 생기지 않고 이어 저장
  await page.getByRole("button", { name: /^\+ .* 추가$/ }).click();
  await box.getByLabel(/^(학교|과학고)명$/).fill("가상새로고");
  await box.getByLabel("1번 항목명").fill("가상 항목"); await box.getByLabel("1번 문항 내용").fill("가상 새 문항");
  await page.route(API, async (r) => { if (!(r.request().postData() ?? "").includes('"admEssaySchoolSave"')) return r.fallback(); const x = await r.fetch(); await new Promise((ok) => setTimeout(ok, LATE)); await r.fulfill({ response: x }); });
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes('"admEssaySchoolSave"'));
  await box.getByRole("button", { name: "자소서 문항 저장" }).click(); await sent;
  await box.getByLabel("1번 문항 내용").fill("가상 새 문항에 이어 쓴 글");
  await expect(box.getByTestId("typed-more")).toBeVisible();
  await box.getByRole("button", { name: "자소서 문항 저장" }).click();
  await expect(box).toHaveCount(0);
  expect(await content("가상새로고")()).toBe("가상 새 문항에 이어 쓴 글");
  expect(await one(db`select count(*)::int as v from admission.essay_schools where workspace_id = ${ws} and school_name = '가상새로고'`)).toBe("1");
});

test("문자 추가 안내 · 목표 점수(창이 아닌 칸)", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/apply/settings");
  const sms = page.getByLabel("문자 추가 안내", { exact: true }).filter({ has: page.locator("textarea") });
  await walk(page, { action: "admSmsNoticeSave", field: sms.locator("textarea"), save: sms.getByRole("button", { name: "저장" }),
    stored: () => one(db`select value #>> '{}' as v from core.settings where key = 'admission_sms_notice'`), v: ["가상 안내 하나", "가상 안내 둘", "가상 안내 둘에 이어 씀"] });
  await page.goto("/#/weiz/record/settings");
  const sc = page.getByLabel("목표 점수와 구간 기준");
  await walk(page, { action: "admScoringSave", field: sc.getByLabel("목표 점수"), save: sc.getByRole("button", { name: "저장", exact: true }),
    stored: () => one(db`select value ->> 'target' as v from core.settings where key = 'admission_scoring'`), v: ["311", "312", "313"] });
});

test("첨삭 메모: 자소서 · 예상질문 답(고치기) — 새로 달기도 두 개가 되지 않음", async ({ page, request }) => {
  await openAs(page, OWNER, `/#/weiz/essay/${S.a}/${S.ta}`);
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  await expect(ta).toHaveValue(TXT, { timeout: 15_000 });
  await page.getByRole("tab", { name: /첨삭/ }).click();
  await ta.evaluate((el: HTMLTextAreaElement) => { const s = el.value.indexOf("가상 실험"); el.focus(); el.setSelectionRange(s, s + 5); el.dispatchEvent(new Event("mouseup", { bubbles: true })); });
  await page.getByRole("button", { name: "색·메모 달기" }).click();
  const add = dlg(page, "첨삭 달기"), memo = add.getByLabel(/^메모/);
  await page.route(API, async (r) => { if (!(r.request().postData() ?? "").includes('"admAnnotSave"')) return r.fallback(); const x = await r.fetch(); await new Promise((ok) => setTimeout(ok, LATE)); await r.fulfill({ response: x }); });
  await memo.fill("가상 메모");
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes('"admAnnotSave"'));
  await add.getByRole("button", { name: "저장" }).click(); await sent;
  await memo.fill("가상 메모에 이어 씀");
  await expect(add.getByTestId("typed-more")).toBeVisible();
  await page.waitForTimeout(500);
  const list = page.waitForResponse((q) => (q.request().postData() ?? "").includes('"admEssayGet"'));
  await add.getByRole("button", { name: "저장" }).click();
  await expect(add).toHaveCount(0);
  await (await list).finished(); await page.waitForTimeout(500); // 새 판 번호가 온 목록에서 고친다
  expect(await db`select memo from admission.annotations where track_id = ${S.ta}`).toEqual([{ memo: "가상 메모에 이어 씀" }]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  const ed = dlg(page, "첨삭 고치기");
  await walk(page, { action: "admAnnotSave", open: () => page.locator(".ps-alist li").getByRole("button", { name: /고치기|수정/ }).click(), box: ed, field: ed.getByLabel(/^메모/), save: ed.getByRole("button", { name: "저장" }),
    stored: () => one(db`select memo as v from admission.annotations where track_id = ${S.ta}`), v: ["가상 메모 하나", "가상 메모 둘", "가상 메모 둘에 이어 씀"] });
  // 예상질문 답
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.ta}, 'record', ${S.title}, ${ANS})`;
  await call(request, "admIqAnnotSave", { track_id: S.ta, kind: "record", question_title: S.title, quote: "답 하나", occurrence: 0, color: "blue", memo: "가상 답 메모" });
  await page.goto(`/#/weiz/interview/${S.a}/${S.ta}`); await page.reload();
  await walk(page, { action: "admIqAnnotSave", open: () => page.getByLabel("첨삭 메모").getByRole("button", { name: "고치기" }).click(), box: ed, field: ed.getByLabel(/^메모/), save: ed.getByRole("button", { name: "저장" }),
    stored: () => one(db`select memo as v from admission.interview_annotations where track_id = ${S.ta}`), v: ["가상 답 메모 하나", "가상 답 메모 둘", "가상 답 메모 둘에 이어 씀"] });
});

test("입시 정보 창(두 작업공간)", async ({ page }) => {
  for (const [ws, t, lab, col] of [["weiz", S.ta, "수학 담당 선생님", "math_teacher"], ["yonsei", S.tb, "담당 선생님", "teacher_name"]] as const) {
    await openAs(page, OWNER, `/#/${ws}/apply`);
    const box = dlg(page, "입시 정보");
    await walk(page, { action: "admProfileSave", open: () => page.getByRole("button", { name: /입시 정보 고치기$/ }).click(), box, field: box.getByLabel(lab, { exact: true }), save: box.getByRole("button", { name: "저장" }),
      stored: () => one(db`select ${db(col)} as v from admission.profiles where track_id = ${t}`), v: ["가상 갑", "가상 을", "가상 을 병"] });
  }
});

test("합격 사례 글 · 원본 이름 · 입학요강 파일 이름 · 모의면접 날짜", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/record/exemplars");
  let box = dlg(page, "사례 고치기");
  await walk(page, { action: "admExUpdate", open: () => page.getByLabel("저장된 합격 사례").locator("tbody tr").getByRole("button", { name: "고치기" }).click(), box, field: box.getByLabel("고칠 내용"), save: box.getByRole("button", { name: "저장" }),
    stored: () => one(db`select content as v from admission.exemplars where workspace_id = 'weiz'`), v: ["가상 사례 문장 하나", "가상 사례 문장 둘", "가상 사례 문장 둘에 이어 씀"] });
  box = dlg(page, "이름·학교 고치기");
  await walk(page, { action: "admExFileSave", open: () => page.getByLabel("보관된 원본 PDF").getByRole("button", { name: "이름·학교 고치기" }).click(), box, field: box.getByLabel("합격자 이름"), save: box.getByRole("button", { name: "저장" }),
    stored: () => one(db`select display_name as v from admission.exemplar_files where workspace_id = 'weiz'`), v: ["가상합격하나", "가상합격둘", "가상합격둘셋"] });
  await page.goto("/#/weiz/apply/materials");
  box = dlg(page, "파일 고치기");
  await walk(page, { action: "admMatSave", open: () => page.getByRole("button", { name: /^가상 .*고치기$/ }).click(), box, field: box.getByLabel("파일 이름"), save: box.getByRole("button", { name: "저장" }),
    stored: () => one(db`select file_name as v from admission.materials where workspace_id = 'weiz'`), v: ["가상 요강 하나.pdf", "가상 요강 둘.pdf", "가상 요강 둘 고침.pdf"] });
  await page.goto("/#/weiz/interview/mock");
  box = dlg(page, "날짜 고치기");
  await walk(page, { action: "admMockDaySave", open: () => page.locator('[data-act="mock-day-edit"]').click(), box, field: box.getByLabel("면접관", { exact: true }), save: box.getByRole("button", { name: "저장" }),
    stored: () => one(db`select array_to_string(interviewers, ', ') as v from admission.mock_interview_days where workspace_id = 'weiz'`), v: ["가상 면접관 갑", "가상 면접관 을", "가상 면접관 을, 가상 면접관 병"] });
});

test("작업공간 B 점수 넣기(보고 글)", async ({ page }) => {
  await openAs(page, OWNER, `/#/yonsei/record/${S.b}`);
  const f = page.getByLabel("점수 넣기", { exact: true });
  await f.getByLabel("영어 2학년 1학기").selectOption("A");
  await walk(page, { action: "admForeignSave", field: f.getByLabel("총평"), save: page.getByRole("button", { name: "점수 저장" }),
    stored: () => one(db`select coalesce(report_md, '') as v from admission.diagnoses where student_id = ${S.b} order by id desc limit 1`), v: ["가상 보고 하나", "가상 보고 둘", "가상 보고 둘에 이어 씀"] });
});
