// 온라인 진단 › 문제은행 화면 시험(8-A). 자료는 모두 지어낸 가상 자료. 영역(bank·scores_diag)은 이 시험 DB 에서만 켠다.
// 차례: 권한별 왼쪽 목록(보기 · 편집 = 시험지 보기만, 문항·시험지 고치기는 관리 — 결정 등록부 56:332 Q-14 · 관리) → 시험지 만들기 창 → 문항 더하기(객관형 정답 둘 · 주관형) → 순서 바꾸기 ↑ → 묶음(그림 올리기 · 문항 묶기) →
//       시험지 복사·삭제·되살리기(관리) → 학급 목록 탭(학년 더하기·미달반·차례) → 보기만 권한의 시험지 화면 → 두 너비(1440·390) 사진.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token, widthsCheck } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_bank");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const WS = "yonsei";
const call = (rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> => apiCall(rq, action, body, tk, WS);
const url = (scr: string, p?: number) => `/#/${WS}/diag/${scr}${p ? `?p=${p}` : ""}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const side = (page: Page) => page.locator(".side").getByRole("link");
/** 1707 너비 사진 한 장(찍은 뒤 원래 너비로) — 숨긴 뒤 왼쪽 목록에 빈 묶음이 없는지 */
const wide = async (page: Page, name: string) => { const vp = page.viewportSize(); await page.setViewportSize({ width: 1707, height: 960 }); await shot(page, name); if (vp) await page.setViewportSize(vp); };
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");

test("켜기·계정 + 권한: 보기는 시험지 관리만 · 문항 관리는 문제은행 관리부터", async ({ page, request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where area in ('bank', 'scores_diag') and workspace_id = '${WS}'`);
  const m = (role: string) => [{ workspace_id: WS, area: "bank", role, center_ids: null }];
  for (const [k, e, ms] of [["vw", "db-vw@test.kr", m("viewer")], ["ed", "db-ed@test.kr", m("editor")], ["ad", "db-ad@test.kr", m("admin")]] as [string, string, J[]][]) {
    await token(request, e, `가상${k}`);
    await call(request, "userSave", { email: e, name: `가상${k}`, status: "approved", memberships: ms });
    S[k] = await token(request, e, `가상${k}`);
  }
  await openAs(page, "db-vw@test.kr", url("questions"));
  await expect(side(page)).toHaveText(["시험지 관리"]);
  await expect(page.getByText("문제은행 관리 권한이 있어야 열 수 있습니다.", { exact: false })).toBeVisible();
  await page.goto(url("papers"));
  await expect(page.locator("h1.title")).toHaveText("시험지 관리");
  await expect(page.getByTestId("diag-paper-new")).toHaveCount(0);
  await expect(page.getByTestId("diag-papers").getByText("아직 시험지가 없습니다.", { exact: true })).toBeVisible(); // 다 불러온 뒤 사진
  await wide(page, "side_viewer_1707");
});
// 문항·시험지 만들기·고치기·복사·되살리기는 문제은행 관리(Q-14 — 서버와 같음): 편집도 시험지 보기만
test("권한: 편집도 시험지 관리만(첫 화면 = 시험지 관리 · 새 시험지 없음)", async ({ page }) => {
  await openAs(page, "db-ed@test.kr", url(""));
  await expect(side(page)).toHaveText(["시험지 관리"]);
  await expect(page.locator("h1.title")).toHaveText("시험지 관리");
  await expect(page.getByTestId("diag-paper-new")).toHaveCount(0);
  await expect(page.getByTestId("diag-papers").getByText("아직 시험지가 없습니다.", { exact: true })).toBeVisible(); // 다 불러온 뒤 사진
  await wide(page, "side_editor_1707");
  await page.goto(url("questions"));
  await expect(page.getByText("문제은행 관리 권한이 있어야 열 수 있습니다.", { exact: false })).toBeVisible();
});
test("권한: 관리는 온라인 진단 설정까지", async ({ page }) => {
  await openAs(page, "db-ad@test.kr", url("papers"));
  await expect(side(page)).toHaveText(["문항 관리", "시험지 관리", "온라인 진단 설정"]);
});

