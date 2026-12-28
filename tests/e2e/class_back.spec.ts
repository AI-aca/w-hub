// 실전특강: 브라우저 [뒤로] · [앞으로] 뒤에 고르기 칸 · 표 · 주소가 같은 것을 가리키는지(검수 12-28: [주] 칸만 남아 점수가 다른 주에 들어감).
//   주간 기록의 주 · 과목 · 반 · 항목, 평가의 반. 뒤로 간 뒤 넣은 점수가 보이는 주에 들어가는지도 서버에서 확인. 자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = { ses: {} }, long = { timeout: 45_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const pick = (p: Page, ko: string) => p.locator(".head .cond").getByLabel(ko, { exact: true });
const score = (p: Page, who: string) => p.getByLabel(`${who} 테스트`, { exact: true });
/** 고르기 칸 · 주소 · 표(학생의 테스트 점수)가 모두 그 주 · 반 · 과목인지 */
async function at(p: Page, w: number, cls: "A" | "B", sub: "s" | "t", val: string) {
  await expect(p).toHaveURL(new RegExp(`/week/now/${S[cls]}/${S[sub]}/${S.wk[w]}$`), long);
  await expect(score(p, cls === "A" ? "가상뒤로일" : "가상뒤로이")).toHaveValue(val, long);
  await expect(pick(p, "주")).toHaveValue(String(S.wk[w]));
  await expect(pick(p, "반")).toHaveValue(String(S[cls]));
  await expect(pick(p, "과목")).toHaveValue(String(S[sub]));
}

test("준비: 가상 과정 · 반 둘 · 과목 둘 · 세 주 · 주마다 다른 점수", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 뒤로 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 뒤로", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  for (const n of ["가상뒤로가반", "가상뒤로나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name: n });
  for (const n of ["가상대수", "가상기하"]) await call(request, "classSetup", { kind: "subject", course_id: S.course, name: n, category: "수학" });
  const m = await call(request, "classMeta"), id = (l: J[], n: string) => l.find((x) => x.name === n)!.id;
  S.term = m.terms[0].id; S.A = id(m.classes, "가상뒤로가반"); S.B = id(m.classes, "가상뒤로나반"); S.s = id(m.subjects, "가상대수"); S.t = id(m.subjects, "가상기하");
  for (const [n, c] of [["가상뒤로일", "A"], ["가상뒤로이", "B"]]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S[c] });
    S[`${c}1`] = s.id;
  }
  // 주마다 대수(두 반) · 기하(두 반) 한 번씩. 점수 = 주(십의 자리) + 반 · 과목(일의 자리)
  for (const w of [0, 1, 2]) for (const [k, sub] of ["s", "t"].entries()) {
    const d = `2026-03-${String(4 + w * 7 + k).padStart(2, "0")}`;
    const t = await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "18:00", end_t: "20:00", week_label: `${w + 1}주차`, cells: ["A", "B"].map((c) => ({ class_id: S[c], subject_id: S[sub], staff_id: null, note: "" })) });
    const sid = S.ses[`${w}${sub}`] = (t.sessions as J[]).find((x) => x.on_date === d)!.id;
    for (const [j, c] of ["A", "B"].entries()) await call(request, "recordSave", { session_id: sid, class_id: S[c], student_id: S[`${c}1`], field: "test", value: (w + 1) * 10 + k * 2 + j });
  }
  S.wk = ((await call(request, "weekStatus", { term_id: S.term })).weeks as J[]).map((w) => w.id);
  expect(S.wk).toHaveLength(3);
});

test("주간 기록: 주 · 과목 · 반을 바꾸고 뒤로 · 앞으로 → 칸 · 표 · 주소가 같음 · 넣은 점수는 보이는 주에", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/week/now/${S.A}/${S.s}/${S.wk[0]}`, 45_000);
  await at(page, 0, "A", "s", "10");
  await pick(page, "주").selectOption(String(S.wk[1])); await at(page, 1, "A", "s", "20");
  await pick(page, "과목").selectOption(String(S.t)); await at(page, 1, "A", "t", "22");
  await pick(page, "반").selectOption(String(S.B)); await at(page, 1, "B", "t", "23");
  await page.goBack(); await at(page, 1, "A", "t", "22");
  await page.goBack(); await at(page, 1, "A", "s", "20");
  await page.goBack(); await at(page, 0, "A", "s", "10");
  // 뒤로 온 자리에서 넣은 점수: 칸에 보이는 1주차에만
  await score(page, "가상뒤로일").fill("15"); await score(page, "가상뒤로일").press("Tab");
  const saved = async (w: number) => ((await call(request, "weekSheet", { term_id: S.term, class_id: S.A, subject_id: S.s, week_id: S.wk[w] })).rows as J[]).find((r) => r.student.id === S.A1)!.test;
  await expect.poll(async () => Number(await saved(0)), long).toBe(15);
  expect(Number(await saved(1)), "2주차는 그대로").toBe(20);
  await page.goForward(); await at(page, 1, "A", "s", "20");
  await page.goForward(); await at(page, 1, "A", "t", "22");
  await page.goForward(); await at(page, 1, "B", "t", "23");
});

test("주간 기록 항목별 · 평가: 항목과 반도 뒤로 · 앞으로를 따라감", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/week/item/${S.A}/${S.s}/att`, 45_000);
  const item = pick(page, "항목");
  await expect(item).toHaveValue("att", long);
  await item.selectOption("book"); await expect(page).toHaveURL(/\/book$/, long);
  await page.goBack(); await expect(page).toHaveURL(/\/att$/, long); await expect(item).toHaveValue("att", long);
  await page.goForward(); await expect(page).toHaveURL(/\/book$/, long); await expect(item).toHaveValue("book", long);
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.A}`);
  const cls = pick(page, "반");
  await expect(cls).toHaveValue(String(S.A), long);
  await cls.selectOption(String(S.B)); await expect(page).toHaveURL(new RegExp(`/dash/${S.B}$`), long);
  await page.goBack(); await expect(page).toHaveURL(new RegExp(`/dash/${S.A}$`), long); await expect(cls).toHaveValue(String(S.A), long);
  await page.goForward(); await expect(page).toHaveURL(new RegExp(`/dash/${S.B}$`), long); await expect(cls).toHaveValue(String(S.B), long);
});
