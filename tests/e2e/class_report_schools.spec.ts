// 학생 리포트 2쪽 '지원 가능 영재학교': 커트라인 줄 이름이 쉼표로 여러 학교를 묶은 꼴이어도 1지망 학교마다 맞는 줄에 이어진다(총괄 12-29 — 쓰고 있는 이름 다섯 가지 · 두 짜임). 자료는 모두 가상.
import { expect as baseExpect, test } from "@playwright/test";
import { SCHOOL_NAMES } from "../../supabase/functions/api/lib/weekly_admit";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";

const expect = baseExpect.configure({ timeout: 45_000 });
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(resetDb);
const S: J = {}, shot = shooter("class_report_schools");
const SJ = SCHOOL_NAMES[6].slice(0, 2);
const kid = (i: number) => `가상지망${"가나다라마바사아"[i]}`;
/** 회마다의 커트라인 줄: 1 · 2회 = 첫 짜임, 3회 = 둘째 짜임(환산 수학 + 과학). 과학을 학생의 과학 환산(56)과 같게 두어 총점이 넘으면 수학도 넘음 — 여기서는 총점의 차이만 봄 */
const line = (name: string, sum: number) => ({ name, math: sum - 56, sci: 56 });
const A = [line("서울, 경기, KSA", 150), line("인천, 대구, 대전", 130), line(`광주, ${SJ}`, 120)], B = [line("서울, 경기, KSA", 150), line(`인천, 대구, 대전, ${SJ}`, 130), line("광주", 110)];
/** 안전선 평균(세 회) — 학교 차례 */
const WANT = ["150.0", "150.0", "150.0", "130.0", "130.0", "130.0", "123.3", "116.7"];

