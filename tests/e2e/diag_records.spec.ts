// 온라인 진단 › 채점 관리·응시 기록·점수 직접 넣기·학급 평균 채우기 시험(8-B, 대조서 없음·일부만). 자료는 모두 지어낸 가상 자료.
// 차례: 준비(등록 학급 중2 셋 · 학급 평균 · 제출한 응시 셋 · 지난해 수동 기록) → 점수 직접 넣기(학년→학급 · 점수로 추천 · 다른 학급이면 묻기 ·
//       문항별↔영역별 묻기 · 넣기 · 비우기) → 입장 코드 발급(학년→학급) → 응시 기록(연도·학년 거르기 · 여럿 삭제 → 되살리기)
//       → 채점 관리(최근 1개월·연도 거르기 · 끝나면 바로 확정 — 빈 점수가 남으면 확정 안 함) → 학급 평균(실제 회색 글자 · 영역 고치면 Total 합 · 정렬) → 사용 안내 글.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { okIfAsked } from "./ask_ok";
import { expectBad, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { prShot } from "./pr_shot";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_records");
const S: J = {};
const url = (scr: string, p?: number, q = "") => `/#/${WS}/diag/${scr}${p ? `?p=${p}${q}` : q ? `?${q.slice(1)}` : ""}`;
const toast = (page: Page) => page.locator("#toasts .toast").last();
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const opts = async (page: Page, testid: string) => (await page.getByTestId(testid).locator("option").allTextContents()).map((s) => s.trim());
let n = 0;
/** 저장 단추를 누르고 그 저장 응답이 올 때까지(응답 전에 옮기면 아직 고친 것이 남아 묻는다) */
const saved = async (page: Page, action: string, click: () => Promise<void>) => {
  await Promise.all([page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postData() ?? "").includes(`"${action}"`)), click()]);
};
const ck = () => `e2e${Date.now()}rec${n++}`;

test("준비: 계정 · 시험지 · 등록 학급(중2 셋) · 학급 평균 · 제출한 응시 셋 · 지난해 수동 기록(API)", async ({ request }) => {
  S.T = await diagAccounts(request, "dr");
  S.p = await diagPaper(request, S.T.owner, "가상 진단 기록 A", 40);
  await apiCall(request, "diagClassesSave", { grade: "중2", stamp: "0", rows: [{ name: "가상A반", is_below: false }, { name: "가상B반", is_below: false }, { name: "가상미달반", is_below: true }] }, S.T.owner, WS);
  const avg = await apiCall(request, "diagClassAvg", {}, S.T.owner, WS);
  await apiCall(request, "diagClassAvgSave", { grade: "중2", stamp: avg.stamps["중2"] ?? "", rows: [
    { class_name: "가상A반", listening: 2, reading: 2, writing: 2, vocab: 1, grammar: 1, total: 8 },
    { class_name: "가상B반", listening: 1, reading: 1, writing: 0, vocab: 0, grammar: 1, total: 3 },
    { class_name: "가상미달반", listening: 0, reading: 0, writing: 0, vocab: 0, grammar: 0, total: null },
  ] }, S.T.owner, WS);
  const q = S.p.q as number[];
  S.a1 = await diagTake(request, S.T.de, S.p.pid, "가상기록가", { [q[0]]: "2", [q[1]]: "1,3" }, "가상A반"); // 주관형 빈 답 = 0점 → 빈 점수 없음
  S.a2 = await diagTake(request, S.T.de, S.p.pid, "가상기록나", { [q[0]]: "1" }, "가상A반");
  S.a3 = await diagTake(request, S.T.de, S.p.pid, "가상기록다", { [q[0]]: "2", [q[3]]: "가상 작문 답" }, "가상B반"); // 서술형 답 → AI 키 없음 → 빈 점수
  S.old = (await apiCall(request, "diagManualSave", { paper_id: S.p.pid, client_key: ck(),
    values: { taker_name: "가상지난해", grade: "중3", class_name: "", test_date: "2025-03-02", mode: "sections", items: {}, sections: { Reading: 1 } } }, S.T.owner, WS)).id;
});

