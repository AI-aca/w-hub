// 저장 걷기 — 모의고사(작업공간 A): 모의고사 설정 칸(시행일 · 배점 · 커트라인) · 커트라인 두 창 · 성적 입력 붙여넣기.
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창에서 같은 칸(늦은 쪽은 충돌 창) · 서버 오류·끊김 때 거짓 저장됨 없음 + 쓴 것 남음.
//   이미 다른 시험이 보는 것: 점수 칸 끊김·서버 오류 3번(mock.spec 검수 F·확인 검수) · 점수 칸·설정 칸 두 브라우저(mock_ui) · 설정 거절 세 가지(mock_ui).
//   자료는 모두 지어낸 가상 자료. 모의고사 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { failAction, noFalseSaved, retryFits, secondWindow, shot, shotNames } from "./save_walk_kit";
import { failShown } from "./toast_kit";

test.describe.configure({ mode: "serial", timeout: 120_000 }); // 실패 두 번(500·끊김) + 다시 저장 + 새로 고침을 한 시험에서 하므로 기본 30초로는 모자람
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const call = (rq: import("@playwright/test").APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const NAMES = ["가상모걷가", "가상모걷나"];
const setUrl = () => `/#/weiz/mock/${S.id}/settings`, inUrl = () => `/#/weiz/mock/${S.id}/input`;
const st = (page: Page) => page.locator(".hsave .savest");

test("준비: 영역 켜기 · 가상 학생 둘 · 시험 하나(수학 2문항 · 과학 1문항 · 커트라인 한 줄) · 응시자(API)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  shotNames();
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  const cid = centers.find((c) => c.workspace_id === "weiz").id; // 센터 1 = 작업공간 A 의 첫째(이름은 적지 않음)
  const ids: string[] = [];
  for (const n of NAMES) ids.push((await call(request, "studentSave", { name: n, center_id: cid })).id);
  S.id = (await call(request, "mockCreate", { school_year: 2028, round: 1, title: "가상 저장 걷기 모의고사" })).id;
  const g = await call(request, "mockGet", { id: S.id });
  const it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
  await call(request, "mockConfigSave", { id: S.id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: it([["1", "대수", 10], ["2", "기하", 10]]), sci: it([["1", "물리", 10]]) },
    cutoffs: [{ name: "가상 영재학교", math: 15, sci: 6, grp: null }] });
  await call(request, "mockTakerAdd", { id: S.id, student_ids: ids });
});

const mockGet = async (request: import("@playwright/test").APIRequestContext) => await call(request, "mockGet", { id: S.id });

test("설정 칸(시행일 · 배점 · 커트라인): 서버 오류·끊김이면 머리 '저장 안 됨' · 쓴 값 남음 → [저장 안 됨] 눌러 다시 보내 저장됨 · 새로 고쳐도 그대로", async ({ page, request }) => {
  test.setTimeout(150_000);
  await openAs(page, "owner@test.kr", setUrl());
  const cells: [string, string, [string, string]][] = [["mockExamCell", "시행일", ["2026-11-12", "2026-11-14"]], ["mockItemCell", "수학 2번 배점", ["9", "8"]], ["mockCutoffCell", "커트라인 1 수학", ["13", "14"]]];
  for (const [action, label, vs] of cells) {
    for (const [i, how] of (["500", "cut"] as const).entries()) {
      const v = vs[i];
      const f = await failAction(page, action, how);
      const c = page.getByLabel(label, { exact: true });
      await c.fill(v); await c.blur();
      await expect.poll(() => f.hit.length, `${label} ${how}: 보냄`).toBeGreaterThan(0);
      await expect(st(page), `${label} ${how}: 머리 표시`).toHaveText("저장 안 됨");
      if (how === "500" && label === "시행일") await shot(page, "sw_mock_retry");
      await retryFits(page);
      await noFalseSaved(page, /자동 저장됨/);
      await expect(c, `${label} ${how}: 쓴 값 남음`).toHaveValue(v);
      f.off();
      await page.locator(".hsave button.savest").click();
      await expect(st(page), `${label} ${how}: 다시 보내 저장됨`).toHaveText("저장됨", { timeout: 15_000 });
    }
  }
  const g = await mockGet(request);
  expect([g.exam.date, g.items.math[1].max, g.cutoffs[0].math]).toEqual(["2026-11-14", 8, 14]);
  await page.reload();
  await expect(page.getByLabel("커트라인 1 수학", { exact: true })).toHaveValue("14", { timeout: 15_000 });
  await expect(page.getByLabel("수학 2번 배점", { exact: true })).toHaveValue("8");
  await expect(page.getByLabel("시행일", { exact: true })).toHaveValue("2026-11-14");
});

