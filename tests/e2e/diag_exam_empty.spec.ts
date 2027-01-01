// 온라인 진단 응시 화면: 문항이 하나도 없는 시험지로는 시작하지 않고 까닭을 알림(총괄 결정 2027-01-01). 자료는 모두 지어낸 가상 자료.
//   입장 코드를 받은 뒤 선생님이 시험지를 비움 → [시험 시작]이 까닭 한 줄을 보이고 그 자리에 남음 → 문항을 넣은 뒤 같은 단추로 시작됨(코드는 쓰이지 않았음)
import { expect, test } from "@playwright/test";
import { apiCall, type J, shooter } from "./daily_kit";
import { diagAccounts, diagIssue, diagPaper, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";

test.beforeAll(resetDb);
const shot = shooter("diag_exam_empty");

test("비운 시험지: 시작하지 않고 까닭을 알림 · 문항을 넣으면 그 자리에서 시작됨", async ({ page, request }) => {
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

  await apiCall(request, "bankQuestionSave", { paper_id: p.pid, client_key: `e2e${Date.now()}abc`, values: { section: "Reading", qtype: "주관형", difficulty: "중", score: 2, title_html: "가상 다시 넣은 질문", answer: "apple" } }, T.owner, WS);
  await go.click();
  await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  await expect(page.getByText("가상 다시 넣은 질문")).toBeVisible();
  expect((await row())[0]).toBe("active");
});