test("점수 직접 넣기: 학년을 고르면 그 학년 학급만 · 점수로 학급 추천 · 다른 학급이면 묻기 · 꼴 바꿀 때 묻기 · 넣기 · 비우기", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", url("manual", S.p.pid));
  await expect(page.getByTestId("diag-man-grade"), "시험지의 대상 학년이 저절로").toHaveValue("중2");
  await page.getByTestId("diag-man-grade").selectOption("");
  await expect(page.getByTestId("diag-man-class")).toBeDisabled(); // 학년 먼저
  await page.getByTestId("diag-man-grade").selectOption("중2");
  expect(await opts(page, "diag-man-class")).toEqual(["점수를 넣으면 추천", "가상A반", "가상B반", "가상미달반(미달반)"]);
  await page.getByTestId("diag-man-name").fill("가상종이추천");
  await page.getByTestId("diag-man-sections").click();
  await page.getByLabel("듣기 점수").fill("2");
  await page.getByLabel("독해 점수").fill("3");
  await page.getByLabel("작문 점수").fill("2"); // 합 7 → 설정 Total 8(A)·3(B) 중 가까운 A
  await expect(page.getByTestId("diag-rec")).toHaveText("추천: 가상A반");
  await expect(page.getByTestId("diag-man-class")).toHaveValue("가상A반");
  await shot(page, "manual_recommend");
  // 추천과 다른 학급 → 묻기: 그대로 두면 A, 바꾸면 B
  await page.getByTestId("diag-man-class").selectOption("가상B반");
  await dlg(page, "학급 바꾸기").getByRole("button", { name: "추천 학급 그대로" }).click();
  await expect(page.getByTestId("diag-man-class")).toHaveValue("가상A반");
  await page.getByTestId("diag-man-class").selectOption("가상B반");
  await dlg(page, "학급 바꾸기").getByRole("button", { name: "바꾸기" }).click();
  await expect(page.getByTestId("diag-man-class")).toHaveValue("가상B반");
  // 영역별 점수를 넣은 채 문항별로 → 묻기(그대로 두기면 영역별 그대로)
  await page.getByTestId("diag-man-items-mode").click();
  await dlg(page, "입력 꼴 바꾸기").getByRole("button", { name: "그대로 두기" }).click();
  await expect(page.getByTestId("diag-man-sections")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("diag-man-save").click();
  await expect(toast(page)).toContainText("넣었습니다.");
  const row = (await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.dv, WS)).rows.find((r: J) => r.taker_name === "가상종이추천");
  expect([row.grade_at, row.class_name, row.total]).toEqual(["중2", "가상B반", 7]);
  // 비우기: 넣은 것이 있으면 묻고 비움
  await page.getByTestId("diag-man-name").fill("가상지울이름");
  await page.getByTestId("diag-man-reset").click();
  await dlg(page, "비우기").getByRole("button", { name: "비우기" }).click();
  await expect(page.getByTestId("diag-man-name")).toHaveValue("");
});

