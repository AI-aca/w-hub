// 온라인 진단 › 평가·채점 관리 화면 시험(8-B). 자료는 모두 지어낸 가상 자료.
// 차례: 권한별 왼쪽 목록(진단 보기 = 응시 기록 · 편집 = 응시 관리·채점 관리·점수 직접 넣기·설정 학급 평균까지) → 응시 관리(코드 발급 창 · 한 번만 보임)
//       → 채점 관리(서술형 점수 넣기 · 확정) → 성적표 보기 창(고친 코멘트는 옮기기·닫기 전에 물음) → 점수 직접 넣기(영역별 새로 · 고치기 ·
//       문제은행 권한 없이 문항별 기록 고치기는 점수 그대로) → 응시 기록 · 통계 · 학급 평균 탭 → 두 너비 사진
//       → 응시 관리 폐기 까닭(이름 5번 틀림·선생님) · 응시 중 폐기한 응시 [제출로 마감](묻고 → 제출함 → 채점 관리에 보임).
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, widthsCheck } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, diagTake, examCall, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { burst, folded } from "./toast_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_admin");
/** 1707 너비 사진 한 장(찍은 뒤 원래 너비로) */
const wide = async (page: Page, name: string) => { const vp = page.viewportSize(); await page.setViewportSize({ width: 1707, height: 960 }); await shot(page, name); if (vp) await page.setViewportSize(vp); };
const S: J = {};
const url = (scr: string, p?: number) => `/#/${WS}/diag/${scr}${p ? `?p=${p}` : ""}`;
const side = (page: Page) => page.locator(".side").getByRole("link");
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });

test("준비: 계정 · 시험지 · 제출한 응시 둘(API)", async ({ request }) => {
  S.T = await diagAccounts(request, "da");
  S.p = await diagPaper(request, S.T.owner, "가상 진단 관리 A", 40);
  const q = S.p.q as number[];
  S.a1 = await diagTake(request, S.T.de, S.p.pid, "가상학생가", { [q[0]]: "2", [q[1]]: "1,3", [q[2]]: "apple", [q[3]]: "가상 작문" }, "가상A반");
  S.a2 = await diagTake(request, S.T.de, S.p.pid, "가상학생나", { [q[0]]: "1", [q[2]]: "red car" }, "가상A반");
});

// 성적표·통계는 온라인 진단 편집부터(결정 등록부 56:332 Q-14 — 서버 diagReport · diagStats 와 같음)
test("권한: 진단 보기는 응시 기록만 · 응시 관리 · 성적표 · 통계는 막힘", async ({ page }) => {
  await openAs(page, "da-dv@test.kr", url("attempts", S.p.pid));
  await expect(side(page)).toHaveText(["응시 기록"]);
  await expect(page.getByTestId("diag-attempts")).toContainText("가상학생가");
  await wide(page, "side_viewer_1707"); // 숨긴 뒤 왼쪽 목록에 빈 묶음이 없는지 보는 사진
  for (const scr of ["sessions", "report", "stats"]) {
    await page.goto(url(scr, S.p.pid));
    await expect(page.getByText("성적·온라인 진단 입력 권한이 있어야 열 수 있습니다.", { exact: false })).toBeVisible();
  }
});

test("권한: 진단 편집은 응시 관리·채점·점수 직접 넣기·설정(학급 평균 탭만)", async ({ page }) => {
  await openAs(page, "da-de@test.kr", url(""));
  await expect(side(page)).toHaveText(["응시 관리", "채점 관리", "성적표", "점수 직접 넣기", "응시 기록", "통계", "온라인 진단 설정"]);
  await page.goto(url("settings"));
  await expect(page.locator(".head .tabs")).toHaveText("학급 평균");
});

