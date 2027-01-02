// 안전 = 환산 총점과 수학 환산을 함께 넘을 때(원장님 답 01-03 — 모의고사 성적표와 같은 뜻), 합격 안전선의 뜻 = 최근 5개년 2단계 지필 통과 실적 기준.
//   총점은 넘고 수학만 모자란 학생이 반 명단 · 학생 상세 · 리포트 종이(학기 리포트 · 모의고사만 리포트)에서 모두 '근접'이고 까닭(수학의 차이)이 보이는지,
//   전에 보낸 종이(v 1)는 그때 글 그대로인지. 셈은 서버 시험(weekly_admit · weekly_report)이 본다. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedReport } from "./report_seed";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = {}, OWNER = "owner@test.kr", LOAD = { timeout: 45_000 }, shot = shooter("report_math_line", false);
const WHY = "최근 5개년 2단계 지필 통과 실적 기준", sqlRun = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
/** 수학 안전선 96 · 총점 안전선 160. [이름, 수학, 과학, 1지망, 판단, 총점 차이, 수학 차이] */
const KIDS = [
  ["가상가안전", 85, 80, "경기과학고", "안전", "+6.0", ""], ["가상나수학", 75, 95, "경기과학고", "근접", "+6.0", "−6.0"],
  ["가상다지망", 75, 95, "", "근접", "+6.0", "−6.0"], ["가상라총점", 82, 70, "경기과학고", "근접", "−5.6", ""]] as const;
const both = async (page: Page, name: string, at?: () => Promise<unknown>) => { for (const [width, height] of [[1280, 800], [1707, 897]] as const) { await page.setViewportSize({ width, height }); await page.waitForTimeout(300); await at?.(); await shot(page, `${name}_${width}`); } };

test("준비: 과정 하나 · 모의고사 한 회(커트라인 수학 96 · 과학 64) · 학생 넷", async ({ request }) => {
  const owner = await token(request, OWNER, "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, owner, "weiz");
  sqlRun("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'");
  const ids: string[] = []; for (const [name] of KIDS) ids.push((await call("studentSave", { name })).id);
  await call("classSetup", { kind: "course", name: "가상 과정" }); const course = ((await call("classMeta")).courses as J[]).find((y) => y.name === "가상 과정")!.id as number;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: "2026-03-01", ends_on: "2026-04-30" }); await call("classSetup", { kind: "class", course_id: course, name: "가상반" });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await call("classSetup", { kind: "subject", course_id: course, name, category });
  const m = await call("classMeta", { course_id: course }), term = (m.terms as J[]).find((y) => y.name === "가상 학기")!.id, cls = (m.classes as J[]).find((y) => y.name === "가상반")!.id, subs = (m.subjects as J[]).filter((y) => y.course_id === course);
  await call("rosterAdd", { course_id: course, student_ids: ids });
  for (const r of (await call("rosterList", { course_id: course })).rows as J[]) await call("rosterSave", { course_id: course, student_id: r.student_id, ver: r.ver, class_id: cls });
  for (const [h, sub] of [[18, "대수"], [20, "물리"]] as const) await call("sessionSave", { term_id: term, on_date: "2026-03-04", start_t: `${h}:00`, end_t: `${h + 2}:00`, week_label: "1주차", cells: [{ class_id: cls, subject_id: subs.find((y) => y.name === sub)!.id, staff_id: null, note: "" }] });
  const { aid } = await seedTermMock(call, { term_id: term, school_year: 2098, round: 1, date: "2026-03-11", mathMax: 100, sciMax: 100, title: "가상 모의", rows: KIDS.map(([, a, b], i) => ({ student_id: ids[i], m: a, s: b })), cutoffs: [{ name: "경기", math: 96, sci: 64 }] });
  for (const [i, k] of KIDS.entries()) if (k[3]) await call("hopeSave", { term_id: term, student_id: ids[i], field: "hope1", value: k[3], from: "" });
  const k1 = await seedReport(call, term, { rounds: [1] }), k2 = await seedReport(call, term, { only: [aid], name: "가상 모의고사만" });
  Object.assign(S, { term, cls, ids, k1, k2 });
});

