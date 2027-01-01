// 막힌 뒤에도 이어서 할 수 있나(2027-01-01): 다른 창이 먼저 저장했거나 답만 못 받은 뒤, 창을 닫았다 열거나 새로 고치지 않고 다시 누르면 된다.
//   ① [지원학교 · 담당] 창(두 작업공간): 그사이 바뀐 것을 창에 적고 손대지 않은 칸은 새 값으로, 내가 고친 칸은 그대로 → 다시 [저장]하면 들어간다 ② 답만 잃은 저장 · [입시 끝내기]를 다시 누름
//   ③ 자소서 문항의 새 학교: 답을 잃고 이름을 고쳐 다시 저장해도 한 학교 ④ 이미 바뀐 줄(돌려준 글 · 삭제된 예상질문 · 삭제된 문장)은 막힌 뒤 지금 상태가 보인다. ⑤ [입시 끝내기] · [다시 관리](두 작업공간): 다른 창이 먼저 바꿔 막히거나 답만 잃어도, 그 창에서 다시 누르면 된다. 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다
import { expect as base, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { testDb } from "./test_db";
import { failShown } from "./toast_kit";
import { API } from "./urls";

const PR = 1006;
test.describe.configure({ mode: "serial", timeout: 240_000 });
const expect = base.configure({ timeout: 30_000 });
test.beforeAll(resetDb);
const db = testDb();
test.afterAll(() => db.end());
const S: J = {}, OWNER = "owner@test.kr", SCH = "가상막힘과고", SCH2 = "가상막힘둘고", Q1 = "가상 동기";
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const call = (page: Page, action: string, body: J = {}, ws = "weiz") => apiCall(page.request, action, body, S.owner, ws);
const row = async (page: Page, k: string, ws: string) => ((await call(page, "admList", { include_done: true }, ws)).rows as J[]).find((r) => r.track_id === S[k])!;
/** 그 동작이 서버에는 들어갔는데 화면은 답을 못 받음(n 번) */
async function loseAnswer(page: Page, action: string, n = 1): Promise<void> {
  let left = n;
  await page.route(API, async (r) => {
    if (left < 1 || !(r.request().postData() ?? "").includes(`"action":"${action}"`)) return r.fallback();
    left--; await r.fetch(); await r.abort("connectionreset");
  });
}
const openInfo = async (page: Page, name: string): Promise<Locator> => {
  await page.getByRole("button", { name: `${name} 지원학교 · 담당 고치기` }).click();
  const box = dlg(page, "지원학교 · 담당"); await expect(box).toBeVisible(); return box;
};
const yes = (page: Page, name: string) => page.locator("dialog[open]").last().getByRole("button", { name, exact: true }).click();

test("준비: 입시 영역 켜기(두 작업공간) · 가상 학생 · 문항 · 최종 제출한 글 · 예상질문 · 합격 사례", async ({ request }) => {
  await db`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`;
  S.owner = await token(request, OWNER, "원장");
  const rq = (a: string, b: J, ws: string) => apiCall(request, a, b, S.owner, ws), cs = (await rq("me", {}, "weiz")).centers as J[];
  for (const [ws, k, n] of [["weiz", "a", "가상막힘갑"], ["yonsei", "b", "가상막힘을"], ["weiz", "c", "가상막힘병"]]) {
    const id = (await rq("studentSave", { name: n, center_id: cs.find((c) => c.workspace_id === ws)!.id, school_name: "가상중학교" }, ws)).id; S["s" + k] = id;
    await rq("studentTrackSave", { student_id: id, school_year: 2028 }, ws);
    if (k !== "c") for (const s of [SCH, SCH2]) await rq("admEssaySchoolSave", { school_name: s, school_year: null, include_spaces: true, questions: [{ label: Q1, content: "가상 지원 동기를 쓰세요.", limit_chars: 300, details: [] }] }, ws);
    S[k] = ((await rq("admList", {}, ws)).rows as J[]).find((r) => r.student_id === id)!.track_id;
    await rq("admProfileSave", { track_id: S[k], ver: 0, target_school: SCH }, ws);
  }
  const g = await rq("admEssayGet", { track_id: S.a }, "weiz");
  await rq("admEssaySave", { track_id: S.a, base: g.base, items: [{ school: SCH, label: Q1, content: "가상 학생이 쓴 지어낸 글입니다." }] }, "weiz");
  await db`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${S.a}, 'record', ${db.json([{ qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 면접 질문", intention: "가상 의도", tailQuestions: [] }])}, 'test-model', ${OWNER})`;
  const [f] = await db`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, parsed_text, created_by)
    values ('weiz', 'gifted_final', '가상합격생', '가상중학교', 'exemplars', 'weiz/stuck-1.pdf', 1000, 'done', '가상 글', ${OWNER}) returning id::int as id`;
  await db`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by) values ('weiz', ${f.id}, 'sci_research', 'text', 'gifted_final', '가상 사례 문장', ${OWNER})`;
});

for (const [ws, k, name, other, mine, otherCol, mineCol] of [["weiz", "a", "가상막힘갑", "수학 선생님", "과학 선생님", "math_teacher", "science_teacher"], ["yonsei", "b", "가상막힘을", "담당 선생님", "지원학교", "teacher_name", "target_school"]] as const) {
  test(`[지원학교 · 담당] 창(${ws === "weiz" ? "작업공간 A" : "작업공간 B"}): 다른 분이 먼저 저장하면 새 값을 받고, 다시 [저장]하면 들어간다`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/apply?y=all`);
    const box = await openInfo(page, name), save = box.getByRole("button", { name: "저장", exact: true }), my = ws === "weiz" ? "가상 내 선생님" : SCH2;
    const put = async (v: string) => { const f = box.getByLabel(mine, { exact: true }); if (ws === "weiz") await f.fill(v); else await f.selectOption(v); };
    await put(my);
    const r = await row(page, k, ws); await call(page, "admProfileSave", { track_id: S[k], ver: r.ver, track_ver: r.track_ver, target_school: SCH, [otherCol]: "가상 다른 분" }, ws); // 다른 창이 먼저 저장
    const press = async () => { await save.click(); if (ws === "yonsei") await yes(page, "바꾸기"); };
    await press();
    await expect(box.getByRole("alert")).toContainText(`그사이 바뀌어 저장하지 않았습니다. 새 값을 불러왔습니다(${other} '빈칸' → '가상 다른 분')`);
    await expect(box.getByLabel(other, { exact: true }), "손대지 않은 칸은 새 값").toHaveValue("가상 다른 분");
    await expect(box.getByLabel(mine, { exact: true }), "내가 고친 칸은 그대로").toHaveValue(my);
    await page.waitForTimeout(600); await expect(page.locator("#net .net-band"), "까닭은 창 안에만(위 붉은 띠 없음)").toHaveCount(0);
    for (const w of [1707, 1280] as const) await prPhoto(page, PR, `stuck_${ws === "weiz" ? "a" : "b"}_${w}`, w);
    await press(); await expect(box).toHaveCount(0);
    const now = await row(page, k, ws); expect([now[otherCol], now[mineCol]], "둘 다 남음").toEqual(["가상 다른 분", my]);
    await expect(failShown(page)).toHaveCount(0);
  });
}

test("[지원학교 · 담당] 창: 답만 잃은 저장을 다시 누르면 닫힌다 · 답만 잃은 [입시 끝내기]는 다시 누르면 된다", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/apply?y=all");
  let box = await openInfo(page, "가상막힘병"); const save = box.getByRole("button", { name: "저장", exact: true });
  await loseAnswer(page, "admProfileSave");
  await box.getByLabel("수학 선생님", { exact: true }).fill("가상 병 선생님");
  await save.click(); await expect(box.getByRole("alert")).not.toBeEmpty(); await expect(save).toBeEnabled();
  await save.click(); await expect(box, "이미 그 값이면 막지 않음").toHaveCount(0);
  expect((await row(page, "c", "weiz")).math_teacher).toBe("가상 병 선생님");
  // 입시 끝내기
  await loseAnswer(page, "admHide"); box = await openInfo(page, "가상막힘병");
  const end = box.getByRole("button", { name: /^입시 끝내기/ });
  await end.click(); await yes(page, "끝내기"); await expect(box.getByRole("alert")).not.toBeEmpty(); await expect(end).toBeEnabled();
  expect((await row(page, "c", "weiz")).track_status, "서버에는 들어감").toBe("done");
  await end.click(); await yes(page, "끝내기"); await expect(box).toHaveCount(0);
  await expect(page.getByRole("button", { name: "가상막힘병 지원학교 · 담당 고치기" }), "관리 중 목록에서 빠짐").toHaveCount(0);
});

for (const ws of ["weiz", "yonsei"]) test(`자소서 문항의 새 학교(${ws === "weiz" ? "작업공간 A" : "작업공간 B"}): 답을 잃고 이름을 고쳐 다시 저장해도 한 학교`, async ({ page }) => {
  await openAs(page, OWNER, `/#/${ws}/essay/settings`);
  const box = dlg(page, "자소서 문항 고치기"), save = box.getByRole("button", { name: "자소서 문항 저장" }), nm = box.getByLabel(/^(학교|과학고)명$/);
  await page.getByRole("button", { name: /^\+ .* 추가$/ }).click();
  await nm.fill("가상새막힘고"); await box.getByLabel("1번 문항 이름").fill("가상 항목"); await box.getByLabel("1번 문항 내용").fill("가상 새 문항");
  await loseAnswer(page, "admEssaySchoolSave");
  await save.click(); await expect(save).toBeEnabled(); await expect(box).toBeVisible();
  await nm.fill("가상새막힘고둘"); await save.click(); await expect(box).toHaveCount(0);
  expect((await db`select school_name from admission.essay_schools where workspace_id = ${ws} and school_name like '가상새막힘고%'`).map((x) => x.school_name)).toEqual(["가상새막힘고둘"]);
});

test("이미 바뀐 줄: 돌려준 글 · 삭제된 예상질문 · 삭제된 문장은 막힌 뒤 지금 상태가 보인다", async ({ page }) => {
  await db`update admission.profiles set essay_status = '최종제출' where track_id = ${S.a}`;
  await openAs(page, OWNER, `/#/weiz/admission/${S.sa}/essay/${S.a}`);
  const back = page.getByRole("button", { name: /다시 고치게 돌려주기$/ }); await expect(back).toBeEnabled();
  await call(page, "admEssayUnlock", { track_id: S.a, school: SCH }); // 다른 창이 먼저 돌려줌
  await back.click(); await yes(page, "돌려주기"); await expect(back, "이미 돌려준 글이면 안내 띠가 사라짐").toHaveCount(0);
  await page.goto(`/#/weiz/interview/${S.sa}/${S.a}`);
  const del = page.locator('[data-act="iq-reset"]'); await expect(del).toBeEnabled();
  await call(page, "admIqReset", { track_id: S.a, kind: "record", answers: 0 });
  await del.click(); await yes(page, "삭제"); await expect(page.getByText("가상 면접 질문"), "없는 질문이 남지 않음").toHaveCount(0); await expect(del).toHaveCount(0);
  await page.goto("/#/weiz/record/exemplars");
  const line = page.getByLabel("저장된 문장").locator("tbody tr").filter({ hasText: "가상 사례 문장" }); await expect(line).toHaveCount(1);
  await call(page, "admExDelete", { id: (await db`select id::int as id from admission.exemplars where workspace_id = 'weiz'`)[0].id });
  await line.getByRole("button", { name: "삭제" }).click(); await yes(page, "삭제"); await expect(line, "없는 문장이 남지 않음").toHaveCount(0);
});

for (const [ws, k, name] of [["weiz", "a", "가상막힘갑"], ["yonsei", "b", "가상막힘을"]] as const) {
  test(`[입시 끝내기] · [다시 관리](${ws === "weiz" ? "작업공간 A" : "작업공간 B"}): 다른 창이 먼저 바꿔 막혀도 · 답만 잃어도, 창을 닫지 않고 다시 누르면 된다`, async ({ page }) => {
    const status = async () => (await row(page, k, ws)).track_status;
    /** 다른 창이 상태를 바꿨다가 되돌림(상태는 같고 판만 오름) */
    const other = async () => { const on = await status() === "active"; for (const h of [on, !on]) await call(page, "admHide", { track_id: S[k], hidden: h, track_ver: (await row(page, k, ws)).track_ver }, ws); };
    const moved = (box: Locator) => expect(box.getByRole("alert")).toContainText("그사이 바뀌어 저장하지 않았습니다. 새 값을 불러왔습니다");
    const line = page.getByRole("button", { name: `${name} 지원학교 · 담당 고치기` });
    await openAs(page, OWNER, `/#/${ws}/apply?y=all`);
    // 끝내기: 막힘 → 다시 누름
    let box = await openInfo(page, name); const end = box.getByRole("button", { name: /^입시 끝내기/ });
    await other(); await end.click(); await yes(page, "끝내기"); await moved(box); expect(await status(), "막힌 것은 들어가지 않음").toBe("active");
    await page.waitForTimeout(600); await expect(page.locator("#net .net-band"), "까닭은 창 안에만(위 붉은 띠 없음)").toHaveCount(0);
    for (const w of [1707, 1280] as const) await prPhoto(page, PR, `end_${ws === "weiz" ? "a" : "b"}_${w}`, w);
    await expect(end).toBeEnabled(); await end.click(); await yes(page, "끝내기"); await expect(box).toHaveCount(0); expect(await status()).toBe("done");
    await expect(line, "관리 중 목록에서 빠짐").toHaveCount(0);
    // 다시 관리: 막힘 → 다시 누름
    await page.getByLabel("끝낸 학생도 보기").check(); box = await openInfo(page, name); const back = box.getByRole("button", { name: "다시 관리", exact: true });
    await other(); await back.click(); await yes(page, "다시 관리"); await moved(box); expect(await status()).toBe("done");
    await expect(back).toBeEnabled(); await back.click(); await yes(page, "다시 관리"); await expect(box).toHaveCount(0); expect(await status()).toBe("active");
    // 답만 잃음(두 단추): 서버에는 들어갔고, 다시 누르면 창이 닫힌다
    for (const [b, ok, to] of [[end, "끝내기", "done"], [back, "다시 관리", "active"]] as const) {
      await loseAnswer(page, "admHide"); await openInfo(page, name);
      await b.click(); await yes(page, ok); await expect(box.getByRole("alert")).not.toBeEmpty(); expect(await status(), "서버에는 들어감").toBe(to);
      await expect(b).toBeEnabled(); await b.click(); await yes(page, ok); await expect(box).toHaveCount(0); expect(await status()).toBe(to);
    }
    await expect(line).toHaveCount(1); await expect(failShown(page)).toHaveCount(0);
  });
}