test("응시 관리: 입장 코드 발급 창(코드 한 번만) · 목록 · 폐기", async ({ page }) => {
  await openAs(page, "da-de@test.kr", url("sessions", S.p.pid));
  await expect(page.getByTestId("diag-exam-url")).toContainText("?diag=1");
  await page.getByTestId("diag-issue").click();
  const d = dlg(page, "입장 코드 발급");
  await d.getByTestId("diag-taker").fill("가상학생다");
  await d.getByTestId("diag-issue-go").click();
  const code = dlg(page, "입장 코드");
  await expect(code.getByTestId("diag-code")).toHaveText(/^[A-Z2-9]{4} [A-Z2-9]{4}$/);
  await shot(page, "issue_code");
  await code.getByRole("button", { name: "확인" }).click();
  const rows = page.getByTestId("diag-sessions");
  await expect(rows).toContainText("가상학생다");
  await expect(rows.locator("tr", { hasText: "가상학생다" })).toContainText("코드 줌");
  await rows.locator("tr", { hasText: "가상학생다" }).getByRole("button", { name: "코드 못 쓰게 하기" }).click();
  await page.getByRole("dialog", { name: "코드 못 쓰게 하기" }).getByRole("button", { name: "못 쓰게 하기" }).click();
  await expect(rows.locator("tr", { hasText: "가상학생다" })).toContainText("못 쓰게 함");
  await widthsCheck(page, "응시 관리", "sessions", shot);
  // 왼쪽 위 칸 [+ 입장 코드 발급]은 응시 관리에선 숨김(머리 단추와 겹침), 다른 화면에선 같은 창(창 제목·안내도 '입장 코드')
  await expect(page.getByTestId("diag-issue-side")).toHaveCount(0);
  await page.goto(url("grading", S.p.pid));
  await page.getByTestId("diag-issue-side").click();
  await expect(dlg(page, "입장 코드 발급")).toBeVisible();
  await dlg(page, "입장 코드 발급").getByRole("button", { name: "취소" }).click();
});

test("채점 관리: 서술형 점수 넣기 → 저장 → 확정", async ({ page, request }) => {
  await openAs(page, "da-de@test.kr", url("grading", S.p.pid));
  const list = page.getByTestId("diag-grading");
  await expect(list).toContainText("가상학생가");
  await widthsCheck(page, "채점 관리", "grading", shot);
  await list.locator("tr", { hasText: "가상학생가" }).getByRole("button", { name: "채점하기" }).click();
  const d = dlg(page, "채점");
  await expect(d).toContainText("가상 작문 모범");
  await expect(d.getByTestId("diag-grade-confirm")).toBeDisabled();
  await d.getByTestId("diag-score-4").fill("3.5");
  await d.getByTestId("diag-grade-save").click();
  await expect(page.locator("#toasts .toast").last()).toContainText("저장했습니다.");
  await shot(page, "grade_dialog");
  await d.getByTestId("diag-grade-confirm").click();
  await expect(page.locator("#toasts .toast").last()).toContainText("확정했습니다.");
  const one = await apiCall(request, "diagGradeGet", { attempt_id: S.a1 }, S.T.de, WS);
  expect([one.attempt.grade_status, one.attempt.total_score]).toEqual(["confirmed", 2 + 1 + 3 + 3.5]);
});

test("성적표: 보기 창(앞·뒤 학생) · 확정 전 표시", async ({ page }) => {
  await openAs(page, "da-de@test.kr", url("report", S.p.pid));
  await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상학생가" }).getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표");
  await expect(v.locator(".pv-pages")).toContainText("가상학생가");
  await expect(v.locator(".pv-pages")).toContainText("성취 단계");
  await shot(page, "report_viewer");
  await v.getByRole("button", { name: "◀ 앞 학생" }).click(); // 목록 차례 = 늦게 제출한 학생이 위
  await expect(v.locator(".pv-pages")).toContainText("가상학생나");
  await expect(v.locator(".pv-pages")).toContainText("채점 확정 전");
});

test("성적표: 고친 코멘트를 저장하지 않고 다른 학생으로 옮기거나 닫으려 하면 묻는다", async ({ page }) => {
  await openAs(page, "da-de@test.kr", url("report", S.p.pid));
  await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상학생가" }).getByRole("button", { name: "보기" }).click();
  const v = dlg(page, "진단 성적표");
  const box = v.getByTestId("diag-comment-overall");
  await box.fill("가상 고친 종합 코멘트");
  await v.getByRole("button", { name: "◀ 앞 학생" }).click();
  const move = dlg(page, "옮길까요?");
  await expect(move).toBeVisible();
  await move.getByRole("button", { name: "취소" }).click();
  await expect(v.locator(".pv-pages")).toContainText("가상학생가");
  await expect(box).toHaveValue("가상 고친 종합 코멘트");
  await page.keyboard.press("Escape");
  const shut = dlg(page, "닫을까요?");
  await expect(shut).toBeVisible();
  await shut.getByRole("button", { name: "취소" }).click();
  await expect(v).toBeVisible();
  // 버리고 옮기면 다음 학생은 묻지 않고 닫힌다
  await v.getByRole("button", { name: "◀ 앞 학생" }).click();
  await move.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(v.locator(".pv-pages")).toContainText("가상학생나");
  await page.keyboard.press("Escape");
  await expect(v).toHaveCount(0);
});

