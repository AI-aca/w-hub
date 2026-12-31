// 저장 중 이어 쓴 글(고칠 것 34번) · 올리는 중에 저장(35번), 12-27: 온라인 진단의 문항 · 묶음 · 시험지 창, 설정 세 탭, 성적표 코멘트, 실전특강 과정 기준.
//   걸음은 more_kit 의 walk(그냥 저장 → 답이 늦는 동안 더 씀 → 한 번 더 저장). 짧은 창은 저장하는 동안 칸이 잠긴다(실패하면 풀리고 쓴 글은 그대로).
//   자료는 모두 지어낸 가상 자료(시험 DB). AI 는 부르지 않는다.
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs as open, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { lateAnswer, MORE, notSaved, walk } from "./more_kit";
import { testDb } from "./test_db";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 300_000 });
const expect = base.configure({ timeout: 30_000 });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const S: J = {}, OWNER = "owner@test.kr";
const shot = shooter("diag_more");
/** 느린 PC 에서 첫 화면이 15초를 넘길 때가 있어 더 기다림 */
const openAs = (page: Page, who: string, path: string) => open(page, who, path, 45_000);
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const one = async (q: Promise<J[]>): Promise<string> => String((await q)[0]?.v ?? "").replace(/<[^>]*>/g, "");
const url = (scr: string, q = "") => `/#/${WS}/diag/${scr}?p=${S.p.pid}${q}`;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const SND = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 1]);

test("준비: 가상 시험지 · 묶음 · 학급 · 응시 하나 · 과정", async ({ request }) => {
  S.T = await diagAccounts(request, "dx");
  S.p = await diagPaper(request, S.T.owner, "가상 이어 진단", 40);
  const d = (a: string, b: J, ws: string = WS) => apiCall(request, a, b, S.T.owner, ws);
  await d("bankBundleSave", { paper_id: S.p.pid, client_key: `e2e${Date.now()}b1`, values: { title: "가상 묶음", body_html: "가상 묶음 지문", question_ids: [S.p.q[0]], audio_max_play: 1 } });
  await d("diagClassesSave", { grade: "중3", stamp: "0", rows: [{ name: "가상갑반", is_below: false }, { name: "가상을반", is_below: false }] });
  S.att = await diagTake(request, S.T.de, S.p.pid, "가상이어응시", { [S.p.q[0]]: "2" }); // 이 응시는 중2 — 학급 설정은 응시가 없는 중3 이라 저장할 때 묻지 않음
  await d("classSetup", { kind: "course", name: "가상 이어과정" }, "weiz");
  S.course = (await d("classMeta", {}, "weiz")).courses[0].id;
  await d("classSetup", { kind: "term", course_id: S.course, name: "가상 학기" }, "weiz");
  S.term = (await d("classMeta", {}, "weiz")).terms[0].id;
});

test("문항 고치기 창: 지문 · 모범답안 · 새 문항은 하나만 생김", async ({ page }) => {
  await openAs(page, OWNER, url("questions"));
  const box = dlg(page, "4번 문항 고치기"), col = (c: string) => () => one(db`select ${db(c)} as v from bank.questions where id = ${S.p.q[3]}`);
  const open = () => page.getByRole("button", { name: "4번 고치기", exact: true }).click(), save = box.getByTestId("diag-q-save");
  await walk(page, { action: "bankQuestionSave", open, box, field: box.getByTestId("diag-q-passage"), rich: true, save, stored: col("passage_html"),
    v: ["가상 지문 하나", "가상 지문 둘", "가상 지문 둘에 이어 쓴 글"], pic: (p) => shot(p, "문항_지문") });
  await walk(page, { action: "bankQuestionSave", open, box, field: box.getByLabel("모범답안"), save, stored: col("model_answer"), v: ["가상 답 하나", "가상 답 둘", "가상 답 둘에 이어 쓴 글"] });
  // 새 문항
  await page.getByTestId("diag-q-new").click();
  const nq = dlg(page, "새 문항");
  await nq.getByTestId("diag-q-title").fill("가상 새 질문");
  await nq.getByTestId("diag-q-choice-1").fill("가상 보기"); await nq.getByLabel("보기 1 정답").check();
  let late = true;
  await lateAnswer(page, "bankQuestionSave", () => late);
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes('"bankQuestionSave"'));
  await nq.getByTestId("diag-q-save").click(); await sent;
  await nq.getByTestId("diag-q-passage").fill("가상 새 지문을 이어 씀");
  await expect(nq.getByTestId("typed-more")).toBeVisible();
  late = false;
  await expect(nq.getByTestId("diag-q-passage")).toHaveText("가상 새 지문을 이어 씀");
  await nq.getByTestId("diag-q-save").click();
  await expect(nq).toHaveCount(0);
  const rows = await db`select passage_html from bank.questions where paper_id = ${S.p.pid} and title_html like '%가상 새 질문%'`;
  expect(rows.map((r) => String(r.passage_html).replace(/<[^>]*>/g, ""))).toEqual(["가상 새 지문을 이어 씀"]);
});