test("반 명단과 학생 상세: 수학만 모자라면 근접 · 차이 옆에 수학의 차이 · 합격선을 넘은 학생은 한 명", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 }); await openAs(page, OWNER, `/#/weiz/class/${S.term}/dash/${S.cls}`, LOAD.timeout);
  const row = (n: string) => page.locator("table.ev tbody tr", { hasText: n }), card = page.locator(".kpi", { hasText: "1지망 합격선을 넘은 학생" });
  for (const [n, , , hope, pv, gap, short] of KIDS) {
    if (hope) await expect(row(n).locator(".chip", { hasText: /^(안전|근접|소신|도전)$/ }), n).toHaveText(pv, LOAD);
    await expect(row(n)).toContainText(gap); await expect(row(n).getByTestId("math-gap")).toHaveText(short ? [`수학 ${short}`] : []);
  }
  await expect(card.locator(".v")).toHaveText("1명"); await expect(card).toContainText("10점 안쪽으로 모자란 학생 2명(총점은 넘고 수학만 모자란 학생 포함)");
  await both(page, "1_반명단");
  for (const [n, , , hope, , gap, short] of [KIDS[1], KIDS[2]]) {
    await row(n).locator('[data-act="detail"]').click(); const d = page.locator("dialog.ev-sheet"), adm = d.locator("tr", { hasText: "경기과학고" });
    await expect(adm).toContainText("근접", LOAD); await expect(adm).toContainText(gap); await expect(adm.getByTestId("math-gap")).toHaveText(`· 수학 ${short}`);
    const note = d.locator("p.note", { hasText: "안전: 합격선 이상" }); await expect(note).toContainText(`합격선은 ${WHY}으로 정한 점수입니다.`); await expect(note).toContainText("안전: 합격선 이상(환산 총점과 수학 환산 모두)");
    await expect(d).not.toContainText("80%"); await both(page, `2_학생상세_${hope ? "1지망" : "지망없음"}`, () => adm.scrollIntoViewIfNeeded());
    await page.keyboard.press("Escape"); await expect(d).toBeHidden();
  }
  // 엑셀에도 까닭이 남음: 판단 · 총점 차이 · 수학 차이(수학만 모자란 학생만)
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click()]);
  const xl = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows as unknown[][], at = (xl[0] as string[]).indexOf("수학 차이(수학만 모자랄 때)"), nm = (xl[0] as string[]).indexOf("이름");
  for (const [n, , , hope, pv, gap, short] of KIDS) {
    const r = xl.find((x) => x[nm] === n)!, n1 = (x: unknown) => (x == null || x === "" ? "" : Number(String(x).replace("−", "-").replace("+", "")).toFixed(1)); // 엑셀 칸은 반올림하지 않은 값을 담고 한 자리로 보인다
    expect([r[at - 2], n1(r[at - 1]), n1(r[at])], `엑셀 ${n}`).toEqual([hope ? pv : "경기과학고", n1(gap), n1(short)]);
  }
  // 휴대폰 카드: 1지망이 없는 학생의 가까운 학교에도 수학 차이
  await page.setViewportSize({ width: 390, height: 844 }); await page.reload();
  const kid = (n: string) => page.getByRole("list", { name: "반별 성적" }).getByRole("listitem").filter({ hasText: n });
  await expect(kid(KIDS[2][0])).toContainText("지망 없음 · 경기과학고 (+6.0 · 수학 −6.0)", LOAD); await expect(kid(KIDS[1][0])).toContainText("· 수학 −6.0"); await expect(kid(KIDS[0][0])).not.toContainText("수학 −");
  await kid(KIDS[2][0]).scrollIntoViewIfNeeded(); await shot(page, "6_휴대폰카드_390");
});