test("성적표 보기 창: 잇달아 난 알림이 성적표를 덮지 않음 — 앞의 성공 알림은 접힘 · 누르면 접힘(1440·390)", async ({ page }) => {
  await openAs(page, "da-de@test.kr", url("report", S.p.pid));
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상학생가" }).getByRole("button", { name: "보기" }).click();
    const v = dlg(page, "진단 성적표");
    await expect(v.locator(".pv-pages")).toContainText("가상학생가");
    await burst(page);
    await shot(page, `toast_report_${w}`);
    await folded(page, w);
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 1360, height: 860 });
});

test("점수 직접 넣기: 영역별 새로 넣기 → 목록 → 고치기", async ({ page, request }) => {
  await openAs(page, "da-de@test.kr", url("manual", S.p.pid));
  await expect(page.getByTestId("diag-man-sections")).toHaveAttribute("aria-pressed", "true"); // 문제은행 권한이 없으면 영역별만
  await page.getByTestId("diag-man-name").fill("가상종이시험");
  await page.getByLabel("듣기 점수").fill("2");
  await page.getByLabel("독해 점수").fill("1.5");
  await page.getByTestId("diag-man-save").click();
  await expect(page.locator("#toasts .toast").last()).toContainText("넣었습니다.");
  const list = page.getByTestId("diag-man-list");
  await expect(list).toContainText("가상종이시험");
  await widthsCheck(page, "점수 직접 넣기", "manual", shot);
  await list.locator("tr", { hasText: "가상종이시험" }).getByRole("button", { name: "고치기" }).click();
  await expect(page.getByLabel("독해 점수")).toHaveValue("1.5");
  await page.getByLabel("작문 점수").fill("4");
  await page.getByTestId("diag-man-save").click();
  await expect(page.locator("#toasts .toast").last()).toContainText("저장했습니다.");
  const rows = (await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.dv, WS)).rows;
  expect(rows.filter((r: J) => r.source === "manual").map((r: J) => [r.taker_name, r.total, r.grade_status])).toEqual([["가상종이시험", 7.5, "confirmed"]]);
});

test("응시 기록 · 통계 · 학급 평균 탭(두 너비)", async ({ page }) => {
  await openAs(page, "da-de@test.kr", url("attempts", S.p.pid));
  await expect(page.getByTestId("diag-attempts")).toContainText("가상학생나");
  await widthsCheck(page, "응시 기록", "attempts", shot);
  await page.goto(url("stats", S.p.pid));
  await expect(page.getByTestId("diag-stats")).toContainText("제출한 응시");
  await widthsCheck(page, "통계", "stats", shot);
  await page.goto(url("settings"));
  await expect(page.locator(".head .tabs")).toHaveText("학급 평균");
  await widthsCheck(page, "학급 평균", "settings_avg", shot);
});

test("이 PC에서 응시 시작: 확인 → 선생님 로그아웃 → 응시 화면(?diag=1)", async ({ page }) => {
  await openAs(page, "da-de@test.kr", url("sessions", S.p.pid));
  await page.getByTestId("diag-this-pc").click();
  await page.getByRole("dialog", { name: "이 PC에서 응시 시작" }).getByRole("button", { name: "로그아웃하고 응시 화면으로" }).click();
  await expect(page.getByRole("region", { name: "입장 코드 입력" })).toBeVisible();
  expect(new URL(page.url()).search).toBe("?diag=1");
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /token/i.test(k)))).toEqual([]);
});