test("묶음 창: 지문 · 새 묶음은 하나만 생기고 묶은 문항이 그대로", async ({ page }) => {
  await openAs(page, OWNER, url("questions"));
  const box = dlg(page, "묶음 1 고치기");
  await walk(page, { action: "bankBundleSave", open: () => page.getByRole("button", { name: "묶음 1 고치기", exact: true }).click(), box, field: box.getByTestId("diag-b-body"), rich: true, save: box.getByTestId("diag-b-save"),
    stored: () => one(db`select body_html as v from bank.bundles where paper_id = ${S.p.pid} order by id limit 1`), v: ["가상 묶음 글 하나", "가상 묶음 글 둘", "가상 묶음 글 둘에 이어 씀"], pic: (p) => shot(p, "묶음_지문") });
  await page.getByTestId("diag-b-new").click();
  const nb = dlg(page, "새 묶음");
  await nb.getByTestId("diag-b-title").fill("가상 새 묶음"); await nb.getByLabel("2번 묶기").check();
  let late = true;
  await lateAnswer(page, "bankBundleSave", () => late);
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes('"bankBundleSave"'));
  await nb.getByTestId("diag-b-save").click(); await sent;
  await nb.getByTestId("diag-b-body").fill("가상 새 묶음 지문"); await nb.getByLabel("3번 묶기").check();
  await expect(nb.getByTestId("typed-more")).toBeVisible();
  late = false;
  await nb.getByTestId("diag-b-save").click();
  await expect(nb).toHaveCount(0);
  const bs = await db`select id, body_html from bank.bundles where paper_id = ${S.p.pid} and title like '%가상 새 묶음%'`;
  expect(bs.map((r) => String(r.body_html).replace(/<[^>]*>/g, ""))).toEqual(["가상 새 묶음 지문"]);
  expect((await db`select no from bank.questions where bundle_id = ${bs[0].id} order by no`).map((r) => r.no)).toEqual([2, 3]);
});

test("시험지 창: 이름 고치기 · 새 시험지는 하나만 생김", async ({ page }) => {
  await openAs(page, OWNER, url("papers"));
  const box = dlg(page, "시험지 고치기");
  await walk(page, { action: "bankPaperSave", open: () => page.getByTestId("diag-papers").getByRole("button", { name: /설정$/ }).first().click(), box, field: box.getByTestId("diag-paper-name"), save: box.getByTestId("diag-paper-save"),
    stored: () => one(db`select name as v from bank.papers where id = ${S.p.pid}`), v: ["가상 시험지 하나", "가상 시험지 둘", "가상 시험지 둘 고침"], pic: (p) => shot(p, "시험지") });
  await page.getByTestId("diag-paper-new").click();
  const np = dlg(page, "새 시험지");
  await np.getByTestId("diag-paper-name").fill("가상 새 시험지");
  let late = true;
  await lateAnswer(page, "bankPaperSave", () => late);
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes('"bankPaperSave"'));
  await np.getByTestId("diag-paper-save").click(); await sent;
  await np.getByLabel("대상 학년").fill("중3");
  await expect(np.getByTestId("typed-more")).toBeVisible();
  late = false;
  await np.getByTestId("diag-paper-save").click();
  await expect(np).toHaveCount(0);
  expect((await db`select target_grade from bank.papers where name = '가상 새 시험지'`).map((r) => r.target_grade)).toEqual(["중3"]);
});

