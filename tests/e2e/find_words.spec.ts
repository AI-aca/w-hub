// 찾기 시험 넷째(12-26) 2절 — 화면 말이 사실과 다르거나 뜻을 알 수 없던 곳: 손 채점 부분 점수(B08) · 계정 승인 단추(A46) · 면접 목록(A32 · A33) · 생기부 진단은 누가(A23) ·
//   월별 보고의 변화 표(B14) · 변경 기록의 칸 이름(A47) · 실전특강 [평가] 숫자 = 화면의 처리할 것. 자료는 모두 가상. SHOTS_DIR 을 주면 사진(FW_BEFORE=1 이면 고치기 전 화면 — 확인은 건너뜀)
import { expect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { diagPaper, diagTake } from "./diag_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { shot, shotNames } from "./save_walk_kit";

const BEFORE = !!process.env.FW_BEFORE, S: J = {};
const snap = (page: Page, n: string) => shot(page, `${n}_${BEFORE ? "앞" : "뒤"}`);

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  const p = await diagPaper(request, owner, "가상 진단 시험지", 30);
  S.pid = p.pid;
  await diagTake(request, owner, p.pid, "가상응시하나", { [p.q[0]]: "2", [p.q[1]]: "1,3", [p.q[2]]: "apple", [p.q[3]]: "가상 작문 답" });
  await token(request, "fw-new@test.kr", "가상새선생님"); // 승인 대기 계정
  const m = await call(request, owner, "classMeta", {}, S.wsA);
  await call(request, owner, "setupCell", { kind: "class", id: m.classes[0].id, field: "homeroom_staff_id", value: m.staff[0].id, from: m.classes[0].homeroom_staff_id ?? null }, S.wsA);
  // 번호로 남는 기록(생기부 진단 보기와 같은 꼴) — 화면은 이름으로 보여야 한다
  S.who = (await call(request, owner, "studentSave", { name: "가상기록학생", center_id: S.cA, school_name: "가상중" }, S.wsA)).id;
  sql(`insert into core.audit_log (email, workspace_id, area, action, detail) values ('owner@test.kr', '${S.wsA}', 'admission', '생기부 진단 보기', '{"student_id": "${S.who}", "diagnosis_id": 1}')`);
  await call(request, owner, "dailyEntrySave", { day: "2026-03-12", values: { type: "new", course: "regular", student_name: "가상새학생", school_name: "가상중", grade: 2, class_name: "가상반", amount: 100000, memo: "" } }, S.wsB);
  shotNames();
});
async function open(page: Page, path: string, email: string = OWNER.email): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${path}`);
  await page.waitForLoadState("networkidle");
}

test("B08 손 채점: 만점보다 작은 점수는 '부분 점수', 0점은 '틀림'", async ({ page }) => {
  await open(page, `${S.wsB}/diag/grading?p=${S.pid}`);
  const row = page.getByTestId("diag-grading").locator("tr", { hasText: "가상응시하나" }), dlg = page.getByTestId("diag-grade-dlg");
  const put = async (v: string) => {
    await row.getByRole("button", { name: "채점하기" }).click();
    await page.getByTestId("diag-score-4").fill(v);
    await page.getByRole("dialog").getByRole("button", { name: /저장$/ }).first().click();
    await expect(dlg.locator("tbody tr").nth(3)).toContainText(BEFORE ? /틀림/ : v === "0" ? "틀림" : "부분 점수");
  };
  await put("3");
  await snap(page, "B08_손채점");
  await page.getByTestId("diag-score-4").fill("0");
  await page.getByRole("dialog").getByRole("button", { name: /저장$/ }).first().click();
  await expect(dlg.locator("tbody tr").nth(3)).toContainText("틀림");
});

test("A46 계정 승인: 대기 계정은 [승인하고 저장] · 권한 이름 옆에 메뉴 이름", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, `${S.wsA}/admin/users`);
  await page.getByRole("button", { name: "가상새선생님 고치기" }).click();
  const dlg = page.getByRole("dialog", { name: "계정 고치기" });
  await expect(dlg).toBeVisible();
  await snap(page, "A46_계정승인");
  if (BEFORE) return;
  await expect(dlg.getByText("지금은 승인 대기 — 저장해야 바뀝니다")).toBeVisible();
  await expect(dlg.locator('.perm-ws').first().locator('[data-area="analysis"]')).toContainText("내신 · 기출 분석");
  await dlg.getByLabel("상태").selectOption("blocked");
  await expect(dlg.getByRole("button", { name: "저장", exact: true })).toBeVisible(); // 차단을 고르면 승인이라 적지 않음
  await dlg.getByLabel("상태").selectOption("approved");
  await dlg.getByRole("button", { name: "승인하고 저장" }).click();
  await expect(dlg).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator(".content tbody tr").filter({ hasText: "fw-new@test.kr" }).locator(".chip.ok")).toHaveText("승인");
  await page.getByRole("button", { name: "가상새선생님 고치기" }).click();
  await expect(dlg.getByRole("button", { name: "저장", exact: true })).toBeVisible();
});

test("A33 · A32 면접 목록: 생기부가 없으면 '생기부 필요' · 다른 종류에 있는 질문은 이름과 수", async ({ page }) => {
  await open(page, `${S.wsA}/interview?kind=sci`);
  const rows = page.locator(".content table.t tbody tr");
  await expect(rows).toHaveCount(3);
  await snap(page, "A33_면접목록_생기부기반");
  if (BEFORE) return;
  await expect(page.locator('[data-act="iq-need-rec"]')).toHaveCount(3);
  await expect(page.locator('[data-act="iq-elsewhere"]')).toHaveText("자소서 질문 2개");
  // 생기부 파일이 있으면 [질문 만들기]
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by) select student_id, 'ALL', 'virtual/x.pdf', '가상.pdf', 10, repeat('가상 ', 100) || (select name || ' ' || school_name from people.students where id = student_id), now(), 'owner@test.kr' from people.student_tracks where track = 'sci' limit 1`);
  await page.reload();
  await expect(page.locator('[data-act="iq-make"]')).toHaveCount(1);
});

