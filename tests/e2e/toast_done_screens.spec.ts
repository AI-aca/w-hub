// 저장이 안 되어 뜬 붉은 알림(오른쪽 아래)은 같은 저장이 다시 되면 거둔다 — 선생님 화면 대표 다섯 곳(내신 성적 입력 · 모의고사 성적 입력 · 실전특강 주간 기록 · 학생 · 온라인 진단 응시 관리).
//   그사이 다른 학생의 저장이 된 것으로는 거두지 않는다. 셈의 자세한 갈래는 toast_done.spec.ts(브라우저 없이). 공용 한 곳(shared/ui/net_lost.ts doneToasts)이 한다. 자료는 모두 가상.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { sql } from "./click_audit_seed";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, WS as WSB } from "./diag_kit";
import { resetDb } from "./fixtures";
import { calYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { SHEET_RULES } from "./sheet_rules";
import { API } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
const WS = "weiz", OWNER = "owner@test.kr", NO = "가상 까닭으로 저장하지 않았습니다.", A = "가상알림하나", B = "가상알림두울";
const S: J = {};
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('scores_mock', 'scores_naesin', 'class', 'scores_weekly', 'analysis')`);
  const T = await diagAccounts(request, "td"), call = (action: string, body: J = {}) => apiCall(request, action, body, T.owner!, WS);
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  const ids: string[] = [];
  for (const name of [A, B]) ids.push((await call("studentSave", { name, center_id: cid })).id);
  // 모의고사: 수학 한 문항
  S.mock = (await call("mockCreate", { school_year: calYear, round: 1, title: "가상 알림 모의고사" })).id;
  await call("mockItemAdd", { id: S.mock, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] });
  await call("mockTakerAdd", { id: S.mock, student_ids: ids });
  // 내신
  await call("naesinSubjectSave", { center_id: cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${WS}', ${cid}, '가상알림중', '중')`);
  const school = ((await call("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상알림중")!.id;
  const exam = (await call("naesinExamEnsure", { center_id: cid, school_year: calYear, semester: 1, period: "중간", subject: "수학" })).id;
  for (const name of [A, B]) {
    const id = (await call("naesinStudentAdd", { center_id: cid, school_year: calYear, school_id: school, grade_at: "중2", name: `${name}내신` })).student.id;
    await call("naesinRowAdd", { id: exam, school_id: school, grade_at: "중2", student_id: id, score: "88" });
  }
  S.naesin = `/#/${WS}/naesin?c=${cid}&y=${calYear}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`;
  // 기출 분석: 문항 하나가 든 시험 하나
  const paper = { school_id: school, school_year: calYear, subject: "수학", grade: 2, semester: 1, period: "중간" };
  S.paper = (await call("anaEnsure", paper)).id;
  await call("anaRowAdd", { id: S.paper, values: { no: "1", content: "가상 문항" }, client_key: "toast-one" });
  S.ana = `/#/${WS}/analysis/input?c=${cid}&y=${calYear}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${school}&g=2&e=${encodeURIComponent("1-중간")}`;
  // 실전특강: 반 하나 · 수업 하나
  await call("classSetup", { kind: "course", name: "가상 알림과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("rulesSave", { course_id: course, ...SHEET_RULES });
  await call("classSetup", { kind: "term", course_id: course, name: "가상 학기" });
  await call("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  await call("classSetup", { kind: "class", course_id: course, name: "가상알림반" });
  const m = await call("classMeta"), term = m.terms[0].id, cls = m.classes[0].id, sub = m.subjects.find((x: J) => x.name === "대수").id;
  await call("sessionSave", { term_id: term, on_date: `${calYear}-11-07`, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [{ class_id: cls, subject_id: sub }] });
  await call("weekSave", { term_id: term, category: "수학", label: "1주차" });
  const week = (await call("classTerm", { term_id: term })).weeks.find((x: J) => x.label === "1주차").id;
  for (const id of ids) {
    await call("rosterAdd", { course_id: course, student_ids: [id] });
    const r = (await call("rosterList", { course_id: course })).rows.find((x: J) => x.student_id === id);
    await call("rosterSave", { course_id: course, student_id: id, ver: r.ver, class_id: cls });
  }
  S.week = `/#/${WS}/class/${term}/week/now/${cls}/${sub}/${week}`;
  // 학생: 명단에서 뺀 학생
  S.out = (await call("studentSave", { name: "가상알림보관", center_id: cid })).id;
  await call("studentArchive", { id: S.out, archived: true, leave_classes: false });
  // 온라인 진단: 입장 코드 둘
  const p = await diagPaper(request, T.owner!, "가상 알림 시험지", 30);
  for (const name of [A, B]) await diagIssue(request, T.de!, p.pid, name);
});

/** 다음 한 번만 서버가 받지 않음 */
async function refuseNext(page: Page, action: string): Promise<void> {
  let left = 1;
  await page.route(API, (r) => left && (r.request().postData() ?? "").includes(`"action":"${action}"`) && left-- ? r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ ok: false, error: NO, code: "bad" }) }) : r.fallback());
}
const red = (page: Page) => page.locator("#toasts .toast.bad:not(.out)");
/** save = 저장 누르기 · other = 다른 학생의 같은 저장 · text = 알림 글(까닭 앞에 칸 이름을 적는 화면). 막힘 → 알림 → 다른 학생의 저장이 됨(그대로) → 같은 저장이 됨(거둠) */
async function walk(page: Page, name: string, action: string, save: (n: number) => Promise<void>, other?: () => Promise<void>, text = NO): Promise<void> {
  const passed = () => page.waitForResponse((r) => r.url() === API && r.status() === 200 && r.request().postDataJSON()?.action === action);
  await refuseNext(page, action);
  await save(0);
  await expect(red(page)).toHaveText(text);
  if (other) {
    const done = passed(); await other(); await done; await page.waitForTimeout(400);
    await expect(red(page), "다른 학생의 저장이 된 것으로는 남음").toHaveText(text);
  }
  for (const w of [1707, 1280] as const) await prPhoto(page, 0, `${name}-before${w === 1707 ? "" : "-1280"}`, w);
  const done = passed(); await save(1); await done;
  await expect(red(page), "같은 저장이 되면 거둠").toHaveCount(0);
  await page.waitForTimeout(600); // 실패 띠는 0.3초 뒤에 뜬다(net.ts)
  await expect(page.locator("#net .net-band")).toHaveCount(0);
  for (const w of [1707, 1280] as const) await prPhoto(page, 0, `${name}-after${w === 1707 ? "" : "-1280"}`, w);
}