test("점수 직접 넣기: 쓰던 칸이 있으면 시험지 바꾸기·화면 옮기기·새로 고침 전에 묻기 · 빈 칸·저장 뒤에는 묻지 않음", async ({ page, request }) => {
  S.p2 ??= await diagPaper(request, S.T.owner, "가상 진단 기록 B", 30);
  await openAs(page, "owner@test.kr", url("manual", S.p.pid));
  const pick = page.getByTestId("diag-paper-pick"), name = page.getByTestId("diag-man-name");
  const side = (label: string) => page.locator(".side").getByRole("link", { name: label });
  await expect(pick).toHaveValue(String(S.p.pid));
  await name.fill("가상바꿀이름");
  // 시험지 바꾸기 → 묻기: [머무르기]면 시험지·쓴 칸 그대로
  await pick.selectOption(String(S.p2.pid));
  await dlg(page, "시험지를 바꿀까요?").getByRole("button", { name: "머무르기" }).click();
  await expect(pick).toHaveValue(String(S.p.pid));
  await expect(name).toHaveValue("가상바꿀이름");
  expect(page.url()).toContain(`p=${S.p.pid}`);
  // 다른 화면 → 묻기: [머무르기]면 그대로
  await side("응시 기록").click();
  await dlg(page, "화면을 옮길까요?").getByRole("button", { name: "머무르기" }).click();
  await expect(page).toHaveURL(/\/diag\/manual/);
  await expect(name).toHaveValue("가상바꿀이름");
  // 새로 고침 → 브라우저 떠나기 경고 한 번(받으면 쓴 칸은 사라짐)
  const kinds: string[] = [];
  page.on("dialog", (d) => { kinds.push(d.type()); void d.accept(); });
  await page.reload();
  expect(kinds).toEqual(["beforeunload"]);
  await expect(name).toHaveValue("");
  // 다시 쓰고 시험지 바꾸기 → [버리고 옮기기]면 새 시험지 · 빈 칸
  await name.fill("가상버릴이름");
  await pick.selectOption(String(S.p2.pid));
  await dlg(page, "시험지를 바꿀까요?").getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(pick).toHaveValue(String(S.p2.pid));
  await expect(name).toHaveValue("");
  // 빈 칸이면 묻지 않고 바뀜
  await pick.selectOption(String(S.p.pid));
  await expect(pick).toHaveValue(String(S.p.pid));
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // 넣고 저장한 뒤에는 화면을 옮겨도·새로 고쳐도 묻지 않음
  await name.fill("가상저장뒤");
  // 학년·학급은 비워 둔다(뒤 시험의 학급 평균 실제 값에 섞이지 않게) — 저절로 든 대상 학년을 비움
  await page.getByTestId("diag-man-grade").selectOption("");
  await page.getByTestId("diag-man-sections").click();
  await page.getByLabel("듣기 점수").fill("1");
  await page.getByTestId("diag-man-save").click();
  await expect(toast(page)).toContainText("넣었습니다.");
  await expect(name).toHaveValue("");
  await page.reload();
  expect(kinds).toEqual(["beforeunload"]);
  await side("응시 기록").click();
  await expect(page).toHaveURL(/\/diag\/attempts/);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("점수 직접 넣기: 쓰던 칸이 있으면 목록 [고치기] 전에 묻기(머무르기 = 쓰던 값 · 버리고 불러오기 = 그 기록) · 고친 것 없으면 바로 불러옴", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("manual", S.p.pid));
  const name = page.getByTestId("diag-man-name"), h3 = page.locator(".card .ch h3").first();
  const fix = (who: string) => page.getByTestId("diag-man-list").locator("tr", { hasText: who }).getByRole("button", { name: "고치기" });
  // 빈 칸 → 묻지 않고 바로 불러옴(불러온 뒤 그대로면 다른 기록도 바로)
  await fix("가상종이추천").click();
  await expect(name).toHaveValue("가상종이추천");
  await expect(h3).toHaveText("기록 고치기");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // 쓰던 값이 있으면 묻기: [머무르기]면 쓰던 값 그대로
  await name.fill("가상덮일이름");
  await fix("가상지난해").click();
  await dlg(page, "고칠 기록 불러오기").getByRole("button", { name: "머무르기" }).click();
  await expect(name).toHaveValue("가상덮일이름");
  // [버리고 불러오기]면 그 기록(영역별 독해 1점)
  await fix("가상지난해").click();
  await dlg(page, "고칠 기록 불러오기").getByRole("button", { name: "버리고 불러오기" }).click();
  await expect(name).toHaveValue("가상지난해");
  await expect(page.getByLabel("독해 점수")).toHaveValue("1");
  await expect(page.getByTestId("diag-man-grade")).toHaveValue("중3");
  await fix("가상종이추천").click(); // 불러온 그대로 → 묻지 않음
  await expect(name).toHaveValue("가상종이추천");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.getByRole("button", { name: "고치기 그만두기" }).click();
  await expect(h3).toHaveText("새로 넣기");
});

test("입장 코드 발급: 학년 → 그 학년 학급에서 고름", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("sessions", S.p.pid));
  await page.getByTestId("diag-issue").click();
  const d = dlg(page, "입장 코드 발급");
  await expect(d.getByTestId("diag-issue-grade")).toHaveValue("중2"); // 시험지 대상 학년
  await expect(d.getByTestId("diag-issue-class").locator("option")).toHaveText(["학급 없음", "가상A반", "가상B반", "가상미달반(미달반)"]);
  await d.getByTestId("diag-taker").fill("가상코드학급");
  await d.getByTestId("diag-issue-class").selectOption("가상B반");
  await shot(page, "issue_class");
  await d.getByTestId("diag-issue-go").click();
  await dlg(page, "입장 코드").getByRole("button", { name: "확인" }).click();
  await expect(page.getByTestId("diag-sessions").locator("tr", { hasText: "가상코드학급" })).toContainText("가상B반");
});

