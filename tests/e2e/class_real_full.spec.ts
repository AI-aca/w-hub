// 실전특강 평가 · 학생 리포트가 박아 둔 만점 · 폭 · 요일 대신 그 시험의 만점을 읽는지: 만점 200 · 240 · 수학만(120)인 시험에서 지원 판단의 폭과 풀이 글,
//   수학만 있는 시험의 환산이 모의고사 종합성적과 같은 수, 실행 계획의 처음 글에 요일이 없음, 과목 구분 '기타'의 한 줄. 셈은 서버 시험(weekly_admit · eval_ratio)이 견준다. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedReport } from "./report_seed";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial", timeout: 240_000 });
test.beforeAll(resetDb);
const S: J = {}, OWNER = "owner@test.kr", LOAD = { timeout: 45_000 }, shot = shooter("class_real_full", false);
/** 과정마다 시험 한 회(학생이 같으므로 학기 기간을 떼어 놓음 — 겹치면 세 시험이 모두 한 과정에 들어가 만점이 평균됨). 안전선은 늘 만점의 80%. near · far = 근접 · 소신의 폭, me = 둘째 학생(75.5%)의 환산 · gap = 안전선과의 차이 */
const SET = [
  { k: "만점200", from: "2026-03-01", to: "2026-04-30", days: ["2026-03-04", "2026-03-11"], conv: { math: "1.2", sci: "0.8" }, sci: 100, cut: { math: 96, sci: 64 }, near: "10점", far: "20점", me: "151.0", gap: "−9.0" },
  { k: "만점240", from: "2026-05-01", to: "2026-06-30", days: ["2026-05-06", "2026-05-13"], conv: { math: "1.2", sci: "1.2" }, sci: 100, cut: { math: 96, sci: 96 }, near: "12점", far: "24점", me: "181.2", gap: "−10.8" },
  { k: "수학만", from: "2026-07-01", to: "2026-08-31", days: ["2026-07-08", "2026-07-15"], conv: { math: "1.2", sci: "0.8" }, sci: 0, cut: { math: 96, sci: null }, near: "6점", far: "12점", me: "90.6", gap: "−5.4" },
] as const;
/** 학생 넷의 백분율과 나와야 하는 판단(같은 백분율이면 만점이 달라도 같은 판단) */
const KIDS = [["가상일학생", 80, "안전"], ["가상이학생", 75.5, "근접"], ["가상삼학생", 70.5, "소신"], ["가상사학생", 69.5, "도전"]] as const;
const WIDTHS = [[1280, 800], [1707, 897]] as const;
const both = async (page: Page, name: string, at?: () => Promise<unknown>) => { for (const [width, height] of WIDTHS) { await page.setViewportSize({ width, height }); await page.waitForTimeout(300); await at?.(); await shot(page, `${name}_${width}`); } };

test("준비: 과정 셋(만점 200 · 240 · 수학만) · 수요일 수업 · 학생 넷 · 1지망 경기과학고", async ({ request }) => {
  const owner = await token(request, OWNER, "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'"], { stdio: "inherit" }); // 모의고사 메뉴는 시험 DB 에서 처음에 닫혀 있음
  const ids: string[] = []; for (const [name] of KIDS) ids.push((await call("studentSave", { name })).id);
  for (const [i, x] of SET.entries()) {
    const at = (L: J[]) => L.find((y) => y.name === `가상 ${x.k}`)!.id as number;
    await call("classSetup", { kind: "course", name: `가상 ${x.k}` }); const course = at((await call("classMeta")).courses);
    await call("classSetup", { kind: "term", course_id: course, name: `가상 ${x.k}`, starts_on: x.from, ends_on: x.to });
    await call("classSetup", { kind: "class", course_id: course, name: `가상 ${x.k}` });
    for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await call("classSetup", { kind: "subject", course_id: course, name, category });
    const m = await call("classMeta", { course_id: course }), term = at(m.terms), cls = at(m.classes), subs = (m.subjects as J[]).filter((y) => y.course_id == null || y.course_id === course);
    await call("rosterAdd", { course_id: course, student_ids: ids });
    for (const r of (await call("rosterList", { course_id: course })).rows as J[]) await call("rosterSave", { course_id: course, student_id: r.student_id, ver: r.ver, class_id: cls });
    for (const [h, sub] of [[18, "대수"], [20, "물리"]] as const) for (const d of x.days) await call("sessionSave", { term_id: term, on_date: d, start_t: `${h}:00`, end_t: `${h + 2}:00`, week_label: d === x.days[0] ? "1주차" : "2주차",
      cells: [{ class_id: cls, subject_id: subs.find((y) => y.name === sub)!.id, staff_id: null, note: "" }] });
    const { aid } = await seedTermMock(call, { term_id: term, school_year: 2098, round: i + 1, date: x.days[1], mathMax: 100, sciMax: x.sci, conv: x.conv, title: `가상 모의 ${x.k}`, rows: KIDS.map(([, p], j) => ({ student_id: ids[j], m: p, s: x.sci ? p : null })), cutoffs: [{ name: "경기", ...x.cut }] });
    for (const id of ids) await call("hopeSave", { term_id: term, student_id: id, field: "hope1", value: "경기과학고", from: "" });
    await seedReport(call, term, { rounds: [1] }); S[x.k] = { term, cls, aid, course };
  }
});