test("준비: 1지망이 다른 학생 여덟 · 모의고사 세 회", async ({ request }) => {
  const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  await call("classSetup", { kind: "course", name: "가상 지망 과정" });
  const course = (await call("classMeta")).courses[0].id;
  await call("classSetup", { kind: "term", course_id: course, name: "[시험] 지망", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call("classSetup", { kind: "class", course_id: course, name: "가상지망반" });
  await call("classSetup", { kind: "subject", course_id: course, name: "가상대수", category: "수학" });
  const m = await call("classMeta");
  S.term = m.terms[0].id; S.cls = m.classes[0].id;
  const ids: string[] = [];
  for (let i = 0; i < SCHOOL_NAMES.length; i++) ids.push((await call("studentSave", { name: kid(i) })).id);
  await call("rosterAdd", { course_id: course, student_ids: ids });
  for (const r of (await call("rosterList", { course_id: course })).rows as J[]) await call("rosterSave", { course_id: course, student_id: r.student_id, ver: r.ver, class_id: S.cls });
  for (const [i, date] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock(call, { term_id: S.term, school_year: 2098, round: i + 1, date, mathMax: 40, sciMax: 30,
    rows: ids.map((student_id) => ({ student_id, m: 30, s: 21 })), cutoffs: i < 2 ? A : B }); // 환산 90 + 56 = 146
  for (const [i, id] of ids.entries()) await call("hopeSave", { term_id: S.term, student_id: id, field: "hope1", value: SCHOOL_NAMES[i], from: "" });
  const ses = await call("sessionSave", { term_id: S.term, on_date: "2026-03-04", start_t: "18:00", end_t: "20:00", week_label: "1주차", cells: [{ class_id: S.cls, subject_id: m.subjects[0].id, staff_id: null, note: "" }] });
  S.ses = (ses.sessions as J[]).find((x) => x.on_date === "2026-03-04")!.id;
  await seedReport(call, S.term);
});

test("1지망 여덟 학교: 저마다 맞는 커트라인 줄의 안전선 평균 · 차이 · 판단이 나오고 '커트라인 없음'이 없음", async ({ page }) => {
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/report/${S.cls}/1`, 60_000);
  const list = page.getByRole("table", { name: "학생 리포트 목록" }), v = page.getByRole("dialog", { name: "학생 리포트" });
  for (const [i, school] of SCHOOL_NAMES.entries()) {
    await list.getByRole("button", { name: `${kid(i)} 리포트 보기`, exact: true }).click();
    await expect(v.locator(".namebox").first()).toHaveText(kid(i));
    const rows = v.locator(".rp-page").nth(1).locator("table", { hasText: "안전선 평균" }).locator("tbody tr");
    await rows.first().scrollIntoViewIfNeeded();
    await shot(page, `1지망_${i + 1}`);
    const got = (await rows.allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim()), mine = got.filter((x) => x.includes("1지망"));
    expect.soft(got.length, `${school}: 줄 여덟`).toBe(8);
    const gap = 146 - Number(WANT[i]), sign = gap >= 0 ? `+${gap.toFixed(1)}` : `−${(-gap).toFixed(1)}`;
    expect.soft(mine, `${school} 줄`).toEqual([`${school}${i === 2 ? "(부산)" : ""} ${WANT[i]} 146.0 ${sign} ${gap >= 0 ? "안전" : "근접"} 1지망`]);
    expect.soft(got.join(" / ")).not.toContain("커트라인 없음");
    await page.keyboard.press("Escape");
    await expect(v).toHaveCount(0);
  }
});

test("안전선과의 차이가 0.0 으로 보일 때: 같음 0.0 · 모자람 '0.1 미만 모자람' · 넘음 '0.1 미만 넘음' · 0.2 모자람 −0.2 — 판단과 어긋나 보이지 않고 종이를 넘지 않음(틀139)", async ({ page, request }) => {
  const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  const id = ((await call("rosterList", { course_id: (await call("classMeta")).courses[0].id })).rows as J[]).find((r) => r.name === kid(0))!.student_id;
  // 네 줄의 안전선 = 146 − 차이(같음 · −0.03 · +0.03 · −0.2). 마지막 회 하나만 넣은 리포트
  const { no } = await seedTermMock(call, { term_id: S.term, school_year: 2098, round: 4, date: "2026-03-28", mathMax: 40, sciMax: 30, rows: [{ student_id: id, m: 30, s: 21 }],
    cutoffs: [line("서울, 경기, KSA", 146), line("인천, 대구, 대전", 146.03), line("광주", 145.97), line(SJ, 146.2)] });
  const rep = await seedReport(call, S.term, { name: "차이", rounds: [no!] });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/report/${S.cls}/${rep}`, 60_000);
  await page.getByRole("table", { name: "학생 리포트 목록" }).getByRole("button", { name: `${kid(0)} 리포트 보기`, exact: true }).click();
  const p2 = page.getByRole("dialog", { name: "학생 리포트" }).locator(".rp-page").nth(1), tb = p2.locator("table", { hasText: "안전선 평균" });
  await tb.locator("tbody tr").first().scrollIntoViewIfNeeded();
  await shot(page, "안전선_차이_네_경우");
  const cells = await tb.locator("tbody tr").evaluateAll((L) => L.map((r) => [...r.querySelectorAll("td")].slice(1, 5).map((x) => (x.textContent ?? "").trim())));
  const [zero, less, more, two] = [["146.0", "146.0", "0.0", "안전"], ["146.0", "146.0", "0.1 미만 모자람", "근접"], ["146.0", "146.0", "0.1 미만 넘음", "안전"], ["146.2", "146.0", "−0.2", "근접"]];
  expect(cells).toEqual([zero, zero, zero, less, less, less, two, more]);
  expect(await tb.evaluate((t) => { const b = t.closest(".tbox")!; return b.scrollWidth - b.clientWidth; }), "표가 옆으로 넘치지 않음").toBeLessThanOrEqual(0);
  expect(await tb.locator("tbody td:nth-child(4)").evaluateAll((L) => L.map((x) => { const r = document.createRange(); r.selectNodeContents(x); return r.getClientRects().length; })), "차이는 한 줄").toEqual(Array(8).fill(1));
});

test("평가 화면(명단 · 상세 표 · 1지망 줄)도 같은 글: 0.03 모자람 = '0.1 미만 모자람 · 근접' · 10.03 모자람 = '−10.03 · 소신'(틀139)", async ({ page, request }) => {
  const owner = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  const id = ((await call("rosterList", { course_id: (await call("classMeta")).courses[0].id })).rows as J[]).find((r) => r.name === kid(0))!.student_id;
  await call("recordSave", { session_id: S.ses, class_id: S.cls, student_id: id, field: "hw", value: "A" }); // 평가 명단은 주간 기록이 있는 학생이 한 명이라도 있어야 보임
  // 평가는 커트라인이 있는 최근 세 회를 봄 → 세 회 모두 같은 안전선
  for (const [i, date] of ["2026-04-04", "2026-04-11", "2026-04-18"].entries()) await seedTermMock(call, { term_id: S.term, school_year: 2098, round: 5 + i, date, mathMax: 40, sciMax: 30, rows: [{ student_id: id, m: 30, s: 21 }],
    cutoffs: [line("서울, 경기, KSA", 146.03), line("인천, 대구, 대전", 156.03), line("광주", 145.97), line(SJ, 146)] });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/dash/${S.cls}`, 60_000);
  const row = page.locator("table.ev tbody tr", { hasText: kid(0) });
  // 표의 끝 세 칸: 1지망 · 1지망 판단 · 합격선과 차이(한 칸에 한 가지)
  await expect(page.locator("table.ev thead th").filter({ hasText: /1지망|합격선/ })).toHaveText(["1지망", "1지망 판단", "합격선과 차이"]);
  await expect.poll(async () => (await row.locator("td").allInnerTexts()).slice(-3).map((x) => x.replace(/\s+/g, " ").trim())).toEqual([SCHOOL_NAMES[0], "근접", "0.1 미만 모자람"]);
  await row.locator('[data-act="detail"]').click();
  const sheet = page.locator("dialog.ev-sheet"), tb = sheet.locator("table", { hasText: "영재학교" });
  await expect(sheet.locator(".rec")).toContainText(`1지망 ${SCHOOL_NAMES[0]} → 근접 (합격선 0.1 미만 모자람)`);
  await tb.locator("tbody tr").first().scrollIntoViewIfNeeded();
  await shot(page, "평가_안전선_차이");
  const got = await tb.locator("tbody tr").evaluateAll((L) => L.map((r) => [...r.querySelectorAll("td")].slice(3, 5).map((x) => (x.textContent ?? "").trim())));
  const less = ["0.1 미만 모자람", "근접"], far = ["−10.03", "소신"];
  expect(got).toEqual([less, less, less, far, far, far, ["0.0", "안전"], ["0.1 미만 넘음", "안전"]]);
});