test("A32 열람 선생님의 면접 목록 · A23 생기부 화면에 진단은 누가 하는지", async ({ page }) => {
  await open(page, `${S.wsA}/interview?kind=sci`, "ca-editor@test.kr");
  await expect(page.locator(".content table.t tbody tr")).toHaveCount(3);
  await snap(page, "A32_면접목록_선생님");
  if (!BEFORE) await expect(page.getByText("생기부 질문만 없음")).toHaveCount(1);
  await page.goto(`/#/${S.wsA}/students/${S.ids[1]}/record`);
  await expect(page.getByRole("heading", { name: /아직 진단 기록이 없습니다|진단 전/ })).toBeVisible();
  await snap(page, "A23_생기부_선생님");
  if (!BEFORE) await expect(page.locator('[data-act="diag-who"]')).toHaveText("진단은 관리 권한 선생님이 합니다");
});

test("B14 월별 보고: 시작 기준값이 없어도 이 달 새로 온 · 그만둔 수가 맨 위에", async ({ page }) => {
  await open(page, `${S.wsB}/daily/month?d=2026-03-12`);
  await expect(page.getByText("시작 기준값이 아직 없습니다.", { exact: false })).toBeVisible();
  await snap(page, "B14_월별보고");
  if (!BEFORE) await expect(page.getByTestId("daily-rep-change").getByRole("table", { name: "당월 변화" }).locator("tr.sum td").nth(1)).toHaveText("1");
});

test("A47 변경 기록: 영어 칸 이름 대신 화면의 칸 이름", async ({ page }) => {
  await open(page, `${S.wsA}/admin/logs`);
  const row = page.locator(".content tbody tr").filter({ hasText: "수업 설정" }).first();
  await expect(row).toBeVisible();
  await snap(page, "A47_변경기록");
  if (BEFORE) return;
  await expect(row).toContainText("항목: 반 담임");
  await expect(page.locator(".content tbody")).not.toContainText("homeroom_staff_id");
  const seen = page.locator(".content tbody tr").filter({ hasText: "생기부 진단 보기" });
  await expect(seen).toContainText("가상기록학생"); // 번호 대신 이름(서버 logList 의 names)
  await expect(seen).not.toContainText("내부 번호");
});

test("실전특강 [평가] 숫자 = 관리 대상 화면이 고른 묶음의 처리할 것", async ({ page }) => {
  const badge = page.locator(".side").getByRole("link", { name: /^평가/ });
  await open(page, `${S.wsA}/class/${S.term}/care/teacher/all`);
  const opt = page.getByRole("combobox", { name: "상태", exact: true }).locator("option").first();
  await expect(opt).toHaveText(/^처리할 것 \d+$/);
  await snap(page, "평가숫자_선생님별");
  if (BEFORE) return;
  const seen: string[] = [];
  for (const by of ["teacher", "class"]) {
    await page.getByRole("combobox", { name: "모아 보기", exact: true }).selectOption(by);
    await expect(page).toHaveURL(new RegExp(`/care/${by}/all`));
    const n = (await opt.innerText()).replace(/\D/g, "");
    await expect(badge).toHaveText(n === "0" ? "평가 기록 대시보드" : new RegExp(`평가 기록 대시보드\\s*할 일 ${n}$`));
    seen.push(n);
  }
  expect(new Set(seen).size, `두 묶음의 수가 달라야 이 시험에 뜻이 있음: ${seen}`).toBe(2);
});