test("시험지 만들기 → 문항 셋(객관형 정답 둘 · 주관형 · 0.5 배점) → 순서 바꾸기 → 묶음(그림 올리기)", async ({ page }) => {
  await openAs(page, "db-ad@test.kr", url("papers"));
  await expect(page.getByTestId("diag-papers")).toContainText("아직 시험지가 없습니다.");
  await page.getByTestId("diag-paper-new").click();
  const d = dlg(page, "새 시험지");
  await d.getByTestId("diag-paper-name").fill("가상 레벨 진단 A");
  await d.getByLabel("대상 학년").fill("중2");
  await d.getByTestId("diag-paper-save").click();
  await expect(d).toHaveCount(0);
  await expect(page.getByTestId("diag-papers")).toContainText("가상 레벨 진단 A");
  await page.getByRole("link", { name: "문항 보기" }).click();
  await expect(page.locator("h1.title")).toHaveText("문항 관리");
  await expect(page.getByTestId("diag-paper-pick")).toHaveValue(/\d+/);
  S.pid = Number(new URL(page.url().replace("#/", "")).searchParams.get("p"));
  expect(S.pid).toBeGreaterThan(0);
  // 1번: 객관형, 정답 2·3
  await page.getByTestId("diag-q-new").click();
  let q = dlg(page, "새 문항");
  await q.getByTestId("diag-q-title").fill("가상 문법 질문: 맞는 것을 모두 고르세요.");
  for (const [i, t] of ["가상 보기 하나", "가상 보기 둘", "가상 보기 셋", "가상 보기 넷"].entries()) await q.getByTestId(`diag-q-choice-${i + 1}`).fill(t);
  await q.getByLabel("보기 2 정답").check();
  await q.getByLabel("보기 3 정답").check();
  await expect(q.getByText("정답: 2, 3")).toBeVisible();
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  // 2번: 주관형, 배점 1.5
  await page.getByTestId("diag-q-new").click();
  q = dlg(page, "새 문항");
  await q.getByLabel("영역", { exact: true }).selectOption("Writing");
  await q.getByLabel("유형", { exact: true }).selectOption("주관형");
  await q.getByTestId("diag-q-score").fill("1.5");
  await q.getByTestId("diag-q-title").fill("가상 작문 질문");
  await q.getByTestId("diag-q-answer").fill("went, (has) gone");
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  // 3번: 듣기
  await page.getByTestId("diag-q-new").click();
  q = dlg(page, "새 문항");
  await q.getByLabel("영역", { exact: true }).selectOption("Listening");
  await q.getByTestId("diag-q-title").fill("가상 듣기 질문");
  await q.getByTestId("diag-q-choice-1").fill("가상 답");
  await q.getByLabel("보기 1 정답").check();
  await q.getByTestId("diag-q-save").click();
  await expect(q).toHaveCount(0);
  const rows = page.getByTestId("diag-questions").locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(page.locator(".head .hchips")).toContainText("배점 합 3.5");
  // 3번을 위로 → 2번
  await page.getByRole("button", { name: "3번 위로" }).click();
  await expect(rows.nth(1)).toContainText("가상 듣기 질문");
  await expect(rows.nth(2)).toContainText("가상 작문 질문");
  // 묶음: 그림 올리고 2·3번 묶기
  await page.getByTestId("diag-b-new").click();
  const b = dlg(page, "새 묶음");
  await b.getByTestId("diag-b-title").fill("가상 묶음: 그림을 보고 답하세요.");
  await b.getByLabel("묶음 그림 파일").setInputFiles({ name: "가상그림.png", mimeType: "image/png", buffer: PNG });
  await expect(b.locator(".diag-media-now img")).toBeVisible();
  await b.getByLabel("2번 묶기").check();
  await b.getByLabel("3번 묶기").check();
  await b.getByTestId("diag-b-save").click();
  await expect(b).toHaveCount(0);
  await expect(page.getByTestId("diag-bundles")).toContainText("2, 3");
  await expect(rows.nth(1)).toContainText("묶음 1");
  // B-27: 묶음은 색 띠만이 아니라 '묶음 N' 이름 + 묶음 글 앞부분으로도 구별(목록·묶음 칸 같은 표시)
  await expect(rows.nth(1).getByTestId("diag-b-tag")).toContainText("가상 묶음");
  await expect(rows.nth(1).getByTestId("diag-b-tag")).toHaveClass(/\bc1\b/);
  await expect(page.getByTestId("diag-bundles").getByTestId("diag-b-tag").first()).toContainText("묶음 1");
  await widthsCheck(page, "문항 관리", "questions", shot, "[data-testid=diag-bundles]");
  // 문항 창 사진(1440)
  await rows.first().getByRole("button", { name: "1번 고치기" }).click();
  const qd = dlg(page, "1번 문항 고치기");
  await expect(qd).toBeVisible();
  await expect(qd.getByLabel("영역", { exact: true })).toHaveValue("Reading"); // 고를 칸은 저장된 값(첫 값이 아님)
  await expect(qd.getByLabel("난이도", { exact: true })).toHaveValue("중");
  await page.waitForTimeout(400); // 창이 다 열린 뒤 사진(--dur-slow)
  await shot(page, "question_dialog_1440");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "question_dialog_390");
  await page.setViewportSize({ width: 1360, height: 860 });
  await dlg(page, "1번 문항 고치기").getByRole("button", { name: "취소" }).click();
});

