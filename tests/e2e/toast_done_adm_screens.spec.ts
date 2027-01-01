// 리포트 · 입시 화면이 제 글로 알린 붉은 알림(오른쪽 아래): 그사이 다른 분이 고쳐 저장되지 않은 것을, 새로 본 값으로 다시 저장해 되면 거둔다 — 진짜 화면 두 자리
//   (실전특강 › 학생 리포트의 리포트 삭제 · 지원·합격 › 지원 결과). 다른 리포트의 삭제로는 남는다. 여섯 자리의 셈은 toast_done_adm.spec.ts(브라우저 없이). 자료는 모두 가상.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { sql } from "./click_audit_seed";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 20_000 });
const PR = 1057, WS = "weiz", OWNER = "owner@test.kr", KID = "가상알림학생", S: J = {};
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('class', 'scores_weekly', 'admission')`);
  S.owner = await token(request, OWNER, "원장");
  const call = (action: string, body: J = {}) => apiCall(request, action, body, S.owner, WS);
  const id = (await call("studentSave", { name: KID, school_name: "가상중학교" })).id;
  // 실전특강: 반 하나 · 수업 하나 · 이름이 다른 리포트 둘
  await call("classSetup", { kind: "course", name: "가상 알림과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: "2026-03-01", ends_on: "2026-03-31" });
  await call("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  await call("classSetup", { kind: "class", course_id: course, name: "가상알림반" });
  const m = await call("classMeta"), term = S.term = m.terms[0].id, cls = m.classes[0].id;
  await call("rosterAdd", { course_id: course, student_ids: [id] });
  await call("rosterSave", { course_id: course, student_id: id, ver: (await call("rosterList", { course_id: course })).rows[0].ver, class_id: cls });
  await call("sessionSave", { term_id: term, on_date: "2026-03-07", start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: cls, subject_id: m.subjects[0].id }] });
  const on = (await call("reportSets", { term_id: term })).terms.find((t: J) => t.id === term).weeks[0];
  S.rep = { term_id: term, mocks_only: false, from: { term_id: term, on: on.from }, to: { term_id: term, on: on.to }, mock_ids: [], target: "all", class_ids: [], student_ids: [] };
  for (const name of ["가상 리포트 하나", "가상 리포트 둘"]) await call("reportSetSave", { ...S.rep, name });
  // 입시: 영재학교 · 과학고에 지원한 학생 하나
  await call("studentTrackSave", { student_id: id, school_year: 2028 });
  const row = (await call("admList")).rows.find((r: J) => r.name === KID);
  S.track = row.track_id;
  await call("admProfileSave", { track_id: S.track, ver: row.ver, track_ver: row.track_ver, gifted_school: "가상영재학교", target_school: "가상과학고" });
});

/** 다른 분이 다른 창에서 한 일 */
const other = (page: Page, action: string, body: J = {}) => apiCall(page.request, action, body, S.owner, WS);
const red = (page: Page) => page.locator("#toasts .toast.bad:not(.out)");
const photo = async (page: Page, name: string) => { for (const w of [1707, 1280] as const) await prPhoto(page, PR, `${name}${w === 1707 ? "" : "-1280"}`, w); };

test("리포트 삭제: 그사이 다른 분이 고쳐 삭제되지 않음 → 다른 리포트 삭제로는 남고, 새로 보고 다시 삭제해 되면 거둠", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/class/${S.term}/report`);
  const press = async (name: string) => {
    await page.getByRole("button", { name: `${name} 삭제`, exact: true }).click();
    await page.getByRole("dialog", { name: "리포트를 삭제할까요?" }).getByRole("button", { name: "삭제", exact: true }).click();
  };
  const row = (name: string) => page.getByRole("table", { name: "만든 리포트 목록" }).locator("tbody tr").filter({ hasText: name }), SAID = "그사이 다른 분이 이 리포트를 고쳐 삭제하지 않았습니다. 다시 확인해 주세요.";
  await expect(row("가상 리포트 하나")).toHaveCount(1);
  const one = (await other(page, "reportSets", { term_id: S.term })).sets.find((s: J) => s.name === "가상 리포트 하나");
  await other(page, "reportSetSave", { ...S.rep, no: one.no, ver: one.ver, name: "가상 리포트 하나(다른 분이 고침)" });
  await press("가상 리포트 하나");
  await expect(red(page)).toHaveText(SAID);
  await expect(row("가상 리포트 하나(다른 분이 고침)"), "새로 본 이름").toHaveCount(1);
  await press("가상 리포트 둘");
  await expect(row("가상 리포트 둘")).toHaveCount(0);
  await expect(red(page), "다른 리포트가 삭제된 것으로는 남음").toHaveText(SAID);
  await photo(page, "report-delete-before");
  await press("가상 리포트 하나(다른 분이 고침)");
  await expect(row("가상 리포트 하나")).toHaveCount(0);
  await expect(red(page), "같은 리포트를 다시 삭제해 되면 거둠").toHaveCount(0);
  await photo(page, "report-delete-after");
});

test("지원 결과 고르기: 그사이 다른 분이 바꿔 저장되지 않음 → 같은 칸을 다시 골라 되면 거둠", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/apply`);
  await page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: "과학고" }).click();
  const cell = (i: number) => page.locator("select.pass").nth(i), pick = async (i: number, v: string) => {
    const r = page.waitForResponse((x) => (x.request().postData() ?? "").includes('"admPassSave"')); await cell(i).selectOption(v); return (await r).status();
  };
  await expect(cell(0)).toBeEnabled();
  const ver = (await other(page, "admList")).rows.find((r: J) => r.track_id === S.track).ver;
  await other(page, "admPassSave", { track_id: S.track, key: "gifted_1st", value: "불", ver });
  expect(await pick(0, "합"), "서버가 받지 않음").toBe(409);
  const SAID = /^다른 분이 먼저 .*학생의 결과를 바꿨습니다\. 최신 값을 다시 불러왔으니 확인한 뒤 다시 골라 주세요\.$/;
  await expect(red(page)).toHaveText(SAID);
  await expect(cell(0), "저장된 값으로 돌아옴").toHaveValue("대기");
  await photo(page, "apply-before");
  expect(await pick(0, "합")).toBe(200);
  await expect(red(page), "같은 칸을 다시 골라 되면 거둠").toHaveCount(0);
  await expect(cell(0)).toHaveValue("합");
  await photo(page, "apply-after");
});