test("내신 성적 입력: 막힌 점수를 고쳐 다시 넣으면 거둠", async ({ page }) => {
  await openAs(page, OWNER, S.naesin);
  const cell = (n: string) => page.getByLabel(`가상알림중 중2 ${n}내신 점수`), put = async (n: string, v: string) => { await cell(n).fill(v); await cell(n).blur(); };
  await walk(page, "naesin", "naesinCell", (i) => put(A, ["71", "72"][i]!), () => put(B, "90"));
});
test("모의고사 성적 입력: 막힌 점수를 고쳐 다시 넣으면 거둠", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/mock/${S.mock}/input`);
  const cell = (n: string) => page.getByLabel(new RegExp(`${n}.*수학 1번$`)), put = async (n: string, v: string) => { await cell(n).fill(v); await cell(n).blur(); };
  await walk(page, "mock", "mockCell", (i) => put(A, ["3", "4"][i]!), () => put(B, "5"));
});
test("실전특강 주간 기록: 막힌 칸을 고쳐 다시 넣으면 거둠", async ({ page }) => {
  await openAs(page, OWNER, S.week);
  const cell = (n: string) => page.getByLabel(`${n} 태도 지적`, { exact: true }), put = async (n: string, v: string) => { await cell(n).fill(v); await cell(n).blur(); };
  await walk(page, "week", "recordSave", (i) => put(A, ["1", "2"][i]!), () => put(B, "3"), `${A} 태도 지적: 1회를 저장하지 않았습니다. ${NO}`); // 칸 이름과 친 값을 앞에 적는다(할 일 167번)
});
test("학생: 막힌 [명단에 다시 넣기]를 다시 누르면 거둠", async ({ page }) => {
  await openAs(page, OWNER, `/#/${WS}/students/${S.out}`);
  await walk(page, "student", "studentArchive", () => page.getByRole("button", { name: "명단에 다시 넣기" }).click());
});
test("온라인 진단 응시 관리: 막힌 [코드 못 쓰게 하기]를 다시 누르면 거둠", async ({ page }) => {
  await openAs(page, "td-de@test.kr", `/#/${WSB}/diag/sessions`);
  const press = async (n: string) => {
    await page.locator("[data-testid=diag-sessions] tr", { hasText: n }).getByRole("button", { name: "코드 못 쓰게 하기" }).click();
    await page.getByRole("dialog", { name: "코드 못 쓰게 하기" }).getByRole("button", { name: "못 쓰게 하기" }).click();
  };
  await walk(page, "diag", "diagSessionRevoke", () => press(A), () => press(B));
});
test("기출 시험 삭제: 그사이 다른 분이 고쳐 서버가 받지 않았다고 답한 것(까닭 글 없음)도 새로 보고 다시 삭제하면 거둠", async ({ page, request }) => {
  await openAs(page, OWNER, S.ana);
  const del = page.locator(".main .an-danger").getByRole("button", { name: "시험 삭제" }), SAID = "다른 분이 먼저 고쳤습니다. 최신 내용을 불러옵니다.";
  await expect(del).toBeEnabled();
  await apiCall(request, "anaRowAdd", { id: S.paper, values: { no: "2", content: "가상 다른 분이 넣은 문항" }, client_key: "toast-two" }, await token(request, OWNER, "원장"), WS);
  const press = async () => { await del.click(); await page.getByRole("dialog", { name: "시험 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); };
  await press();
  await expect(red(page)).toHaveText(SAID);
  await expect(page.locator("main table tbody tr").nth(1), "다른 분이 넣은 줄까지 새로 보임").toBeVisible();
  for (const w of [1707, 1280] as const) await prPhoto(page, 0, `paper-before${w === 1707 ? "" : "-1280"}`, w);
  await press();
  await expect(red(page), "다시 삭제해 되면 거둠").toHaveCount(0);
  for (const w of [1707, 1280] as const) await prPhoto(page, 0, `paper-after${w === 1707 ? "" : "-1280"}`, w);
});