test("온라인 진단 설정 세 탭: 학급 목록 · 세부영역 · 학급 평균", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/diag/settings`);
  const names = () => one(db`select string_agg(name, ',' order by sort) as v from assess.diag_classes where workspace_id = ${WS} and grade = '중3' and deleted_at is null`);
  await walk(page, { action: "diagClassesSave", field: page.getByLabel("2번째 학급 이름"), save: page.getByTestId("diag-classes-save"), stored: async () => (await names()).split(",")[1], v: ["가상병반", "가상정반", "가상정반이"], pic: (p) => shot(p, "학급_목록") });
  // 저장하는 동안 새로 더한 학급의 이름을 이어 고쳐도 학급이 둘로 늘지 않음
  await page.getByRole("button", { name: "+ 1개 학급" }).click();
  await page.getByLabel("3번째 학급 이름").fill("가상새반");
  let late = true;
  await lateAnswer(page, "diagClassesSave", () => late);
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes('"diagClassesSave"'));
  await page.getByTestId("diag-classes-save").click(); await sent;
  await page.getByLabel("3번째 학급 이름").fill("가상새반이름");
  await expect(page.getByText(MORE).first()).toBeVisible();
  late = false;
  await page.getByTestId("diag-classes-save").click();
  await expect.poll(names).toBe("가상갑반,가상정반이,가상새반이름");
  await expect(page.getByText("뺀 학급:")).toHaveCount(0);
  await expect(page.getByTestId("diag-classes-save"), "답까지 받은 뒤 옮긴다(저장하는 중에 옮기면 묻는다)").toBeDisabled(); await expect(page.getByText("저장했습니다.", { exact: true }).first()).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });

  await page.goto(`/#/${WS}/diag/settings?t=words`);
  await walk(page, { action: "bankConfigSave", field: page.getByTestId("diag-subs-Grammar"), save: page.getByTestId("diag-words-save"),
    stored: () => one(db`select sub_types #>> '{Grammar,0}' as v from bank.settings where workspace_id = ${WS}`), v: ["가상시제", "가상관사", "가상관사둘"], pic: (p) => shot(p, "세부영역") });

  await page.goto(`/#/${WS}/diag/settings?t=avg`);
  await walk(page, { action: "diagClassAvgSave", field: page.getByLabel("가상갑반 Listening"), save: page.getByTestId("diag-avg-save"),
    stored: () => one(db`select listening::float8 as v from assess.diag_class_avg where workspace_id = ${WS} and grade = '중3' and class_name = '가상갑반'`), v: ["1", "2", "3"], pic: (p) => shot(p, "학급_평균") });
});