test("점수 직접 넣기: 문제은행 열람 권한 없이 문항별 기록을 고치면 이름 등만 바뀌고 점수는 그대로", async ({ page, request }) => {
  const q = S.p.q as number[];
  const made = await apiCall(request, "diagManualSave", { paper_id: S.p.pid, client_key: `e2e${Date.now()}manitems`,
    values: { taker_name: "가상문항별", grade: "중2", class_name: "", test_date: null, mode: "items", items: { [q[0]]: 2, [q[1]]: 1 }, sections: {} } }, S.T.owner, WS);
  const rowOf = async () => (await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.dv, WS)).rows.find((r: J) => r.id === made.id);
  expect((await rowOf()).total).toBe(3);
  await openAs(page, "da-de@test.kr", url("manual", S.p.pid));
  await page.getByTestId("diag-man-list").locator("tr", { hasText: "가상문항별" }).getByRole("button", { name: "고치기" }).click();
  await expect(page.getByTestId("diag-man-name")).toHaveValue("가상문항별");
  await page.getByTestId("diag-man-name").fill("가상문항별고침");
  await page.getByTestId("diag-man-save").click();
  await expect(page.locator("#toasts .toast").last()).toContainText("저장했습니다.");
  const r = await rowOf();
  expect([r.taker_name, r.total, r.grade_status]).toEqual(["가상문항별고침", 3, "confirmed"]);
  const g = await apiCall(request, "diagGradeGet", { attempt_id: made.id }, S.T.de, WS);
  expect(g.items.map((i: J) => i.score)).toEqual([2, 1, 0, 0]); // 문항 점수 줄이 그대로(영역별 0 으로 바뀌지 않음)
  // 화면 안내(점수 칸 대신 안내 글)는 저장된 점수를 확인한 뒤에 본다 — 되돌리면 위 서버 값에서 먼저 걸리게
  await page.getByTestId("diag-man-list").locator("tr", { hasText: "가상문항별고침" }).getByRole("button", { name: "고치기" }).click();
  await expect(page.getByTestId("diag-man-keep")).toBeVisible();
  await expect(page.getByTestId("diag-man-sec")).toHaveCount(0);
});

test("응시 관리: 폐기 까닭(이름 5번 틀림·선생님) · 응시 중 폐기한 응시만 [제출로 마감] — 먼저 묻고(취소하면 그대로) → 제출함 · 채점 관리에 보임", async ({ page, request }) => {
  const q = S.p.q as number[];
  const f = await diagIssue(request, S.T.de, S.p.pid, "가상학생라"); // 이름을 5번 틀려 폐기(시작 안 함 → 마감 단추 없음)
  for (let i = 0; i < 5; i++) await examCall(request, "diagEnter", { code: f.code, name: "가상다른이름" });
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상학생마"); // 시작 · 답 하나 저장 → 선생님이 폐기
  const s = await examCall(request, "diagStart", { code: c.code, name: "가상학생마" });
  expect((await examCall(request, "diagSave", { session: s.session, answers: { [q[0]]: "2" } })).saved).toBe(1);
  await apiCall(request, "diagSessionRevoke", { id: c.id }, S.T.de, WS);
  await openAs(page, "da-de@test.kr", url("sessions", S.p.pid));
  const rows = page.getByTestId("diag-sessions");
  const fr = rows.locator("tr", { hasText: "가상학생라" }), row = rows.locator("tr", { hasText: "가상학생마" });
  await expect(fr).toContainText("못 쓰게 함(이름 5번 틀림)");
  await expect(fr.getByTestId("diag-close")).toHaveCount(0);
  await expect(row).toContainText("못 쓰게 함(선생님)");
  await row.getByTestId("diag-close").click();
  await expect(dlg(page, "선생님이 제출시키기")).toContainText("되돌릴 수 없습니다");
  await dlg(page, "선생님이 제출시키기").getByRole("button", { name: "취소" }).click();
  await expect(row).toContainText("못 쓰게 함(선생님)");
  await row.getByTestId("diag-close").click();
  await dlg(page, "선생님이 제출시키기").getByRole("button", { name: "제출시키기" }).click();
  await expect(row).toContainText("제출함(선생님이 제출시킴)");
  await expect(row.getByTestId("diag-close")).toHaveCount(0);
  await shot(page, "session_close");
  await page.goto(url("grading", S.p.pid));
  await expect(page.getByTestId("diag-grading")).toContainText("가상학생마");
});

