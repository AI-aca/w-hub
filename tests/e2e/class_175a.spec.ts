// 항목 175 묶음 A 화면 시험(가짜 자료, 실제 학생 아님): 옛 실전특강 사이트에서 빠졌던 것 둘
//   9  학부모 안내장: 받는 분(학생 이름) 고르기 · [인쇄·PDF](공용 또는 받는 분 한 장) · [반 전체 인쇄](학생마다 한 장)
//   10 평가 › 반 명단: [엑셀로 내보내기](관리 권한, 화면 정렬 차례의 이 반 명단)
// 인쇄는 브라우저 인쇄 창을 열지 않게 window.print 를 바꿔 끼워, 인쇄 직전에 붙은 종이(#paper-print)의 글을 받아 본다.
// 파일마다 DB 를 비우고(resetDb) 스스로 과정 · 학기 · 과목 · 반 · 요일별 시간표 · 학생 · 회차 · 기록을 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>;
const S: J = {};
const LOAD = { timeout: 15_000 };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function owner(page: Page, path: string) {
  await prepare(page);
  // 인쇄 창 대신: 인쇄 직전 종이 글 · 종이 수를 남긴다
  await page.addInitScript(() => {
    const w = window as unknown as { print: () => void; __pp: { text: string; pages: number }[] };
    w.__pp = [];
    w.print = () => { const r = document.querySelector("#paper-print") as HTMLElement | null; w.__pp.push({ text: r?.innerText ?? "", pages: r?.querySelectorAll("section.paper").length ?? 0 }); };
  });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}
const printed = (page: Page) => page.evaluate(() => (window as unknown as { __pp: { text: string; pages: number }[] }).__pp);

test("준비: 과정 · 학기 · 과목 · 반 둘 · 요일별 시간표 · 학생 셋 · 회차 하나 · 기록", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 빠진것과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 빠진것" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  S.alg = m.subjects.find((x: J) => x.name === "대수").id;
  S.A = m.classes.find((x: J) => x.name === "가상가반").id; S.B = m.classes.find((x: J) => x.name === "가상나반").id;
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: S.A, subject_id: S.alg }, { class_id: S.B, subject_id: S.alg }] });
  S.kid = {};
  for (const [name, cls] of [["가상하나", S.A], ["가상두리", S.A], ["가상세찬", S.B]]) {
    const st = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: cls });
    S.kid[name] = st.id;
  }
  await call(request, "sessionsFromSlots", { term_id: S.term, week_label: "1주차", dates: { 6: "2026-11-07" } });
  const s1 = (await call(request, "classTerm", { term_id: S.term })).sessions[0].id;
  for (const [n, hw] of [["가상하나", "A"], ["가상두리", "C"]]) {
    await call(request, "recordSave", { session_id: s1, class_id: S.A, student_id: S.kid[n], field: "hw", value: hw });
    await call(request, "recordSave", { session_id: s1, class_id: S.A, student_id: S.kid[n], field: "att", value: "출석" });
  }
});

test("9 학부모 안내장: 받는 분을 고르면 '○○ 학생 학부모님께' · [인쇄·PDF] 는 그 한 장 · 공용은 이름 없음 · [반 전체 인쇄] 는 학생마다 한 장", async ({ page }) => {
  await owner(page, `letter/letter/${S.A}`);
  const to = page.locator(".head .cond").getByLabel("받는 분", { exact: true });
  await expect(to).toBeVisible(LOAD);
  await expect(to.locator("option")).toHaveCount(3, LOAD); // 수강생은 화면 뒤에 받아 옴
  expect((await to.locator("option").allTextContents()).map((x) => x.trim())).toEqual(["가상가반 공용(이름 없음)", "가상두리", "가상하나"]);
  await expect(page.getByTestId("letter-to")).toHaveCount(0);
  await to.selectOption(S.kid["가상하나"]);
  await expect(page.getByTestId("letter-to")).toHaveText("가상하나 학생 학부모님께 — 가상가반에 배정되었습니다.");
  await page.getByRole("button", { name: "인쇄·PDF", exact: true }).click();
  await page.getByRole("dialog", { name: "빈 칸이 있는 안내장" }).getByRole("button", { name: "그대로 인쇄" }).click(); // 손글 셋 · 과목 요약을 넣지 않은 자료
  await expect.poll(() => printed(page), LOAD).toHaveLength(1);
  let p = (await printed(page))[0];
  expect(p.pages).toBe(1);
  expect(p.text).toContain("가상하나 학생 학부모님께");
  expect(p.text).not.toContain("설정에서 넣기"); // 화면 링크는 종이에 없음
  // 공용(이름 없음)
  await to.selectOption("");
  await page.getByRole("button", { name: "인쇄·PDF", exact: true }).click();
  await page.getByRole("dialog", { name: "빈 칸이 있는 안내장" }).getByRole("button", { name: "그대로 인쇄" }).click(); // 손글 셋 · 과목 요약을 넣지 않은 자료
  await expect.poll(async () => (await printed(page)).length, LOAD).toBe(2);
  p = (await printed(page))[1];
  expect(p.text).toContain("가상가반 공용");
  expect(p.text).not.toContain("학부모님께");
  // 반 전체 인쇄: 가상가반 두 명 → 두 장
  await page.getByRole("button", { name: "반 전체 인쇄 (2명)", exact: true }).click();
  await page.getByRole("dialog", { name: "빈 칸이 있는 안내장" }).getByRole("button", { name: "그대로 인쇄" }).click();
  await expect.poll(async () => (await printed(page)).length, LOAD).toBe(3);
  p = (await printed(page))[2];
  expect(p.pages).toBe(2);
  expect(p.text).toContain("가상두리 학생 학부모님께");
  expect(p.text).toContain("가상하나 학생 학부모님께");
  expect(p.text).not.toContain("가상세찬"); // 다른 반 학생 없음
  // 반을 바꾸면 그 반 학생만
  await page.locator(".head .cond").getByLabel("반", { exact: true }).selectOption(String(S.B));
  await expect(to).toContainText("가상세찬", LOAD);
  expect((await to.locator("option").allTextContents()).map((x) => x.trim())).toEqual(["가상나반 공용(이름 없음)", "가상세찬"]);
  // 발송 기록 보기에는 받는 분 고르기 · 인쇄 단추가 없음
  await page.locator(".head .cond select[aria-label=\"보기\"]").selectOption("sends");
  await expect(page.locator(".head .cond").getByLabel("받는 분", { exact: true })).toHaveCount(0, LOAD);
  await expect(page.getByRole("button", { name: "인쇄·PDF", exact: true })).toHaveCount(0);
});

test("10 평가 반 명단: [엑셀로 내보내기] — 이 반 명단 파일을 내려받음(관리 권한)", async ({ page }) => {
  await owner(page, `dash/${S.A}`);
  const btn = page.getByRole("button", { name: "엑셀로 내보내기", exact: true });
  await expect(btn).toBeVisible(LOAD);
  const [dl] = await Promise.all([page.waitForEvent("download"), btn.click()]);
  expect(dl.suggestedFilename()).toMatch(/^실전특강_평가_가상가반_\d{8}\.xlsx$/);
  const buf = await (await dl.createReadStream()).toArray();
  expect(Buffer.concat(buf).length).toBeGreaterThan(1000);
});