test("성적표 코멘트 · 실전특강 과정 기준(경보)", async ({ page }) => {
  await openAs(page, OWNER, url("report"));
  await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상이어응시" }).getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표");
  await walk(page, { action: "diagCommentSave", field: v.getByTestId("diag-comment-overall"), save: v.locator(".dr-edit", { has: page.getByTestId("diag-comment-overall") }).getByRole("button", { name: "저장", exact: true }),
    stored: () => one(db`select body as v from assess.attempt_comments where attempt_id = ${S.att} and kind = 'overall'`), v: ["가상 코멘트 하나", "가상 코멘트 둘", "가상 코멘트 둘에 이어 씀"], pic: (p) => shot(p, "코멘트") });
  // 위는 학습 TIP. 영역별 코멘트 · 선생님 한마디도 같은 저장(고칠 것 37번)
  for (const [id, kind, section] of [["section-Listening", "section", "Listening"], ["note", "note", ""]]) {
    await walk(page, { action: "diagCommentSave", field: v.getByTestId(`diag-comment-${id}`), save: v.locator(".dr-edit", { has: page.getByTestId(`diag-comment-${id}`) }).getByRole("button", { name: "저장", exact: true }),
      stored: () => one(db`select body as v from assess.attempt_comments where attempt_id = ${S.att} and kind = ${kind} and coalesce(section, '') = ${section}`), v: [`가상 ${id} 하나`, `가상 ${id} 둘`, `가상 ${id} 둘에 이어 씀`], pic: (p) => shot(p, `코멘트_${id}`) });
  }
  await page.goto(`/#/weiz/class/${S.term}/rules`); await page.reload();
  await walk(page, { action: "rulesSave", field: page.getByLabel(/연속 횟수/), save: page.getByRole("button", { name: "저장", exact: true }),
    stored: () => one(db`select alert ->> 'rep' as v from class.rules where course_id = ${S.course}`), v: ["4", "5", "6"], pic: (p) => shot(p, "과정_기준") });
});

