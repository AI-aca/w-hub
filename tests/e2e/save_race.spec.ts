// 저장이 도는 동안의 누름 · 글이 버려지지 않는가(총괄 task_f36c2d2e3540 — PR 411 의 응시 화면 흠과 같은 꼴을 사이트 전체에서).
//   서버 저장을 2초 늦춰(느린 연결) 그 사이에 학생 · 선생님이 하던 일을 그대로 한다.
//   · 온라인 진단 응시: 단답 글 → 곧바로 다음 문항 · 복수 정답 둘 · 한 정답 · 서술형 글 → 곧바로 [제출] — 제출된 답(DB)이 화면에서 한 그대로인가
//   · 학생 링크 자소서: [저장하기] 뒤 저장이 도는 동안 더 쓴 글이 저장이 끝난 뒤에도 칸에 남는가(고치기 전: 저장한 글로 되돌아가 더 쓴 글이 사라짐)
//   · 학생 링크 공통과제 답 · 선생님 자소서 편집창: 위와 같음
//   · 학생 링크 메모 · 예상질문 답, 입시 설정 공통면접질문, 일일보고 설정: 위와 같음(내신 새 줄 일의 같은 꼴 찾기, 12-27)
// 자료는 모두 가상. 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";
import { calYear } from "./naesin_year";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000, viewport: { width: 1707, height: 960 } });
const WS = "yonsei", YR = calYear + 2;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
const S: J = {};
const NAME = "가상늦음갑", SCH = "가상늦음외고", Q1 = "가상 지원 동기", TAKER = "가상늦음응시";
const call = (rq: Parameters<typeof token>[0], action: string, body: J = {}) => apiCall(rq, action, body, S.owner, WS);
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/save_race`;
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.chip.wsname{font-size:0}.chip.wsname::after{font-size:12px;content:'작업공간 B'}" });
async function shot(page: Page, name: string) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); }
/** 이 동작들의 서버 저장을 ms 늦춘다(느린 연결) */
async function slow(page: Page, actions: string[], ms = 2000) {
  await page.route(API, async (r) => {
    const a = /"action":"([^"]+)"/.exec(r.request().postData() ?? "")?.[1] ?? "";
    if (actions.includes(a)) await new Promise((ok) => setTimeout(ok, ms));
    await r.continue();
  });
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area in ('admission', 'bank', 'scores_diag', 'daily') and workspace_id = '${WS}'`);
});
test.afterAll(async () => { await db.end(); });

test("준비: 가상 학생 하나(지원학교 · 문항 · 공통과제 · 학생 링크) · 시험지 하나(단답 · 복수 정답 · 한 정답 · 서술형) · 입장 코드", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: "", include_spaces: true, questions: [{ label: Q1, content: "가상 문항", limit_chars: 800, details: [] }] });
  S.sid = (await call(request, "studentSave", { name: NAME, center_id: cid, school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.sid, school_year: YR });
  S.tid = ((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.sid)!.track_id;
  await call(request, "admProfileSave", { track_id: S.tid, target_school: SCH, ver: 0 });
  await call(request, "admAsgSave", { school_year: YR, sig: "", items: [{ label: "공통과제 1", content: "가상 과제 하나" }] });
  S.link = (await call(request, "admLink", { track_id: S.tid })).token;
  const pid = (await call(request, "bankPaperSave", { client_key: `sr${Date.now()}p`, values: { name: "가상 늦음 시험지", classification: "A", target_grade: "중2", time_limit_min: 30 } })).id;
  for (const [i, v] of [
    { section: "Reading", qtype: "주관형", difficulty: "중", score: 2, title_html: "가상 단답 질문", answer: "apple" },
    { section: "Grammar", qtype: "객관형", difficulty: "중", score: 2, title_html: "가상 복수 정답 질문", choices: ["가상 가", "가상 나", "가상 다"], answer: "1,2" },
    { section: "Vocabulary", qtype: "객관형", difficulty: "하", score: 1, title_html: "가상 한 정답 질문", choices: ["가상 하나", "가상 둘"], answer: "2" },
    { section: "Writing", qtype: "주관형", difficulty: "상", score: 4, title_html: "가상 서술형 질문", answer: "", model_answer: "가상 모범" },
  ].entries()) await call(request, "bankQuestionSave", { paper_id: pid, client_key: `sr${Date.now()}q${i}`, values: v });
  S.code = (await call(request, "diagSessionIssue", { client_key: `sr${Date.now()}c`, paper_id: pid, taker_name: TAKER, grade: "중2", class_name: "" })).code;
});