test("커트라인 칸: 두 창 — 늦은 창은 '다른 분이 먼저 바꿨습니다' 창 · [그대로 두기]면 먼저 것 · 말없이 덮지 않음", async ({ page, browser, request }) => {
  await openAs(page, "owner@test.kr", setUrl());
  const b = await secondWindow(browser, "owner@test.kr", setUrl());
  const ca = page.getByLabel("커트라인 1 과학", { exact: true }), cb = b.getByLabel("커트라인 1 과학", { exact: true });
  await expect(ca).toHaveValue("6", { timeout: 15_000 });
  await expect(cb).toHaveValue("6", { timeout: 15_000 });
  await ca.fill("5"); await ca.blur();
  await expect(st(page)).toHaveText("저장됨");
  await cb.fill("7"); await cb.blur();
  const d = b.locator("dialog[open]");
  await expect(d, "늦은 창에는 충돌 창").toContainText("다른 분이 먼저 바꿨습니다");
  expect((await mockGet(request)).cutoffs[0].sci, "고르기 전에는 덮이지 않음").toBe(5);
  await d.getByRole("button", { name: /그대로 두기/ }).click();
  await expect(cb).toHaveValue("5");
  expect((await mockGet(request)).cutoffs[0].sci).toBe(5);
  await b.context().close();
});

/** 성적 입력 표: 지금 칸에 엑셀처럼 붙여넣기 */
const paste = (page: Page, text: string) => page.evaluate((t) => {
  const dt = new DataTransfer(); dt.setData("text/plain", t);
  document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, text);

test("성적 입력 붙여넣기: 서버 오류·끊김이면 '붙여넣어 저장했습니다' 없이 실패 알림 · 서버는 그대로 → 다시 붙여넣기 · 새로 고쳐도 그대로", async ({ page, request }) => {
  await openAs(page, "owner@test.kr", inUrl());
  const cell = (n: string, no: string) => page.getByLabel(`${n} 수학 ${no}번`);
  await expect(cell(NAMES[0], "1")).toBeVisible({ timeout: 15_000 });
  for (const how of ["500", "cut"] as const) {
    const f = await failAction(page, "mockPaste", how);
    await cell(NAMES[0], "1").focus();
    await paste(page, "7\t6\n5\t4\n");
    await expect.poll(() => f.hit.length, `${how}: 보냄`).toBeGreaterThan(0);
    await expect(failShown(page).first(), `${how}: 실패 알림`).toBeVisible();
    await noFalseSaved(page, /붙여넣어 저장했습니다/);
    f.off();
  }
  const sc = async () => (await mockGet(request)).takers.map((t: J) => (t.m as (number | null)[]).slice(0, 2).join(",")).sort();
  expect(await sc(), "실패하는 동안 서버는 그대로(빈 칸)").toEqual([",", ","]);
  await cell(NAMES[0], "1").focus();
  await paste(page, "7\t6\n5\t4\n");
  await expect(page.locator("#toasts")).toContainText("4칸을 붙여넣어 저장했습니다");
  await page.reload();
  await expect(cell(NAMES[0], "2")).toHaveValue("6", { timeout: 15_000 });
  await expect(cell(NAMES[1], "1")).toHaveValue("5");
});

test("끝: 시험 DB 영역 다시 끄기", async () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'scores_mock'`);
});