test("관리: 시험지 복사 → 삭제 → 삭제한 시험지 보기에서 되살리기", async ({ page, request }) => {
  await openAs(page, "db-ad@test.kr", url("papers"));
  await page.getByTestId("diag-papers").getByRole("button", { name: "가상 레벨 진단 A 설정", exact: true }).click();
  await dlg(page, "시험지 고치기").getByTestId("diag-paper-copy").click(); // 복사 창(이름·구분·학년·시간·문항·학생 기록 — 기본은 문항만 복사)
  await dlg(page, "시험지 복사").getByTestId("diag-copy-go").click();
  await expect(page.getByTestId("diag-papers")).toContainText("가상 레벨 진단 A (복사본)");
  await page.getByTestId("diag-papers").getByRole("button", { name: "가상 레벨 진단 A (복사본) 설정", exact: true }).click();
  await dlg(page, "시험지 고치기").getByRole("button", { name: "삭제" }).click();
  await page.getByRole("dialog", { name: "시험지 삭제" }).getByRole("button", { name: "삭제" }).click();
  await expect(page.getByTestId("diag-papers")).not.toContainText("(복사본)");
  await page.getByRole("button", { name: "삭제한 시험지 보기" }).click();
  await expect(page.getByTestId("diag-papers-deleted")).toContainText("가상 레벨 진단 A (복사본)");
  await widthsCheck(page, "시험지 관리(관리)", "papers_admin", shot);
  await page.getByTestId("diag-papers-deleted").getByRole("button", { name: "되살리기" }).click();
  await expect(page.getByTestId("diag-papers")).toContainText("가상 레벨 진단 A (복사본)");
  const list = await call(request, "bankPapers", {}, S.ad);
  expect(list.rows.map((r: J) => [r.name, r.q_count, r.bundle_count])).toEqual([["가상 레벨 진단 A", 3, 1], ["가상 레벨 진단 A (복사본)", 3, 1]]);
});

test("설정 › 학급 목록: 학년 더하기 · 학급 셋(미달반 하나) · 차례 바꾸기 · 저장", async ({ page, request }) => {
  await openAs(page, "db-ad@test.kr", url("settings"));
  await expect(page.locator(".head .tabs")).toContainText("학급 목록");
  await page.getByLabel("새 학년 이름").fill("중2");
  await page.getByRole("button", { name: "학년 더하기" }).click();
  await page.getByLabel("1번째 학급 이름").fill("가상A반");
  await page.getByRole("button", { name: "+ 1개 학급" }).click();
  await page.getByLabel("2번째 학급 이름").fill("가상B반");
  await page.getByRole("button", { name: "+ 1개 학급" }).click();
  await page.getByLabel("3번째 학급 이름").fill("가상미달반");
  await page.getByLabel("3번째 학급 미달반").check();
  await page.getByRole("button", { name: "2번째 학급 위로" }).click();
  await page.getByTestId("diag-classes-save").click();
  await expect(page.locator("#toasts .toast").last()).toContainText("저장했습니다.");
  const g = (await call(request, "diagClasses", {}, S.ad)).grades.find((x: J) => x.grade === "중2");
  expect(g.rows.map((r: J) => [r.name, r.is_below])).toEqual([["가상B반", false], ["가상A반", false], ["가상미달반", true]]);
  await widthsCheck(page, "온라인 진단 설정", "settings_classes", shot);
});

test("보기만: 시험지를 고르면 문항 표(고치는 단추 없음) · 두 너비", async ({ page }) => {
  await openAs(page, "db-vw@test.kr", url("papers", S.pid));
  await expect(page.getByText("가상 레벨 진단 A 문항")).toBeVisible();
  await expect(page.getByTestId("diag-paper-new")).toHaveCount(0);
  await page.getByTestId("diag-papers").getByRole("button", { name: "가상 레벨 진단 A 설정", exact: true }).click();
  await expect(dlg(page, "시험지").getByRole("button", { name: "저장" })).toHaveCount(0);
  await dlg(page, "시험지").getByRole("button", { name: "닫기" }).last().click();
  await widthsCheck(page, "시험지 관리(보기)", "papers_viewer", shot);
});