test("응시 기록: 연도·학년 거르기 · 여럿 골라 삭제 → 삭제한 기록에서 여럿 되살리기", async ({ page, request }) => {
  await openAs(page, "dr-de@test.kr", url("attempts", S.p.pid));
  const list = page.getByTestId("diag-attempts");
  await expect(list).toContainText("가상지난해");
  await page.getByTestId("diag-att-year").selectOption("2025");
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await expect(list).toContainText("가상지난해");
  await page.getByTestId("diag-att-year").selectOption("");
  await page.getByTestId("diag-att-grade").selectOption("중3");
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await page.getByTestId("diag-att-grade").selectOption("");
  // 여럿 삭제(줄 앞 칸 — 줄을 눌러 여는 고치기 창은 뜨지 않음)
  for (const nm of ["가상기록가", "가상기록나"]) await list.locator("tr", { hasText: nm }).getByTestId("diag-att-pick").check();
  await expect(dlg(page, "응시 기록 고치기")).toHaveCount(0);
  await expect(page.getByTestId("diag-att-bulk")).toHaveText("고른 2건 삭제");
  await shot(page, "attempts_bulk");
  await page.getByTestId("diag-att-bulk").click();
  await dlg(page, "고른 기록 삭제").getByRole("button", { name: "삭제" }).click();
  await expect(toast(page)).toContainText("2건 삭제했습니다.");
  await expect(list).not.toContainText("가상기록가");
  await expect(list).not.toContainText("가상기록나");
  const live = async () => (await apiCall(request, "diagAttempts", { paper_id: S.p.pid }, S.T.dv, WS)).rows.map((r: J) => r.id);
  expect((await live()).filter((id: number) => id === S.a1 || id === S.a2)).toEqual([]);
  // 되살리기: 한 번에 지운 둘은 '삭제한 기록'에 묶음 한 줄(남은 2건) → 하나 되살리면 남은 1건 → [묶음 되살리기]로 나머지
  await page.getByRole("button", { name: "삭제한 기록 보기" }).click();
  const bt = page.getByTestId("diag-att-batch");
  await expect(bt).toHaveCount(1);
  await expect(bt.getByTestId("diag-att-batch-left")).toHaveText("남은 2건");
  await bt.getByTestId("diag-att-batch-open").click();
  await expect(bt.getByTestId("diag-att-batch-row")).toHaveCount(2);
  await bt.getByTestId("diag-att-batch-row").filter({ hasText: "가상기록가" }).getByTestId("diag-att-one-restore").click();
  await expect(bt.getByTestId("diag-att-batch-left")).toHaveText("남은 1건 / 2건");
  expect((await live()).filter((id: number) => id === S.a1 || id === S.a2).length).toBe(1);
  // 연도로 거른 채 누르면 거른 것과 상관없이 남은 기록이 모두 되살아난다고 묻고, 거르지 않았으면 그 말은 없음
  const whole = "연도·학년으로 거른 것과 상관없이 묶음에 남은 기록이 모두 되살아납니다.";
  await page.getByTestId("diag-att-year").selectOption({ index: 1 });
  await bt.getByTestId("diag-att-batch-restore").click();
  await expect(dlg(page, "묶음 되살리기")).toContainText(whole);
  await dlg(page, "묶음 되살리기").getByRole("button", { name: "취소" }).click();
  await page.getByTestId("diag-att-year").selectOption("");
  await bt.getByTestId("diag-att-batch-restore").click();
  await expect(dlg(page, "묶음 되살리기")).toBeVisible(); await expect(dlg(page, "묶음 되살리기")).not.toContainText(whole);
  await prPhoto(page, 965, "words-restore"); await prPhoto(page, 965, "words-restore-1280", 1280);
  await dlg(page, "묶음 되살리기").getByRole("button", { name: "되살리기" }).click();
  await expect(toast(page)).toContainText("1건 되살렸습니다.");
  await expect(page.getByTestId("diag-att-batch")).toHaveCount(0);
  expect((await live()).filter((id: number) => id === S.a1 || id === S.a2).sort()).toEqual([S.a1, S.a2].sort());
});