test("온라인 진단 응시(답 저장 2초 늦춤): 단답 → 곧바로 넘김 · 복수 정답 둘 · 한 정답 · 서술형 → 곧바로 제출 — 제출된 답 = 한 그대로", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.goto("/?diag=1");
  await page.getByLabel("입장 코드", { exact: true }).fill(S.code);
  await page.getByLabel("이름", { exact: true }).fill(TAKER);
  await page.getByRole("button", { name: "입장" }).click();
  await page.getByRole("region", { name: "응시자 확인" }).getByRole("button", { name: "시험 시작" }).click();
  await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  await slow(page, ["diagSave"]);
  const go = (n: number) => page.getByRole("navigation", { name: "문항 번호" }).getByRole("button", { name: new RegExp(`^${n}번`) }).click();
  await go(1);
  await page.getByLabel("1번 답").fill("apple");
  await go(2); // 쓴 바로 뒤 넘김
  const g2 = page.getByRole("group", { name: /^2번 보기/ });
  await g2.getByRole("checkbox", { name: /가상 가/ }).check();
  await g2.getByRole("checkbox", { name: /가상 나/ }).check(); // 첫째 고르기의 저장이 도는 중
  await go(3);
  await page.getByRole("radiogroup", { name: "3번 보기" }).getByRole("radio", { name: /가상 둘/ }).check(); // 같은 자리 보기 · 앞 저장이 도는 중
  await go(4);
  await page.getByLabel("4번 답").fill("가상 서술형 답입니다. 마지막에 쓴 글.");
  await page.locator(".dx-bar").getByRole("button", { name: "제출" }).click(); // 저장이 도는 중에 곧바로 제출
  await page.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(page.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  const got = await db`select q.no::int as no, s.answer from assess.item_scores s join assess.items i on i.id = s.item_id join bank.questions q on q.id = i.bank_question_id
    join assess.diag_sessions d on d.attempt_id = s.attempt_id where d.taker_name = ${TAKER} order by q.no`;
  expect(got.map((r) => [r.no, r.answer]), "제출된 답").toEqual([[1, "apple"], [2, "1,2"], [3, "2"], [4, "가상 서술형 답입니다. 마지막에 쓴 글."]]);
  const [st] = await db`select a.status from assess.attempts a join assess.diag_sessions d on d.attempt_id = a.id where d.taker_name = ${TAKER}`;
  expect(st.status).toBe("submitted");
});

test("학생 링크 자소서(저장 2초 늦춤): [저장하기] 뒤 저장이 도는 동안 더 쓴 글이 저장 뒤에도 칸에 남음", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(S.link)}`);
  await idle(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  const ta = page.getByLabel("자소서 글");
  await ta.fill("가상 첫 글.");
  await slow(page, ["stuEssaySave"]);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await ta.fill("가상 첫 글. 저장 중에 더 쓴 글.");
  // 더 쓴 글이 남았으므로 '전체 저장 완료'가 아니라, 더 쓴 글은 아직 저장 전이라는 알림
  await expect(page.locator("#toasts")).toContainText("저장했습니다. 저장하는 동안 더 쓴 글은 아직 저장 전입니다.");
  await expect(page.locator("#toasts"), "전체 저장 완료로 읽히는 알림 없음").not.toContainText("전체 문항의 저장이 성공적으로 완료되었습니다.");
  await idle(page);
  await page.waitForTimeout(1000); // 저장 뒤 다시 읽기까지 그려진 뒤
  await expect(ta, "저장 중에 더 쓴 글이 남음").toHaveValue("가상 첫 글. 저장 중에 더 쓴 글.");
  await expect(page.getByText("고침(저장 전)", { exact: true })).toBeVisible();
  await shot(page, "01_학생자소서_저장중_더쓴글_남음");
  // 남은 글을 다시 저장하면 서버에도 들어감
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(page.locator("#toasts .toast").last()).toContainText("전체 문항의 저장이 성공적으로 완료되었습니다.");
  await page.reload(); await idle(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(page.getByLabel("자소서 글")).toHaveValue("가상 첫 글. 저장 중에 더 쓴 글.");
});

test("학생 링크 공통과제(저장 2초 늦춤): [답 저장하기] 뒤 저장이 도는 동안 더 쓴 답이 남음", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(S.link)}`);
  await idle(page);
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click();
  await page.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click();
  const ta = page.getByLabel("공통과제 1 내 답");
  await ta.fill("가상 과제 답.");
  await slow(page, ["stuAsgSave"]);
  await page.getByRole("button", { name: "답 저장" }).click();
  await ta.fill("가상 과제 답. 저장 중에 더 쓴 답.");
  await expect(page.locator("#toasts")).toContainText("답을 저장했습니다.");
  await page.waitForTimeout(1000); // 저장 뒤 그려진 뒤
  await expect(ta, "저장 중에 더 쓴 답이 남음").toHaveValue("가상 과제 답. 저장 중에 더 쓴 답.");
  await shot(page, "02_학생공통과제_저장중_더쓴답_남음");
  await expect.poll(async () => (await db`select answer from admission.assignment_answers where track_id = ${S.tid}`).map((x) => x.answer)).toEqual(["가상 과제 답."]);
});