for (const x of SET) test(`${x.k}: 평가 화면의 판단 · 폭 글 · 근접 인원, 리포트의 풀이 글이 그 시험의 만점을 따르고 실행 계획에 요일이 없음`, async ({ page }) => {
  const { term, cls } = S[x.k] as J; await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, `/#/weiz/class/${term}/dash/${cls}`, LOAD.timeout);
  const row = (n: string) => page.locator("table.ev tbody tr", { hasText: n });
  for (const [n, , pv] of KIDS) await expect.soft(row(n).locator(".chip", { hasText: /^(안전|근접|소신|도전)$/ }), `${n} 판단`).toHaveText(pv, LOAD);
  await expect(page.locator(".kpi", { hasText: "1지망 합격선을 넘은 학생" })).toContainText(`${x.near} 안쪽으로 모자란 학생 1명`);
  await both(page, `1_${x.k}_평가`);
  await row(KIDS[1][0]).locator('[data-act="detail"]').click(); const d = page.locator("dialog.ev-sheet"), adm = d.locator("tr", { hasText: "경기과학고" });
  await expect(adm).toContainText(x.me, LOAD); await expect(adm).toContainText("근접");
  const word = d.locator("p.note", { hasText: "안전: 합격선 이상" }); await expect(word).toContainText(`근접: ${x.near} 안쪽으로 모자람 · 소신: ${x.far} 안쪽으로 모자람`);
  await both(page, `2_${x.k}_학생상세`, () => word.scrollIntoViewIfNeeded());
  await page.keyboard.press("Escape"); await page.goto(`/#/weiz/class/${term}/report/${cls}/1`);
  await page.getByRole("table", { name: "학생 리포트 목록" }).getByRole("button", { name: `${KIDS[3][0]} 리포트 보기`, exact: true }).click(LOAD);
  const v = page.getByRole("dialog", { name: "학생 리포트" }); await expect(v.locator(".rp-page")).toHaveCount(3, LOAD);
  const note = v.locator(".rp-page p.note", { hasText: "안전: 안전선 이상" }); await expect(note).toContainText(`근접: −${x.near} 이내 · 소신: −${x.far} 이내 · 도전: 그 아래`);
  await both(page, `3_${x.k}_리포트_판단`, () => note.scrollIntoViewIfNeeded());
  const plan = v.locator(".rp-plan"), text = await plan.innerText(); expect(text).toContain("보강"); expect(text.match(/[월화수목금토일]요일|주말|저녁|네 과목|100분/g), text).toBeNull();
  await both(page, `4_${x.k}_실행계획`, () => plan.scrollIntoViewIfNeeded());
  expect(await v.locator(".rp-page.over").count(), "종이를 넘치지 않음").toBe(0);
});

test("수학만 있는 시험: 모의고사 종합성적의 환산이 실전특강 평가와 같은 수(90.6)", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 }); await openAs(page, OWNER, `/#/weiz/mock/${(S["수학만"] as J).aid}/total`, LOAD.timeout);
  const row = page.getByRole("table", { name: "종합성적" }).locator("tbody tr", { hasText: KIDS[1][0] }); await expect(row).toContainText("90.6", LOAD);
  await both(page, "5_수학만_종합성적", () => row.getByText("90.6").first().scrollIntoViewIfNeeded());
});