test("응시 기록: 한 번에 다 못 보내면 더 오래된 기록이 남아 있다고 알림 · 다 보이면 알림 없음", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("attempts"));
  await expect(page.getByTestId("diag-attempts")).toContainText("가상지난해");
  await expect(page.getByTestId("diag-att-more")).toHaveCount(0);
  await page.route((u) => u.href === API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "diagAttempts") return r.fallback();
    const res = await r.fetch();
    await r.fulfill({ response: res, json: { ...(await res.json()), more: true } });
  });
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.getByTestId("diag-att-more")).toHaveText("기록이 많아 최근 기록만 보입니다. 더 오래된 기록도 그대로 남아 있습니다. 시험지를 고르면 그 시험지의 기록을 볼 수 있습니다.");
  await shot(page, "attempts_more");
});

test("채점 관리: 최근 1개월(기본 켬)·응시 연도 거르기 · 끝나면 바로 확정(빈 점수가 남으면 확정하지 않음)", async ({ page, request }) => {
  await openAs(page, "dr-de@test.kr", url("grading", S.p.pid));
  const list = page.getByTestId("diag-grading");
  await expect(page.getByTestId("diag-grade-recent")).toBeChecked();
  await expect(list).toContainText("가상기록가");
  await expect(list).not.toContainText("가상지난해"); // 2025 응시일
  await page.getByTestId("diag-grade-recent").uncheck();
  await expect(list).toContainText("가상지난해");
  await page.getByTestId("diag-grade-year").selectOption("2025");
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await page.getByTestId("diag-grade-year").selectOption("");
  await shot(page, "grading_filter");
  const db = testDb(); // AI 가 쓴 의견(가상)에 든 그림 글자는 보여 줄 때만 뗌
  try { await db`update assess.item_scores set feedback = '✅ 가상 채점 의견' where attempt_id = ${S.a3} and item_id in (select id from assess.items where bank_question_id = ${S.p.q[3]})`; } finally { await db.end(); }
  // 빈 점수가 남는 응시(서술형 — AI 키 없음): 확정하지 않음
  await list.locator("tr", { hasText: "가상기록다" }).getByRole("button", { name: "채점하기" }).click();
  const sheet = page.getByTestId("diag-grade-dlg");
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".note", { hasText: "가상 채점 의견" })).toHaveText("가상 채점 의견");
  await page.getByTestId("diag-grade-auto").check();
  await page.getByRole("button", { name: "AI 채점 다시 하기" }).click();
  await expect(toast(page)).toContainText("빈 점수가 1문항 남아 확정하지 않았습니다.");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  // 빈 점수가 없는 응시: 바로 확정
  await list.locator("tr", { hasText: "가상기록가" }).getByRole("button", { name: "채점하기" }).click();
  await expect(page.getByTestId("diag-grade-auto")).toBeChecked(); // 켠 것은 이 화면에서 이어짐
  await page.getByRole("button", { name: "AI 채점 다시 하기" }).click();
  await expect(toast(page)).toContainText("바로 확정했습니다.");
  const g = await apiCall(request, "diagGradeGet", { attempt_id: S.a1 }, S.T.de, WS);
  expect(g.attempt.grade_status).toBe("confirmed");
  expect((await apiCall(request, "diagGradeGet", { attempt_id: S.a3 }, S.T.de, WS)).attempt.grade_status).not.toBe("confirmed");
});