test("채점 창: 한 문항을 저장하는 동안 고친 다른 문항 · 같은 문항 점수가 남고, 한 번 더 저장하면 서버에 들어감 · 확정도 같음", async ({ page }) => {
  await openAs(page, OWNER, url("grading"));
  await page.getByTestId("diag-grading").locator("tr", { hasText: "가상이어응시" }).getByRole("button", { name: "채점하기" }).click();
  const at = (no: number) => page.getByTestId(`diag-score-${no}`), save = page.getByTestId("diag-grade-save"), note = page.getByTestId("typed-more");
  const stored = async () => (await db`select s.score from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${S.att} and i.no in ('3', '4') order by i.no`).map((r) => (r.score == null ? "" : String(Number(r.score)))).join("/");
  // 원래 되던 길: 그냥 저장
  await at(3).fill("3"); await at(4).fill("1"); await save.click();
  await expect.poll(stored).toBe("3/1");
  await expect(save).toBeDisabled(); await expect(note).toHaveCount(0);
  // 4번을 저장하는 동안 3번을 고치고 4번도 다시 고침
  await lateAnswer(page, "diagGradeSave", () => true, 1500);
  const during = async (go: () => Promise<void>, three: string, four: string) => {
    const sent = page.waitForRequest((q) => (q.postData() ?? "").includes('"diagGradeSave"')), back = page.waitForResponse((q) => (q.request().postData() ?? "").includes('"diagGradeSave"'));
    await go(); await sent; await at(3).fill(three); await at(4).fill(four); await back;
    await expect(note).toContainText(MORE);
    await expect(at(3)).toHaveValue(three); await expect(at(4)).toHaveValue(four);
  };
  await at(4).fill("2");
  await during(() => save.click(), "1", "4");
  expect(await stored(), "서버 = 누른 때의 점수").toBe("3/2");
  await shot(page, "채점_저장중_고친_점수");
  await save.click();
  await expect.poll(stored, "이어 고친 점수도 저장").toBe("1/4");
  await expect(save).toBeDisabled(); await expect(note).toHaveCount(0);
  await expect(at(3)).toHaveValue("1"); await expect(at(4)).toHaveValue("4");
  // 확정하는 동안 고침
  await during(() => page.getByTestId("diag-grade-confirm").click(), "2", "4");
  expect(await stored()).toBe("1/4");
  await save.click();
  await expect.poll(stored).toBe("2/4");
  await expect(note).toHaveCount(0); // 늦춘 답까지 받은 뒤 끝냄(남으면 다음 시험의 오류로 붙음)
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("점수 직접 넣기: [넣기] 답이 오기 전에 친 다음 학생 이름 · 점수가 남고, 이어 넣으면 두 번째 기록 · 그냥 넣으면 칸이 비워짐", async ({ page }) => {
  await openAs(page, OWNER, url("manual"));
  const name = page.getByTestId("diag-man-name"), put = page.getByTestId("diag-man-save"), sec = (l: string) => page.getByTestId("diag-man-sec").getByLabel(`${l} 점수`);
  const rows = async () => (await db`select taker_name, total_score::float8 as n from assess.attempts where taker_name like '가상수동%' order by id`).map((r) => `${r.taker_name}:${r.n}`).join(",");
  // 원래 되던 길: 넣으면 칸이 비워짐
  await page.getByTestId("diag-man-sections").click();
  await name.fill("가상수동가"); await sec("문법").fill("1"); await put.click();
  await expect.poll(rows).toBe("가상수동가:1");
  await expect(name).toHaveValue("");
  // 답이 늦는 동안 다음 학생
  let late = true;
  await lateAnswer(page, "diagManualSave", () => late, 1500);
  await page.getByTestId("diag-man-sections").click();
  await name.fill("가상수동나"); await sec("문법").fill("1");
  const sent = page.waitForRequest((q) => (q.postData() ?? "").includes('"diagManualSave"')), back = page.waitForResponse((q) => (q.request().postData() ?? "").includes('"diagManualSave"'));
  await put.click(); await sent;
  await name.fill("가상수동다"); await sec("독해").fill("2");
  await back; late = false;
  await expect(page.getByText("그사이 새로 친 것은 칸에 남겨 두었습니다")).toBeVisible();
  await expect(name).toHaveValue("가상수동다"); await expect(sec("독해")).toHaveValue("2"); await expect(sec("문법"), "앞 학생 점수는 비워짐").toHaveValue("");
  await notSaved(page);
  await shot(page, "수동입력_다음학생");
  expect(await rows()).toBe("가상수동가:1,가상수동나:1");
  await put.click();
  await expect.poll(rows).toBe("가상수동가:1,가상수동나:1,가상수동다:2");
  await expect(name).toHaveValue("");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("짧은 창(특이사항 쓰기): 저장하는 동안 칸이 잠기고, 실패하면 풀려 쓴 글이 남음", async ({ page }) => {
  await openAs(page, OWNER, `/#/weiz/class/${S.term}/incidents`);
  await page.getByRole("button", { name: "+ 특이사항 쓰기" }).click();
  const box = dlg(page, "특이사항 쓰기"), body = box.locator(".db"), text = box.getByLabel("내용", { exact: true }), go = box.getByRole("button", { name: "특이사항 쓰기" });
  await text.fill("가상 특이사항 글");
  let fail = true;
  await page.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes('"action":"incidentSave"')) return r.fallback();
    if (fail) { await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 거절" }) }); return; }
    const res = await r.fetch(); await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ response: res });
  });
  await go.click();
  await expect(body).toHaveAttribute("inert", "");
  await expect(box.getByText("가상 거절").first()).toBeVisible();
  await expect(body).not.toHaveAttribute("inert", "");
  await expect(text).toHaveValue("가상 특이사항 글");
  await text.fill("가상 특이사항 글을 고침");
  fail = false;
  await go.click();
  await expect(body).toHaveAttribute("inert", "");
  await shot(page, "짧은창_잠금");
  await expect(box).toHaveCount(0);
  await expect(page.locator(".content table tbody tr", { hasText: "가상 특이사항 글을 고침" })).toHaveCount(1);
});

