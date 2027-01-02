// 학부모 안내장 받는 분: 고른 학기에서 빠진 학생(1차에는 있고 2차 반 예정이 없는 학생)은 2차 안내장 목록 · 인쇄 · '보낸 학생 n / N명'에 없고,
//   이미 보낸 날이 적힌 학생만 발송 기록 표에 '이 학기에서 빠짐' 표시와 함께 남는다(총괄 결정 2027-01-02). 1차를 고르면 그대로 있다. 자료는 모두 가상.
import { expect as expect0, type Page, test } from "@playwright/test";
import { letterOn, sendKids } from "../../web/src/areas/class/letter_kids";
import { sql } from "./click_audit_seed";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = expect0.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", WS = "weiz", S: J = {};
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
const STAY = ["가상하나", "가상두리"], SENT = "가상보냄", OUT = "가상빠짐";

test("셈: 빠진 학생은 받는 분이 아니고, 보낸 날이 적힌 학생만 줄이 남음(브라우저 없이)", () => {
  const kid = (student_id: string, class_id: number | null, x: J = {}) => ({ student_id, class_id, status: "active" as "active" | "paused" | "left", ...x });
  const list = [kid("a", 1), kid("b", 2, { status: "paused" }), kid("c", null), kid("그만", 1, { status: "left" }), kid("빠짐", null, { drop_here: true }), kid("보냄", null, { drop_here: true }),
    kid("그만보냄", null, { drop_here: true, status: "left" })];
  const on = (cls: number) => list.filter((r) => letterOn(r, cls)).map((r) => r.student_id);
  expect([on(0), on(1), on(2)]).toEqual([["a", "b", "c"], ["a"], ["b"]]);
  const sends = [{ student_id: "보냄", sent_on: "2026-03-25" as string | null }, { student_id: "빠짐", sent_on: null }, { student_id: "그만보냄", sent_on: "2026-03-25" }];
  const rows = (cls: number, term: number) => sendKids(list, cls, sends, term).map((r) => r.student_id);
  expect(rows(0, 7), "보낸 날이 적힌 학생만 남음").toEqual(["a", "b", "c", "보냄"]);
  expect(rows(1, 7), "반을 고르면 그 반 학생만").toEqual(["a"]);
  sends[0]!.sent_on = null;
  expect(rows(0, 7), "날짜를 고쳐 적는 사이에도 줄은 그대로").toEqual(["a", "b", "c", "보냄"]);
  expect(rows(0, 8), "다른 학기").toEqual(["a", "b", "c"]);
});

test.describe("걸음", () => {
  test.beforeAll(async ({ playwright }) => {
    test.setTimeout(150_000);
    await resetDb();
    const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장"), call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, WS);
    await call("classSetup", { kind: "course", name: "가상 안내장과정" });
    const course_id = (await call("classMeta")).courses[0].id;
    await call("classSetup", { kind: "term", course_id, name: "1차", starts_on: day(-60), ends_on: day(-6) });
    await call("classSetup", { kind: "term", course_id, name: "2차", starts_on: day(-3), ends_on: day(60) });
    await call("classSetup", { kind: "class", course_id, name: "가상일반" });
    const m = await call("classMeta"), term = (n: string) => (m.terms as J[]).find((t) => t.name === n)!.id;
    const cls = m.classes[0].id, id: J = {};
    for (const name of [...STAY, SENT, OUT]) {
      const student_id = id[name] = (await call("studentSave", { name, school_name: "가상중" })).id;
      await call("rosterAdd", { course_id, student_ids: [student_id] });
      const r = ((await call("rosterList", { course_id })).rows as J[]).find((x) => x.student_id === student_id)!;
      await call("rosterSave", { course_id, student_id, ver: r.ver, class_id: cls });
    }
    S.t1 = term("1차"); S.t2 = term("2차");
    // 등록 · 첫 반이 모두 오늘 적힌 것이라 '새 학기에만 온 학생'으로 보인다 — 1차에 들어온 학생이 되게 앞당긴다
    sql(`update class.change_log set at = at - interval '50 days' where target = 'roster'`);
    sql(`update class.class_moves set on_date = on_date - 50`);
    const next = { term_id: S.t1, next_term_id: S.t2 }, from = (await call("classBoard", { ...next, view: "next" })).from;
    await call("nextPlace", { ...next, from, rows: STAY.map((n) => ({ student_id: id[n], class_id: cls, paused: false })) });
    expect((await call("nextApply", next)).dropped, "두 학생이 2차에서 빠짐").toBe(2);
    for (const [n, on] of [[STAY[0]!, day(-1)], [SENT, day(-2)]]) await call("sendSave", { term_id: S.t2, student_id: id[n!], kind: "letter", k: 0, field: "sent_on", value: on, from: "" });
  });

  const who = (p: Page) => p.getByLabel("받는 분", { exact: true }).locator("option").allInnerTexts();
  const rows = (p: Page) => p.locator("main table.t.wide tbody tr");

  test("2차 안내장의 받는 분 · 인쇄 수 · 보낸 학생 수에 빠진 학생이 없고, 보낸 기록이 있는 학생만 표시와 함께 남음. 1차로 바꾸면 그대로", async ({ page }) => {
    await openAs(page, OWNER, `/#/${WS}/class/${S.t2}/letter/letter/0`);
    await expect.poll(async () => (await who(page)).map((x) => x.trim())).toEqual(["이름 없이 한 장", "가상두리", "가상하나"]);
    await expect(page.getByRole("button", { name: "모든 학생 인쇄 (2명)", exact: true })).toBeVisible();
    for (const w of [1707, 1280] as const) await prPhoto(page, 0, `letter-drop-paper${w === 1280 ? "-1280" : ""}`, w);
    await page.goto(`/#/${WS}/class/${S.t2}/letter/sends/0`);
    await expect(page.locator(".head .cond")).toContainText("보낸 학생 1 / 2명");
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).filter({ hasText: SENT })).toContainText("이 학기에서 빠짐");
    await expect(page.locator("main [data-out]")).toHaveCount(1);
    await expect(rows(page).filter({ hasText: OUT })).toHaveCount(0);
    for (const w of [1707, 1280] as const) await prPhoto(page, 0, `letter-drop-sends${w === 1280 ? "-1280" : ""}`, w);
    // 학기를 1차로 바꾸면(같은 과정) 명단도 그 학기 것 — 빠지기 전이라 모두 있음
    await page.goto(`/#/${WS}/class/${S.t1}/letter/sends/0`);
    await expect(page.locator(".head .cond")).toContainText("보낸 학생 0 / 4명");
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator("main [data-out]")).toHaveCount(0);
    await page.goto(`/#/${WS}/class/${S.t2}/letter/letter/0`);
    await expect(page.getByRole("button", { name: "모든 학생 인쇄 (2명)", exact: true })).toBeVisible();
  });
});
