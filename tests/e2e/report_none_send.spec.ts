// 실전특강 › 학생 리포트 › 보낸 날 적기: 기록이 없어 리포트가 없는 학생은 "리포트 없음" — 안내 문구 · 글 복사가 없고 보낸 날을 적을 수 없다(총괄 결정 12-31).
//   적어 둔 뒤에 기록이 지워진 학생의 보낸 날은 보이고 지울 수 있다. 자료는 모두 가상.
import { expect, test, type APIRequestContext } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
const PR = 978, S: J = {}, OWNER = "owner@test.kr", LOAD = { timeout: 45_000 }, KIDS = ["가상기록있음", "가상기록없음", "가상나중없음"];
const call = (rq: APIRequestContext, a: string, b: J = {}) => apiCall(rq, a, b, S.owner, "weiz");

test.beforeAll(() => { resetDb(); });
test("리포트가 없는 학생은 '리포트 없음' · 문구와 보낸 날 칸 없음 · 보낸 뒤 기록이 지워진 학생의 보낸 날은 지울 수 있음", async ({ page, request }) => {
  test.setTimeout(180_000);
  S.owner = await token(request, OWNER, "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 없음과정" });
  const course_id = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id, name: "1차", starts_on: "2026-03-01", ends_on: "2026-03-31" });
  await call(request, "classSetup", { kind: "subject", course_id, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id, name: "가상가반" });
  const m = await call(request, "classMeta"), t = m.terms[0].id as number, c = m.classes[0].id as number, stu: string[] = [];
  for (const name of KIDS) {
    const s = await call(request, "studentSave", { name, parent_phone: "010-0000-1234" });
    await call(request, "rosterAdd", { course_id, student_ids: [s.id] });
    await call(request, "rosterSave", { course_id, student_id: s.id, field: "class_id", value: c });
    stu.push(s.id);
  }
  const x = await call(request, "sessionSave", { term_id: t, on_date: "2026-03-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: c, subject_id: m.subjects[0].id, staff_id: null, note: "" }] }), ses = x.sessions[0].id as number;
  const rec = (i: number, value: string) => call(request, "recordSave", { session_id: ses, class_id: c, student_id: stu[i], field: "att", value });
  await rec(0, "출석"); await rec(2, "출석");
  const w = { term_id: t, on: "2026-03-07", week: "1주차" };
  const no = (await call(request, "reportSetSave", { term_id: t, name: "가상 첫 리포트", mocks_only: false, from: w, to: w, mock_ids: [], target: "all", class_ids: [], student_ids: [] })).made.no as number;
  await call(request, "sendSave", { term_id: t, student_id: stu[2], kind: "report", k: no, field: "sent_on", value: "2026-03-20", from: "" });
  await rec(2, ""); // 보낸 뒤 기록을 지움 → 지금은 리포트가 없음

  let tels = 0; page.on("request", (r) => { if ((r.postData() ?? "").includes('"action":"studentPhones"')) tels++; });
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, `/#/weiz/class/${t}/reportsend/${c}/${no}`, LOAD.timeout);
  const row = (i: number) => page.locator("main tbody tr").filter({ hasText: KIDS[i] }), day = (i: number) => page.getByLabel(`${KIDS[i]} 보낸 날`, { exact: true });
  await expect(row(1)).toContainText("리포트 없음", LOAD);
  await expect(day(1)).toHaveCount(0);
  await expect(row(1).locator("textarea")).toHaveCount(0);
  await expect(row(1).getByRole("button", { name: /글 복사/ })).toHaveCount(0);
  await expect(row(0).getByRole("button", { name: /글 복사/ })).toHaveCount(1);
  await expect(page.locator("main")).toContainText("보낸 학생 1 / 2명");
  for (const i of [0, 1, 2]) await expect(row(i).locator("td").nth(3), "학부모 연락처").toContainText("010-0000-1234", LOAD);
  for (const width of [1707, 1280] as const) await prPhoto(page, PR, `report-none-send-${width}`, width);
  // 보낸 뒤 기록이 지워진 학생: 보낸 날이 보이고 지울 수 있다. 지우면 다시 적을 수 없다
  await expect(day(2)).toHaveValue("2026-03-20");
  await day(2).fill("");
  await expect(row(2)).toContainText("리포트 없음", LOAD);
  await expect(page.locator("main")).toContainText("보낸 학생 0 / 1명");
  // 있는 학생은 전처럼
  await day(0).fill("2026-03-21");
  await expect(page.locator("main")).toContainText("보낸 학생 1 / 1명", LOAD);
  expect(tels, "연락처는 화면을 다시 그릴 때마다 부르지 않음").toBeLessThan(8);
});
