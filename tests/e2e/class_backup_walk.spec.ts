// 주간 기록 › 안 쓴 곳 보기 — 선생님이 화면에서 넣은 값이 'n/n명'과 [학기 기록 전체 엑셀로 내보내기] 파일에 그대로인지 끝까지(전수조사 272 · 273).
//   화면에서 넣기 → 안 쓴 곳 보기의 수 → 파일의 '학생' · '성적기록' 줄 = 손으로 적은 값 → 수를 눌러 그 칸으로 → 고치기 → 다시 내보낸 파일에 고친 값. 자료는 모두 지어낸 것.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {}, LOAD = { timeout: 15_000 };
const N = ["가상하나", "가상두리", "가상세찬", "가상쉼"];
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const cell = (p: Page, n: string, l: string) => p.getByLabel(`${n} ${l}`, { exact: true }).first();
const saved = (p: Page) => expect(p.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
const type = async (p: Page, n: string, l: string, v: string) => { await cell(p, n, l).fill(v); await cell(p, n, l).press("Tab"); };
const tab = (p: Page, n: string) => p.locator(".head .cond").getByRole("tab", { name: n, exact: true }).click();
/** 파일을 내려받아 시트마다 '머리 이름 → 값' 줄로 */
async function file(p: Page): Promise<{ name: string; of: (sheet: string) => J[] }> {
  const dl = p.waitForEvent("download");
  await p.getByRole("button", { name: "학기 기록 전체 엑셀로 내보내기", exact: true }).click();
  const d = await dl, sheets = await readXlsx(new Uint8Array(readFileSync(await d.path())));
  return { name: d.suggestedFilename(), of: (n) => { const [h, ...rows] = sheets.find((s) => s.name === n)!.rows; return rows.map((r) => Object.fromEntries(h.map((k, i) => [String(k), r[i] ?? ""]))); } };
}
const pick = (r: J, ks: string[]) => ks.map((k) => String(r[k] ?? ""));
const COLS = ["주차", "반", "학생", "과목", "출결", "교재 미지참", "태도 지적", "노트 미흡", "과제", "테스트"];

test("준비: 과목 둘 · 두 주 · 학생 넷(하나는 휴회)", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=owner@test.kr&name=${encodeURIComponent("가상원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  await call(request, "classSetup", { kind: "course", name: "가상 내보내기과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 내보내기학기" });
  for (const n of ["가상대수", "가상기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name: n, category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.A = m.classes[0].id; S.sub = m.subjects.map((x: J) => x.id);
  for (const [i, d] of ["2026-11-07", "2026-11-14"].entries()) for (const [k, t] of ["10:00", "13:00"].entries())
    await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: t, end_t: k ? "15:00" : "12:00", week_label: `${i + 1}주차`, cells: [{ class_id: S.A, subject_id: S.sub[k] }] });
  S.ses = (await call(request, "classTerm", { term_id: S.term })).sessions.map((x: J) => ({ id: x.id, on: x.on_date, sub: x.cells[0].subject_id }));
  for (const [i, name] of N.entries()) {
    const st = await call(request, "studentSave", { name, school_name: "가상중" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: S.A });
    if (i === 3) { const q = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id); await call(request, "classPause", { course_id: S.course, student_id: st.id, paused: true, on_date: "2026-11-01", note: "", from_ver: q.ver }); }
  }
});

test("화면에서 넣기 → n/n명 → 내보낸 파일 = 손으로 적은 값 → 수를 눌러 고치기 → 다시 내보낸 파일에 고친 값", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "가상원장");
  const ses = (on: string, k: number) => S.ses.find((x: J) => x.on === on && x.sub === S.sub[k]).id;
  await page.goto(`/#/weiz/class/${S.term}/input/${ses("2026-11-07", 0)}/${S.A}`);
  await expect(cell(page, N[0], "테스트")).toBeVisible(LOAD);
  await cell(page, N[0], "출결").selectOption("지각"); await cell(page, N[0], "과제").selectOption("A"); await type(page, N[0], "테스트", "85.5");
  await cell(page, N[1], "출결").selectOption("결석"); // 결석이면 과제 D
  await type(page, N[2], "테스트", "0"); await type(page, N[2], "태도 지적", "2"); await cell(page, N[2], "교재 미지참").check(); // 0점은 본 것 · 과제는 넣지 않음(B)
  await saved(page);
  await page.goto(`/#/weiz/class/${S.term}/input/${ses("2026-11-14", 1)}/${S.A}`);
  await expect(cell(page, N[0], "테스트")).toHaveValue("", LOAD);
  await type(page, N[0], "테스트", "70"); await saved(page);

  await tab(page, "안 쓴 곳 보기");
  const n = (w: string, s: string, v: string) => page.getByLabel(`${w} 가상가반 ${s} ${v}명 입력`, { exact: true });
  await expect(n("1주차", "가상대수", "3/3")).toBeVisible(LOAD); // 휴회 학생은 셈에 없음 · 방금 넣은 것까지
  await expect(n("2주차", "가상기하", "1/3")).toBeVisible(); await expect(n("1주차", "가상기하", "0/3")).toBeVisible();

  const f = await file(page);
  expect(f.name).toMatch(/^실전특강_가상 내보내기학기_백업_.+\.xlsx$/);
  expect(f.of("학생").map((r) => pick(r, ["이름", "반", "학교", "상태"])).sort()).toEqual([[N[1], "가상가반", "가상중", "수강"], [N[2], "가상가반", "가상중", "수강"], [N[3], "가상가반", "가상중", "휴회"], [N[0], "가상가반", "가상중", "수강"]].sort());
  expect(f.of("성적기록").map((r) => pick(r, COLS)).sort()).toEqual([
    ["1주차", "가상가반", N[0], "가상대수", "지각", "", "", "", "A", "85.5"],
    ["1주차", "가상가반", N[1], "가상대수", "결석", "", "", "", "D", ""],
    ["1주차", "가상가반", N[2], "가상대수", "출석", "1", "2", "", "B", "0"],
    ["2주차", "가상가반", N[0], "가상기하", "출석", "", "", "", "B", "70"],
  ].sort());

  await n("1주차", "가상대수", "3/3").click();
  await expect(cell(page, N[0], "테스트")).toHaveValue("85.5", LOAD); await expect(cell(page, N[2], "교재 미지참")).toBeChecked();
  await type(page, N[0], "테스트", "95"); await cell(page, N[1], "출결").selectOption("출석"); await type(page, N[2], "테스트", ""); await saved(page);
  await tab(page, "안 쓴 곳 보기"); await expect(n("1주차", "가상대수", "3/3")).toBeVisible(LOAD);
  expect((await file(page)).of("성적기록").filter((r) => r["주차"] === "1주차").map((r) => pick(r, ["학생", "출결", "과제", "테스트"])).sort()).toEqual([[N[0], "지각", "A", "95"], [N[1], "출석", "B", ""], [N[2], "출석", "B", ""]].sort());
});