test("학급 평균: 칸 위 회색 '실제' · 영역을 고치면 Total 을 합으로(그 뒤 Total 만 고침) · 머리글 정렬", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("settings", undefined, "&t=avg"));
  await expect(page.getByTestId("diag-avg-grade")).toHaveValue("중2");
  const t = page.getByTestId("diag-avg");
  await expect(t.locator("tr", { hasText: "가상미달반" }).locator(".diag-real").first()).toHaveText("실제 -"); // 기록 없음
  await expect(t.locator("tr", { hasText: "가상A반" }).locator(".diag-real").first()).toHaveText(/^실제 \d+\.\d$/);
  await page.getByLabel("가상B반 Listening").fill("2");
  await expect(page.getByLabel("가상B반 Total")).toHaveValue("4.0"); // 2+1+0+0+1
  await page.getByLabel("가상B반 Total").fill("5");
  await expect(page.getByLabel("가상B반 Total")).toHaveValue("5");
  await expect(page.getByLabel("가상B반 Listening")).toHaveValue("2");
  await expect(page.getByTestId("diag-avg-tnote")).toHaveCount(0); // 영역 합과 같던 Total 은 말없이 다시 채움
  // 따로 넣은 Total(5, 영역 합 4)에서 영역을 고치면 합으로 바꾸되 그 줄에 알림 · [되돌리기]
  await page.getByLabel("가상B반 Reading").fill("3");
  await expect(page.getByLabel("가상B반 Total")).toHaveValue("6.0");
  await expect(page.getByTestId("diag-avg-tnote")).toContainText("Total 을 영역 합 6.0으로 바꿨습니다");
  await page.getByTestId("diag-avg-tundo").click();
  await expect(page.getByLabel("가상B반 Total")).toHaveValue("5");
  await expect(page.getByTestId("diag-avg-tnote")).toHaveCount(0);
  await expect(page.getByLabel("가상B반 Reading")).toHaveValue("3");
  const order = async () => (await t.locator("tbody tr td:first-child b").allTextContents());
  await page.getByTestId("diag-avg-sort-total").click(); // 처음 = 큰 값부터
  expect(await order()).toEqual(["가상A반", "가상B반", "가상미달반"]);
  await page.getByTestId("diag-avg-sort-total").click();
  expect(await order(), "Total 이 빈 학급은 어느 쪽이든 맨 아래").toEqual(["가상B반", "가상A반", "가상미달반"]);
  await expect(page.getByTestId("diag-avg-max"), "응시한 시험지의 만점 한 줄").toHaveText(/^이 학년 시험지의 만점\(지금 [1-9][\d.]*점\) 기준으로 넣습니다\.$/);
  await shot(page, "avg_sort_real");
  await prShot(page, 863, "class-avg");
  await page.getByRole("button", { name: "고친 것 버리기" }).click();
  await expect(page.getByLabel("가상B반 Total")).toHaveValue("3");
  // 만점이 다른 시험지가 섞인 학년: 학급 추천이 맞지 않을 수 있다고 알림 · 응시가 없으면 줄 없음(응답만 바꿔 봄)
  for (const [ms, text] of [[[270, 400], "이 학년은 시험지마다 만점이 다릅니다(270점 · 400점). 학급 추천과 학급 평균 비교가 맞지 않을 수 있습니다."], [[], ""]] as const) {
    await page.route(API, async (r) => {
      if ((r.request().postDataJSON() as J | null)?.action !== "diagClassAvg") { await r.fallback(); return; }
      const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), maxes: { 중2: ms } } });
    });
    await page.reload();
    await expect(page.getByTestId("diag-avg")).toBeVisible();
    if (text) await expect(page.getByTestId("diag-avg-max")).toHaveText(text); else await expect(page.getByTestId("diag-avg-max")).toHaveCount(0);
  }
});