// 이어하기 코드는 한 번만 보인다 — 놓쳤거나 이름을 5번 틀려 폐기돼도 다시 줄 수 있어야 학생이 이어 본다(온라인 진단 끝까지 걷기)
test("응시 관리: 이어하기 코드를 놓쳐도 다시 받음 · 이름 5번 틀려 폐기된 응시도 이어하기 코드로 되살림 · 제출 · 시작 전에는 단추 없음", async ({ page, request }) => {
  const q = S.p.q as number[];
  const n = await diagIssue(request, S.T.de, S.p.pid, "가상학생바"), c = await diagIssue(request, S.T.de, S.p.pid, "가상학생사"); // 바 = 시작 전
  const s = await examCall(request, "diagStart", { code: c.code, name: "가상학생사" });
  await examCall(request, "diagSave", { session: s.session, answers: { [q[0]]: "2" } });
  await openAs(page, "da-de@test.kr", url("sessions", S.p.pid));
  const rows = page.getByTestId("diag-sessions"), row = rows.locator("tr", { hasText: "가상학생사" }), again = row.getByRole("button", { name: "가상학생사 이어하기 코드" });
  await expect(rows.locator("tr", { hasText: "가상학생바" }).getByRole("button", { name: "가상학생바 이어하기 코드" })).toHaveCount(0);
  const get = async () => {
    await again.click();
    await dlg(page, "이어하기 코드").getByRole("button", { name: "새 코드 받기" }).click();
    const code = (await dlg(page, "이어하기 코드").getByTestId("diag-code").innerText()).trim();
    await dlg(page, "이어하기 코드").getByRole("button", { name: "확인" }).click();
    return code;
  };
  const c1 = await get();
  await expect(row).toContainText("이어하기 코드 줌");
  const c2 = await get(); // 적어 두지 못하고 닫았을 때
  expect((await examCall(request, "diagEnter", { code: c1, name: "가상학생사" })).ok, "앞 코드는 못 씀").toBe(false);
  for (let i = 0; i < 5; i++) await examCall(request, "diagEnter", { code: c2, name: "가상다른이름" });
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(row).toContainText("못 쓰게 함(이름 5번 틀림)");
  await expect(row.getByTestId("diag-close")).toBeVisible();
  const r = await examCall(request, "diagStart", { code: await get(), name: "가상학생사" });
  expect((await examCall(request, "diagLoad", { session: r.session })).responses[q[0]], "쓴 답 그대로").toBe("2");
  await examCall(request, "diagSubmit", { session: r.session, answers: {} });
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(row).toContainText("제출함");
  await expect(again).toHaveCount(0);
  await apiCall(request, "diagSessionRevoke", { id: n.id }, S.T.de, WS);
});

// 권한·UX 교차 점검 꼭 고칠 것 2 · 보완 2: 성적·온라인 진단만 있고 문제은행 권한이 없는 분(da-de — 성적표는 진단 편집부터, Q-14)
test("권한: 문제은행 없는 진단 편집 — 시험지를 바꿔도 문항(bankQuestions)을 부르지 않음(403 없음) · 시험지가 없으면 시험지 관리 길 없이 안내만", async ({ page, request }) => {
  const p2 = await diagPaper(request, S.T.owner, "가상 진단 관리 B", 30);
  const parts: string[] = [], denied: string[] = [];
  page.on("request", (r) => { if (r.url() === API && JSON.parse(r.postData() ?? "{}").action === "bankQuestions") parts.push(r.postData() ?? ""); });
  page.on("response", (r) => { if (r.url() === API && r.status() === 403) denied.push(r.request().postData() ?? ""); });
  await openAs(page, "da-de@test.kr", url("report", S.p.pid));
  await expect(page.getByTestId("diag-report-list")).toContainText("가상학생가");
  const pick = page.getByTestId("diag-paper-pick");
  await pick.selectOption(String(p2.pid));
  await expect(page.getByTestId("diag-report-list")).toContainText("아직 제출한 응시가 없습니다.");
  await pick.selectOption(String(S.p.pid));
  await expect(page.getByTestId("diag-report-list")).toContainText("가상학생가");
  await expect(page.locator("#toasts .toast")).toHaveCount(0);
  await expect(page.locator(".content [role=alert]")).toHaveCount(0);
  expect(parts, "문제은행 권한 없이 문항을 부르지 않음").toEqual([]);
  expect(denied, "권한 막힘(403) 응답 없음").toEqual([]);
  // 시험지가 하나도 없을 때(목록을 비워 받음): 문제은행 권한이 없으면 [시험지 관리로 가기] 없이 안내 글만
  await page.route((u) => u.href === API, async (r) => {
    if (JSON.parse(r.request().postData() ?? "{}").action !== "bankPapers") return r.fallback();
    await r.fulfill({ json: { rows: [] } });
  });
  await page.goto(url("report"));
  await page.reload();
  const first = page.getByTestId("diag-pick-first");
  await expect(first).toContainText("아직 시험지가 없습니다.");
  await expect(first.getByRole("link", { name: "시험지 관리로 가기" })).toHaveCount(0);
  await shot(page, "pick_first_no_bank");
});
