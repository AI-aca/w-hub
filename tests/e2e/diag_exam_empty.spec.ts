// 온라인 진단 응시 화면: 문항이 하나도 없는 시험지로는 시작하지 않고 까닭을 알림(총괄 결정 2027-01-01). 자료는 모두 지어낸 가상 자료.
//   ① 학생: 입장 코드를 받은 뒤 선생님이 시험지를 비움 → [시험 시작]이 까닭 한 줄을 보이고 그 자리에 남음 → 문항을 넣은 뒤 같은 단추로 시작됨(코드는 쓰이지 않았음)
//   ② 선생님: 문항이 0개인 시험지의 [+ 입장 코드 발급] 창과 발급한 코드 창이 알림(발급은 됨) · 그사이 문항이 들어갔으면 알림이 사라짐
//   ③ 선생님: 시험지 비우기가 코드를 받고 아직 시작하지 않은 학생 수를 알림 · 묻는 사이 늘었으면 새 수로 다시 물음
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";

test.beforeAll(resetDb);
const shot = shooter("diag_exam_empty"), win = shooter("diag_exam_empty", false);
const LOAD = { timeout: 20_000 }, EMPTY = "이 시험지에는 아직 문항이 없어 학생이 시험을 시작할 수 없습니다. 코드 기한 안에 문항을 넣으면 같은 코드로 시작할 수 있습니다.";
const both = async (page: Page, name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await page.setViewportSize({ width: w, height: h }); await win(page, `${name}_${w}`); } };
const question = { section: "Reading", qtype: "주관형", difficulty: "중", score: 2, title_html: "가상 다시 넣은 질문", answer: "apple" };
let n = 0; const key = () => `e2e${Date.now()}e${n++}abc`;

test("① 비운 시험지: 시작하지 않고 까닭을 알림 · 문항을 넣으면 그 자리에서 시작됨", async ({ page, request }) => {
  const T = await diagAccounts(request, "dxe"), p = await diagPaper(request, T.owner, "가상 빈 시험지", 40), c = await diagIssue(request, T.de, p.pid, "가상빈시험");
  const paper = (await apiCall(request, "bankPapers", {}, T.owner, WS)).rows.find((x: J) => x.id === p.pid) as J;
  await apiCall(request, "bankPaperClear", { id: p.pid, ver: paper.ver }, T.owner, WS);
  const row = async () => { const r = (await apiCall(request, "diagSessions", { paper_id: p.pid }, T.de, WS)).rows[0] as J; return [r.status, r.started_at]; };

  await prepare(page); await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/?diag=1");
  await page.getByLabel("입장 코드", { exact: true }).fill(c.code);
  await page.getByLabel("이름", { exact: true }).fill("가상빈시험");
  await page.getByRole("button", { name: "입장" }).click();
  const who = page.getByRole("region", { name: "응시자 확인" }), go = who.getByRole("button", { name: "시험 시작" });
  await go.click();
  await expect(who.getByRole("alert")).toHaveText("이 시험지에는 아직 문항이 없어 시작할 수 없습니다. 손을 들어 선생님께 알려 주세요.");
  await expect(go).toBeEnabled();
  for (const [w, h] of [[1280, 800], [1707, 897]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `1_빈_시험지_${w}`); }
  expect(await row()).toEqual(["open", null]);

  await apiCall(request, "bankQuestionSave", { paper_id: p.pid, client_key: key(), values: question }, T.owner, WS);
  await go.click();
  await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  await expect(page.getByText("가상 다시 넣은 질문")).toBeVisible();
  expect((await row())[0]).toBe("active");
});

test("② 발급: 문항이 없는 시험지면 발급 창과 코드 창이 알리고 발급은 됨 · 그사이 문항이 들어갔으면 알림이 사라짐", async ({ page, request }) => {
  const T = await diagAccounts(request, "dxe"), pid = (await apiCall(request, "bankPaperSave", { client_key: key(), values: { name: "가상 새 시험지", classification: "A", target_grade: "중2", time_limit_min: 40 } }, T.owner, WS)).id as number;
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/sessions?p=${pid}`);
  const open = page.getByTestId("diag-issue"), d = page.getByRole("dialog", { name: "입장 코드 발급" }), note = page.getByTestId("diag-issue-empty");
  await open.click(LOAD); await expect(d.getByTestId("diag-issue-empty")).toHaveText(EMPTY);
  await d.getByTestId("diag-taker").fill("가상빈발급"); await both(page, "2_발급_창");
  await d.getByTestId("diag-issue-go").click();
  const c = page.getByRole("dialog", { name: "입장 코드", exact: true }); await expect(c.getByTestId("diag-code")).toBeVisible(LOAD); await expect(c.getByTestId("diag-issue-empty")).toHaveText(EMPTY);
  await both(page, "3_코드_창"); await c.getByRole("button", { name: "확인" }).click();
  // 다른 분이 문항을 넣음(이 화면의 목록은 아직 0개) → 창을 열면 새로 받아 알림을 거둠
  await apiCall(request, "bankQuestionSave", { paper_id: pid, client_key: key(), values: question }, T.owner, WS);
  await open.click(); await expect(d).toBeVisible(); await expect(note).toHaveCount(0, LOAD);
  await d.getByTestId("diag-taker").fill("가상찬발급"); await d.getByTestId("diag-issue-go").click(); await expect(c.getByTestId("diag-code")).toBeVisible(LOAD); await expect(note).toHaveCount(0);
});

test("③ 비우기: 아직 시작하지 않은 학생 수를 알림 · 묻는 사이 늘었으면 새 수로 다시 물음", async ({ page, request }) => {
  const T = await diagAccounts(request, "dxe"), p = await diagPaper(request, T.owner, "가상 비울 시험지", 40);
  await diagIssue(request, T.de, p.pid, "가상대기하나"); await diagIssue(request, T.de, p.pid, "가상대기둘");
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/papers`);
  await page.getByRole("button", { name: "가상 비울 시험지 설정" }).click(LOAD);
  const d = page.getByRole("dialog", { name: "시험지 고치기" }), q = page.getByRole("dialog", { name: "시험지 비우기" }), wait = q.getByTestId("diag-clear-wait"), yes = q.getByRole("button", { name: "비우기", exact: true });
  await d.getByRole("button", { name: "비우기", exact: true }).click();
  await expect(wait).toContainText("입장 코드를 받고 아직 시작하지 않은 학생 2명은 시험을 시작할 수 없게 됩니다."); await expect(q).toContainText("문항 4개와 묶음 0개를 모두 삭제할까요?");
  await both(page, "4_비우기_알림");
  await diagIssue(request, T.de, p.pid, "가상대기셋"); await yes.click();
  await expect(wait).toContainText("그사이 코드를 새로 받은 학생이 있습니다. 입장 코드를 받고 아직 시작하지 않은 학생 3명은", LOAD);
  await yes.click(); await expect(page.getByText("시험지를 비웠습니다.", { exact: true })).toBeVisible(LOAD);
});