test("문항 그림 · 묶음 그림 · 듣기 소리: 올리는 동안 '올리는 중' · 저장 막힘 · 다 올라가면 붙음 · 실패하면 알리고 쓴 글은 그대로", async ({ page }) => {
  await openAs(page, OWNER, url("questions"));
  let how: "late" | "fail" | "" = "late";
  await page.route((u) => u.href !== API, async (r) => { // 저장소로 바로 올리는 요청(PUT)만
    if (r.request().method() !== "PUT" || !how) return r.fallback();
    if (how === "fail") { await r.abort(); return; }
    await new Promise((ok) => setTimeout(ok, 2000)); await r.fallback();
  });
  const media = (id: number, c: string, t: string) => db`select m.file_name as v from ${db(t)} x join bank.media m on m.id = ${db(`x.${c}`)} where x.id = ${id}`.then((r) => String(r[0]?.v ?? ""));
  const q = dlg(page, "3번 문항 고치기"), qOpen = () => page.getByRole("button", { name: "3번 고치기", exact: true }).click();
  await qOpen();
  await q.getByTestId("diag-q-title").fill("가상 독해 질문 고침");
  await q.getByLabel("문항 그림 파일").setInputFiles({ name: "가상문항그림.png", mimeType: "image/png", buffer: PNG });
  await expect(q.getByText("올리는 중…")).toBeVisible();
  await expect(q.getByTestId("diag-q-save")).toBeDisabled();
  await expect(q.getByTestId("diag-uploading")).toBeVisible();
  await shot(page, "문항그림_올리는중");
  await expect(q.locator(".diag-media-now img")).toBeVisible();
  await expect(q.getByTestId("diag-uploading")).toHaveCount(0);
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  expect(await media(S.p.q[2], "image_media_id", "bank.questions")).toBe("가상문항그림.png");
  // 실패: 알리고 쓰던 글과 앞 그림은 그대로 · 저장은 다시 됨
  how = "fail";
  await qOpen();
  await q.getByTestId("diag-q-title").fill("가상 독해 질문 또 고침");
  await q.getByLabel("문항 그림 파일").setInputFiles({ name: "가상실패.png", mimeType: "image/png", buffer: PNG });
  await expect(q.getByText("파일을 올리지 못했습니다. 인터넷 연결을 확인해 주세요.").first()).toBeVisible();
  await expect(q.getByTestId("diag-q-title")).toHaveText("가상 독해 질문 또 고침");
  await shot(page, "문항그림_실패");
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  expect(await media(S.p.q[2], "image_media_id", "bank.questions")).toBe("가상문항그림.png");
  // 묶음: 그림과 소리를 같이 — 둘 다 올라간 뒤에야 저장
  how = "late";
  await page.getByRole("button", { name: "묶음 1 고치기", exact: true }).click();
  const b = dlg(page, "묶음 1 고치기"), bid = Number((await db`select min(id)::int as v from bank.bundles where paper_id = ${S.p.pid}`)[0].v);
  await b.getByLabel("묶음 그림 파일").setInputFiles({ name: "가상묶음그림.png", mimeType: "image/png", buffer: PNG });
  await b.getByLabel("듣기 소리 파일").setInputFiles({ name: "가상소리.mp3", mimeType: "audio/mpeg", buffer: SND });
  await expect(b.getByText("올리는 중…")).toHaveCount(2);
  await expect(b.getByTestId("diag-b-save")).toBeDisabled();
  await shot(page, "묶음_올리는중");
  await expect(b.getByTestId("diag-b-save")).toBeEnabled();
  await expect(b.getByTestId("diag-uploading")).toHaveCount(0);
  await b.getByTestId("diag-b-save").click();
  await expect(b).toHaveCount(0);
  expect([await media(bid, "image_media_id", "bank.bundles"), await media(bid, "audio_media_id", "bank.bundles")]).toEqual(["가상묶음그림.png", "가상소리.mp3"]);
  // 올리는 중에 닫으려 하면 묻는다
  await qOpen();
  await q.getByLabel("문항 그림 파일").setInputFiles({ name: "가상닫기.png", mimeType: "image/png", buffer: PNG });
  await expect(q.getByText("올리는 중…")).toBeVisible();
  await page.keyboard.press("Escape");
  const ask = page.getByRole("dialog", { name: "닫을까요?" });
  await expect(ask).toContainText("지금 닫으면 이 파일은 붙지 않습니다.");
  await ask.getByRole("button", { name: "기다리기" }).click();
  await expect(q.locator(".diag-media-now img")).toBeVisible();
});