test("학급 평균·학급 목록: 저장하지 않은 것이 있으면 다른 탭·화면으로 옮기기 전·새로 고침 때 묻기 · 저장 뒤에는 묻지 않음", async ({ page }) => {
  await openAs(page, "owner@test.kr", url("settings", undefined, "&t=avg"));
  await expect(page.getByTestId("diag-avg-grade")).toHaveValue("중2");
  const vocab = page.getByLabel("가상A반 Vocab"), tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await vocab.fill("가상"); // 숫자가 아닌 평균은 그 칸에 표시
  await expectBad(vocab);
  await vocab.fill("2");
  await expect(vocab).not.toHaveAttribute("aria-invalid", "true");
  // 다른 탭 → 묻기: [머무르기]면 고친 값 그대로
  await tab("학급 목록").click();
  await dlg(page, "화면을 옮길까요?").getByRole("button", { name: "머무르기" }).click();
  await expect(page).toHaveURL(/t=avg/);
  await expect(vocab).toHaveValue("2");
  // 새로 고침 → 떠나기 경고(받으면 저장 안 한 값은 사라짐)
  const kinds: string[] = [];
  page.on("dialog", (d) => { kinds.push(d.type()); void d.accept(); });
  await page.reload();
  expect(kinds).toEqual(["beforeunload"]);
  await expect(vocab).toHaveValue("1");
  // 고치고 저장 → 탭을 옮겨도 묻지 않음
  await vocab.fill("2");
  await saved(page, "diagClassAvgSave", async () => { await page.getByTestId("diag-avg-save").click(); await okIfAsked(page, "학급 평균 바꾸기", "저장"); });
  await expect(page.getByTestId("diag-avg-save")).toBeDisabled();
  await tab("학급 목록").click();
  await expect(tab("학급 목록")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // 학급 목록: 이름을 고친 채 다른 화면 → 묻기 → [버리고 옮기기]면 옮기고, 돌아오면 저장된 이름
  const first = page.getByLabel("1번째 학급 이름", { exact: true });
  await expect(first).toHaveValue("가상A반");
  await first.fill("가상B반"); // 2번째와 같은 이름
  await expectBad(first);
  await first.fill("가상A반고침");
  await page.reload();
  expect(kinds).toEqual(["beforeunload", "beforeunload"]);
  await first.fill("가상A반고침");
  await page.locator(".side").getByRole("link", { name: "점수 직접 넣기" }).click();
  await dlg(page, "화면을 옮길까요?").getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page).toHaveURL(/\/diag\/manual/);
  await page.locator(".side").getByRole("link", { name: "온라인 진단 설정" }).click();
  await expect(first).toHaveValue("가상A반");
  // 저장한 뒤에는 새로 고침·화면 옮기기에 묻지 않음(끝에 이름을 되돌려 저장)
  for (const n of ["가상A반고침", "가상A반"]) {
    await first.fill(n);
    await saved(page, "diagClassesSave", async () => { await page.getByTestId("diag-classes-save").click(); await okIfAsked(page, "학급 목록 바꾸기", "저장"); await okIfAsked(page, "응시의 배정 반", "그대로 두기"); });
    await expect(page.locator(".chip.warn", { hasText: "저장 안 됨" }), "되물음에 답한 저장까지 끝남").toHaveCount(0);
    await expect(page.getByTestId("diag-classes-save")).toBeDisabled();
    await page.reload();
    await expect(first).toHaveValue(n);
  }
  expect(kinds).toEqual(["beforeunload", "beforeunload"]);
  // 가상A반 Vocab 을 처음 값(1)으로 되돌려 저장(뒤 시험과 섞이지 않게)
  await tab("학급 평균").click();
  await vocab.fill("1");
  await saved(page, "diagClassAvgSave", async () => { await page.getByTestId("diag-avg-save").click(); await okIfAsked(page, "학급 평균 바꾸기", "저장"); });
  await expect(page.getByTestId("diag-avg-save")).toBeDisabled();
  await page.reload();
  await expect(vocab).toHaveValue("1");
  expect(kinds).toEqual(["beforeunload", "beforeunload"]);
  await page.locator(".side").getByRole("link", { name: "점수 직접 넣기" }).click();
  await expect(page).toHaveURL(/\/diag\/manual/);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("사용 안내: 온라인 진단 '이 메뉴 사용법'이 위 띠 [사용 안내]에서 열림(왼쪽 아래 줄은 공용 틀에서 없앰, 항목 117)", async ({ page }) => {
  await openAs(page, "dr-de@test.kr", url("attempts", S.p.pid));
  await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click();
  const d = page.locator("dialog[open][aria-label='사용 안내']");
  await expect(d.getByRole("group", { name: "이 메뉴 · 온라인 진단" })).toBeVisible();
  await expect(d.getByRole("navigation", { name: "하려는 일" })).toContainText("응시 기록 고치기·여럿 삭제·되살리기");
  await expect(d.getByRole("navigation", { name: "하려는 일" })).not.toContainText("시험지와 문항 만들기"); // 문제은행 편집 권한 없음
  await shot(page, "guide_diag");
});