test("선생님 자소서 편집창(저장 2초 늦춤): [저장하기] 뒤 저장이 도는 동안 더 쓴 글이 남음", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/essay/${S.sid}/${S.tid}`);
  await idle(page);
  const ta = page.getByLabel("자소서 글");
  await expect(ta).toHaveValue("가상 첫 글. 저장 중에 더 쓴 글.");
  await ta.fill("가상 선생님이 고친 글.");
  await slow(page, ["admEssaySave"]);
  await page.locator(".head").getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click();
  await ta.fill("가상 선생님이 고친 글. 저장 중에 더 고침.");
  await expect(page.locator("#toasts")).toContainText("저장했습니다.");
  await expect.poll(async () => (await db`select count(*)::int as n from admission.essays where track_id = ${S.tid} and content = ${"가상 선생님이 고친 글."}`)[0].n).toBe(1);
  await idle(page);
  await page.waitForTimeout(1000); // 저장 뒤 다시 읽기까지 그려진 뒤
  await expect(ta, "저장 중에 더 쓴 글이 남음").toHaveValue("가상 선생님이 고친 글. 저장 중에 더 고침.");
  await shot(page, "03_선생님편집창_저장중_더쓴글_남음");
});

test("학생 링크 메모(저장 2초 늦춤): [메모 저장] 뒤 저장이 도는 동안 더 쓴 메모가 남음 → 다시 저장하면 서버에도", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(S.link)}`);
  await idle(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  const ta = page.getByLabel("학생 메모 글");
  await ta.fill("가상 메모.");
  await slow(page, ["stuMemoSave"]);
  const reread = page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes('"stuEssayGet"'));
  await page.getByRole("button", { name: "메모 저장" }).click();
  await ta.fill("가상 메모. 저장 중에 더 쓴 메모.");
  await expect(page.locator("#toasts")).toContainText("메모를 저장했습니다. 저장하는 동안 더 쓴 글은 아직 저장 전입니다.");
  await (await reread).finished();
  await page.waitForTimeout(1000); // 다시 읽은 것이 그려진 뒤
  await expect(ta, "저장 중에 더 쓴 메모가 남음").toHaveValue("가상 메모. 저장 중에 더 쓴 메모.");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("#toasts .toast").last()).toHaveText(/메모를 저장했습니다\.(?! 저장하는)/);
  await page.reload(); await idle(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(page.getByLabel("학생 메모 글")).toHaveValue("가상 메모. 저장 중에 더 쓴 메모.");
});