for (const [what, key] of [["학기 리포트", "k1"], ["모의고사만 리포트", "k2"]] as const) test(`${what}: 종이의 판단 · 총평 · 풀이 글이 같은 뜻이고 한 쪽을 넘치지 않음`, async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 }); await openAs(page, OWNER, `/#/weiz/class/${S.term}/report/${S.cls}/${S[key]}`, LOAD.timeout);
  for (const i of [1, 2, 0]) {
    const [n, , , hope, pv, gap, short] = KIDS[i];
    await page.getByRole("table", { name: "학생 리포트 목록" }).getByRole("button", { name: `${n} 리포트 보기`, exact: true }).click(LOAD);
    const v = page.getByRole("dialog", { name: "학생 리포트" }), tr = v.locator(".rp-t tr", { hasText: "경기" }).filter({ hasText: /안전|근접/ }); await expect(tr).toContainText(pv, LOAD); await expect(tr).toContainText(gap);
    await expect(tr.getByTestId("math-gap")).toHaveText(short ? [`· 수학 ${short}`] : []);
    const note = v.locator(".rp-page p.note", { hasText: "안전: 안전선 이상" }); await expect(note).toContainText(`합격 안전선(${WHY})입니다.`); await expect(note).toContainText("총점은 넘고 수학만 모자라면 근접입니다.");
    if (hope) await expect(v.locator(".rp-call").first()).toContainText(short ? "수학 환산은 안전선 96.0점보다 6.0점 모자랍니다." : `합격 안전선(${WHY})과의 차이는 +6.0점입니다.`);
    if (hope && key === "k1") await expect(v.locator(".rp-sum")).toContainText(short ? "환산 총점으로는 합격 안전선을 넘었지만 수학 환산이 6.0점 모자라 '근접' 구간입니다." : "합격 안전선보다 6.0점 높아 '안전' 구간입니다.");
    await expect(v).not.toContainText("80%"); expect(await v.locator(".rp-page.over").count(), "종이를 넘치지 않음").toBe(0);
    if (i < 2) await both(page, `3_${what}_${n}_판단`, () => note.scrollIntoViewIfNeeded());
    if (i === 1) await both(page, `4_${what}_${n}_총평`, () => v.locator(".rp-call").first().scrollIntoViewIfNeeded());
    await page.keyboard.press("Escape"); await expect(v).toBeHidden();
  }
});

test("보낸 때의 종이: 전에 보낸 것(v 1)은 그때의 판단과 풀이 글 그대로 · 지금 종이는 새 뜻 · 판단이 그대로인 학생은 '달라짐'이 아님", async ({ page, request }) => {
  const owner = await token(request, OWNER, "원장");
  for (const i of [0, 1]) await apiCall(request, "sendSave", { term_id: S.term, student_id: S.ids[i], kind: "report", k: S.k1, field: "sent_on", value: "2026-03-20", from: "" }, owner, "weiz");
  // 전에 담은 꼴로: v 1 · 수학 칸 없음 · 판단 안전 · 옛 뜻 글
  sqlRun(`update class.sends set paper = jsonb_set(replace(regexp_replace(paper::text, ', "math": [{]"m": [^}]*[}]|"math": [{][^}]*[}], ', '', 'g'), '${WHY}', '합격률 80% 이상')::jsonb, '{v}', '1') where student_id in ('${S.ids[0]}', '${S.ids[1]}')`);
  sqlRun(`update class.sends set paper = jsonb_set(paper, '{r,adm,1,pv}', '"안전"') where student_id = '${S.ids[1]}'`);
  await page.setViewportSize({ width: 1707, height: 897 }); await openAs(page, OWNER, `/#/weiz/class/${S.term}/report/${S.cls}/${S.k1}`, LOAD.timeout);
  const list = page.getByRole("table", { name: "학생 리포트 목록" }); await expect(list.getByRole("button", { name: `${KIDS[1][0]} 보낸 때 것 보기` })).toBeVisible(LOAD);
  await expect(list.getByRole("button", { name: `${KIDS[0][0]} 보낸 때 것 보기` })).toHaveCount(0);
  await list.getByRole("button", { name: `${KIDS[1][0]} 보낸 때 것 보기` }).click(); const v = page.getByRole("dialog", { name: "보낸 때의 학생 리포트" }), note = v.locator(".rp-page p.note", { hasText: "안전: 안전선 이상" });
  await expect(note).toHaveText(/커트라인은 합격 안전선\(합격률 80% 이상\)입니다\. .*안전: 안전선 이상 · 근접: −10점 이내 · 소신: −20점 이내 · 도전: 그 아래$/, LOAD);
  await expect(v.locator(".rp-t tr", { hasText: "경기과학고" })).toContainText("안전"); await both(page, "5_보낸때종이", () => note.scrollIntoViewIfNeeded());
});
