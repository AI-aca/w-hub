// 온라인 진단 설정 › AI 지시문 탭(성적·온라인 진단 관리만) · 채점 관리의 'AI 를 못 쓰는 까닭' 화면 시험(8-B 지시문). 자료는 모두 지어낸 가상 자료.
// 차례: 권한(관리만 탭이 보임) → 채점 관리 까닭(키 없음 → 지시문 없음, 목록·채점 창) → 지시문(공용 표 + 고치기 창): 답 모양 이름 없으면 막힘 · 저장(새 판)
//       → 고친 채 창을 닫으면 물음([취소]면 글 그대로) → 되돌리기(새 판) → 채점 관리 까닭 없어짐 → 두 너비 사진.
// AI 키는 이 시험 DB 에만 가짜 값으로 넣는다(지시문이 비어 있는 동안만 — 실제 AI 는 부르지 않음). 끝나면 지운다.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { type J, openAs, shooter, widthsCheck } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shot = shooter("diag_prompts");
const S: J = {};
const url = (scr: string, q = "") => `/#/${WS}/diag/${scr}${q ? `?${q}` : ""}`;
const confirm = (page: Page, name: string) => page.getByRole("dialog", { name });

test("준비: 계정(진단 관리 포함) · 시험지 · 서술형 답이 있는 응시 하나(AI 키 없음)", async ({ request }) => {
  S.T = await diagAccounts(request, "dq");
  S.p = await diagPaper(request, S.T.owner, "가상 지시문 시험지", 40);
  const q = S.p.q as number[];
  S.a = await diagTake(request, S.T.de, S.p.pid, "가상학생다", { [q[0]]: "2", [q[3]]: "가상 작문" }, "가상A반");
});

test("권한: 진단 편집은 AI 지시문 탭이 없음(주소로 와도 학급 평균)", async ({ page }) => {
  await openAs(page, "dq-de@test.kr", url("settings", "t=ai"));
  await expect(page.locator(".head .tabs")).toHaveText("학급 평균");
});

test("권한: 진단 관리는 학급 평균·AI 지시문 탭", async ({ page }) => {
  await openAs(page, "dq-dm@test.kr", url("settings"));
  await expect(page.locator(".head .tabs").getByRole("tab")).toHaveText(["학급 평균", "AI 지시문"]);
  await page.locator(".head .tabs").getByRole("tab", { name: "AI 지시문" }).click();
  await expect(page.getByRole("table", { name: "AI 지시문 목록" })).toBeVisible();
  await expect(page).toHaveURL(/t=ai/);
});

test("채점 관리: AI 를 못 쓰는 까닭 — 키 없음 → 지시문 없음(목록·채점 창)", async ({ page }) => {
  await openAs(page, "dq-de@test.kr", url("grading", `p=${S.p.pid}`));
  await expect(page.getByTestId("diag-ai-off")).toContainText("AI 키가 아직 없어");
  sql("insert into core.settings (key, value) values ('gemini_key', '\"e2e-fake\"'::jsonb), ('gemini_model', '\"e2e-fake-model\"'::jsonb) on conflict (key) do update set value = excluded.value");
  await page.reload();
  const off = page.getByTestId("diag-ai-off");
  await expect(off).toContainText("AI 지시문(주관형 채점)이 아직 없어");
  await expect(off).toContainText("온라인 진단 설정 › AI 지시문");
  await shot(page, "grading_ai_off");
  await page.getByTestId("diag-grading").locator("tr", { hasText: "가상학생다" }).getByRole("button", { name: "채점하기" }).click();
  await expect(page.getByRole("dialog", { name: "채점" }).getByTestId("diag-ai-off-dlg")).toContainText("AI 지시문(주관형 채점)");
});

test("지시문(공용 표 + 고치기 창): 아직 없음 알림 · 답 모양 이름 없으면 막힘 · 저장(새 판) · 고친 채 닫으면 물음 · 되돌리기", async ({ page }) => {
  await openAs(page, "dq-dm@test.kr", url("settings", "t=ai"));
  const t = page.getByRole("table", { name: "AI 지시문 목록" });
  const row = (name: string) => t.locator("tbody tr", { hasText: name });
  const edit = async (name: string) => { await row(name).getByRole("button", { name: `${name} 고치기` }).click(); return page.getByRole("dialog", { name: `AI 지시문 · ${name}` }); };
  let dlg = await edit("공통 지침");
  await expect(dlg.getByTestId("ai-prompt-empty")).toBeVisible();
  await dlg.getByRole("button", { name: "닫기" }).first().click();
  dlg = await edit("주관형 채점");
  const text = dlg.getByTestId("ai-prompt-text"), save = dlg.getByTestId("ai-prompt-save");
  await expect(dlg.getByLabel("이 지시문이 쓰이는 곳")).toContainText("max_score(배점)");
  await expect(save).toBeDisabled();
  await text.fill("가상 채점 지시(답 모양 없음)");
  await save.click();
  await expect(dlg.getByRole("alert")).toContainText("score");
  await text.fill("가상 채점 지시 — 답 모양 {\"score\": 점수, \"feedback\": \"근거\"}");
  await dlg.getByLabel("고친 까닭(선택)").fill("가상 처음");
  await save.click();
  await expect(page.getByText("저장했습니다(1판).")).toBeVisible();
  await expect(row("주관형 채점")).toContainText("1판");
  // 고친 채 닫기: 물음 → [취소]면 글 그대로 → 저장(2판)
  dlg = await edit("주관형 채점");
  await expect(text).toHaveValue("가상 채점 지시 — 답 모양 {\"score\": 점수, \"feedback\": \"근거\"}");
  await text.fill("가상 채점 지시 둘째 score");
  await page.keyboard.press("Escape");
  const leave = confirm(page, "닫을까요?");
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "머무르기" }).click();
  await expect(text).toHaveValue("가상 채점 지시 둘째 score");
  await save.click();
  await expect(page.getByText("저장했습니다(2판).")).toBeVisible();
  await expect(row("주관형 채점")).toContainText("2판");
  // 되돌리기: 1판을 골라 → 새 3판
  dlg = await edit("주관형 채점");
  await dlg.getByLabel("되돌릴 버전").selectOption("1");
  await dlg.getByRole("button", { name: "이 버전으로 되돌리기" }).click();
  await expect(page.getByText("1판으로 되돌렸습니다(3판).")).toBeVisible();
  await expect(row("주관형 채점")).toContainText("3판");
  dlg = await edit("주관형 채점");
  await expect(text).toHaveValue("가상 채점 지시 — 답 모양 {\"score\": 점수, \"feedback\": \"근거\"}");
  await expect(dlg.getByLabel("되돌릴 버전").locator("option")).toHaveCount(3); // 고르세요 + 2판 · 1판
  await page.keyboard.press("Escape");
  await widthsCheck(page, "AI 지시문", "settings_ai", shot);
});

test("채점 관리: 지시문이 생기면 까닭이 사라짐 · 정리(가짜 AI 키 지움)", async ({ page }) => {
  await openAs(page, "dq-de@test.kr", url("grading", `p=${S.p.pid}`));
  await expect(page.getByTestId("diag-grading")).toContainText("가상학생다");
  await expect(page.getByTestId("diag-ai-off")).toHaveCount(0);
  sql("delete from core.settings where key in ('gemini_key', 'gemini_model')");
});