test("학생 링크 예상질문 답(저장 2초 늦춤): [답 저장] 뒤 저장이 도는 동안 더 쓴 답이 남음 → 다시 저장하면 서버에도", async ({ page }) => {
  test.setTimeout(300_000);
  const qs = [{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 면접 질문입니다?", intention: "가상 의도", tailQuestions: [] }];
  await db`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${S.tid}, 'ps', ${db.json(qs)}, 'test-model', 'owner@test.kr')`;
  const ans = async () => (await db`select answer from admission.interview_answers where track_id = ${S.tid} and kind = 'ps'`).map((x) => x.answer);
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(S.link)}`);
  await idle(page);
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click();
  await page.locator(".card, li, tr, div").filter({ hasText: /자소서로 만든/ }).last().waitFor();
  await page.getByRole("button", { name: "연습하기" }).last().click();
  const ta = page.getByLabel("내 답", { exact: true });
  await ta.fill("가상 답.");
  await slow(page, ["stuIqSave"]);
  const save = async () => { await page.getByRole("button", { name: "답 저장" }).click(); await dlg(page, "답 저장").getByRole("button", { name: "저장" }).click(); };
  await save();
  await ta.fill("가상 답. 저장 중에 더 쓴 답.");
  await expect(page.locator("#toasts")).toContainText("저장했습니다. 저장하는 동안 더 쓴 답은 아직 저장 전입니다.");
  await page.waitForTimeout(500);
  await expect(ta, "저장 중에 더 쓴 답이 남음").toHaveValue("가상 답. 저장 중에 더 쓴 답.");
  expect(await ans()).toEqual(["가상 답."]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await save();
  await expect.poll(ans).toEqual(["가상 답. 저장 중에 더 쓴 답."]);
});

/** 이 동작의 다음 저장 하나: 서버는 받아 저장하고, 화면은 답을 못 받음(연결 끊김) */
async function loseAnswer(page: Page, action: string): Promise<void> {
  let left = 1;
  await page.route(API, async (r) => {
    if (!left || !(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    left--; await r.fetch(); await r.abort();
  });
}
test("학생 링크: 저장의 답만 잃은 뒤 더 고쳐 저장해도 '먼저 저장했습니다'가 뜨지 않음(자소서 · 공통과제 · 예상질문) · '그래도 저장'을 고르는 사이 선생님이 또 저장하면 다시 물음", async ({ page, request }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(S.link)}`);
  await idle(page);
  const essay = async () => (await db`select writer, content from admission.essays where track_id = ${S.tid} order by id desc limit 1`)[0], clash = dlg(page, "다른 분이 먼저 저장했습니다");
  const save = async () => { await page.getByRole("button", { name: "저장", exact: true }).click(); await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click(); };
  // 자소서
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  const ta = page.getByLabel("자소서 글");
  await ta.fill("가상 답 잃은 글."); await loseAnswer(page, "stuEssaySave"); await save();
  await expect(page.locator(".savest").first()).toContainText("저장 안 됨");
  expect((await essay()).content, "서버에는 들어감").toBe("가상 답 잃은 글.");
  await ta.fill("가상 답 잃은 글. 더 씀."); await save();
  await expect(page.locator("#toasts")).toContainText("전체 문항의 저장이 성공적으로 완료되었습니다."); await expect(clash).toHaveCount(0);
  expect(await essay()).toEqual({ writer: "학생", content: "가상 답 잃은 글. 더 씀." });
  // 선생님이 먼저 저장 → 묻는 동안 선생님이 또 저장 → 다시 물음 → 취소하면 선생님 글이 지금 글
  const teacher = async (content: string) => call(request, "admEssaySave", { track_id: S.tid, base: (await call(request, "admEssayGet", { track_id: S.tid })).base, items: [{ school: SCH, label: Q1, content }], feedback: [] });
  await teacher("가상 선생님 하나"); await ta.fill("가상 학생이 이어 쓴 글."); await save(); await expect(clash).toBeVisible();
  await teacher("가상 선생님 둘"); const again = page.waitForResponse((x) => (x.request().postData() ?? "").includes('"action":"stuEssaySave"'));
  await clash.getByRole("button", { name: "그래도 저장" }).click(); expect((await (await again).json()).ok).toBe(false);
  await expect(clash, "그사이 또 저장됐으면 다시 물음").toBeVisible(); expect((await essay()).content).toBe("가상 선생님 둘");
  await shot(page, "07_그래도저장_다시물음");
  await clash.getByRole("button", { name: "그래도 저장" }).click();
  await expect.poll(essay).toEqual({ writer: "학생", content: "가상 학생이 이어 쓴 글." });
  await page.getByRole("button", { name: "← 닫기" }).click();
  // 공통과제
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click();
  await page.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click();
  const asg = page.getByLabel("공통과제 1 내 답"), asgNow = async () => (await db`select answer from admission.assignment_answers where track_id = ${S.tid}`)[0].answer;
  await asg.fill("가상 과제 답 잃음."); await loseAnswer(page, "stuAsgSave"); await page.getByRole("button", { name: "답 저장" }).click();
  await expect(page.locator(".savest").first()).toContainText("저장 안 됨"); expect(await asgNow()).toBe("가상 과제 답 잃음.");
  await asg.fill("가상 과제 답 잃음. 더 씀."); await page.getByRole("button", { name: "답 저장" }).click();
  await expect.poll(asgNow).toBe("가상 과제 답 잃음. 더 씀."); await expect(page.getByText("다른 창에서 먼저 저장한 답이 있습니다.")).toHaveCount(0);
  await page.getByRole("button", { name: "← 닫기" }).click();
  // 예상질문 답(앞 시험이 넣은 질문)
  await page.getByRole("button", { name: "연습하기" }).last().click();
  const iq = page.getByLabel("내 답", { exact: true }), iqNow = async () => (await db`select answer from admission.interview_answers where track_id = ${S.tid} and kind = 'ps'`)[0].answer;
  const saveIq = async () => { await page.getByRole("button", { name: "답 저장" }).click(); await dlg(page, "답 저장").getByRole("button", { name: "저장" }).click(); };
  await iq.fill("가상 질문 답 잃음."); await loseAnswer(page, "stuIqSave"); await saveIq();
  await expect(page.locator(".savest").first()).toContainText("저장 안 됨"); expect(await iqNow()).toBe("가상 질문 답 잃음.");
  await iq.fill("가상 질문 답 잃음. 더 씀."); await saveIq();
  await expect.poll(iqNow).toBe("가상 질문 답 잃음. 더 씀."); await expect(page.getByLabel("저장 충돌")).toHaveCount(0);
});

test("입시 설정 공통면접질문(저장 2초 늦춤): [저장] 뒤 저장이 도는 동안 더 고친 질문이 새로 받은 글로 덮이지 않음 → 다시 저장하면 서버에도", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/interview/settings`);
  await idle(page);
  await page.getByRole("tablist", { name: "면접 설정 갈래" }).getByRole("tab", { name: "공통면접질문" }).click();
  const ciq = page.getByRole("main").getByLabel("공통면접질문", { exact: true });
  await ciq.getByRole("button", { name: "+ 1문항" }).click();
  const q = ciq.getByLabel("1번째 질문", { exact: true });
  await q.fill("가상 공통 질문");
  await slow(page, ["admCiqSave"]);
  const reread = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"admCiqGet"'));
  await ciq.getByRole("button", { name: "저장", exact: true }).click();
  await q.fill("가상 공통 질문을 더 고침");
  await (await reread).finished();
  await page.waitForTimeout(500);
  await expect(q, "저장 중에 더 고친 질문이 남음").toHaveValue("가상 공통 질문을 더 고침");
  await expect(ciq).toContainText("저장하는 동안 더 고친 내용은 아직 저장 전입니다.");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await ciq.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "질문 삭제").getByRole("button", { name: "저장" }).click(); // 앞 글이 바뀌므로 먼저 묻는다
  await expect(ciq.getByRole("status")).toHaveText("저장했습니다.");
  await page.reload(); await idle(page);
  await page.getByRole("tablist", { name: "면접 설정 갈래" }).getByRole("tab", { name: "공통면접질문" }).click();
  await expect(page.getByRole("main").getByLabel("1번째 질문", { exact: true })).toHaveValue("가상 공통 질문을 더 고침");
});

test("일일보고 설정 유형 안내 글(저장 2초 늦춤): 칸을 떠나 저장이 도는 동안 돌아와 더 쓴 글이 남고, 떠나면 저장", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/daily/settings`);
  await idle(page);
  const ta = page.getByLabel("유형 안내 글"), st = page.locator(".hsave .savest, .savest").first();
  await slow(page, ["dailySettingsSave"]);
  await ta.fill("가상 안내.");
  await ta.blur();
  await ta.click();
  await page.keyboard.press("Control+End");
  const answered = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"dailySettingsSave"'));
  await page.keyboard.type(" 더 쓴 안내.");
  await (await answered).finished();
  await page.waitForTimeout(500);
  await expect(ta, "저장 중에 더 쓴 글이 남음").toHaveValue("가상 안내. 더 쓴 안내.");
  await ta.blur();
  await expect(st).toHaveText("저장 중…");
  await expect(st).toHaveText("저장됨");
  await page.reload(); await idle(page);
  await expect(page.getByLabel("유형 안내 글")).toHaveValue("가상 안내. 더 쓴 안내.");
});
