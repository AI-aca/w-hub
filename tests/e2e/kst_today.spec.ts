// 화면의 '오늘' = 서버의 '오늘'(한국 날짜, web/src/shared/core/kst.ts · 서버 areas/core/home.ts todayKST).
//   PR #305 CI(run 50331826491)가 UTC 16시 — 한국은 이미 다음 날 — 에 click_audit_fix 10-2 에서 홈 카드 '미입력 2' ≠ 입력 현황 '미입력 0' 으로 멈췄다:
//   화면이 브라우저 지역 날짜(실행 기계 UTC)로 오늘을 세어 한국 오늘 수업을 빼고 셌다.
//   이 시험은 시험 안에서만 브라우저 시간대를 UTC 로 덮어쓰고, 브라우저 시계를 '한국은 오늘 00:30 · UTC 는 어제 15:30' 에 둔다 —
//   실행 시각과 상관없이 늘 날짜가 갈리는 때가 된다. 그때 홈 '실전특강 성적 미입력' 카드 수 = 그 카드가 연 입력 현황 '미입력' 수.
//   자료는 누름 점검 가상 자료(click_audit_seed) + 한국 오늘 수업 하나(입력 없음). 실서버에 아무것도 보내지 않는다.
import { expect, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call, type J, OWNER, seedBase, seedNormal } from "./click_audit_seed";

test.describe.configure({ mode: "serial" });
test.use({ timezoneId: "UTC" });
const S: J = {};
/** 서버와 같은 규칙의 한국 날짜(시험 쪽에서 따로 셈 — 화면 코드를 가져오지 않음) */
const kstDay = (t = Date.now()) => new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
/** 한국 오늘이 든 주의 월요일 — 브라우저(UTC) 날짜로는 그 전 주 일요일이라 화면의 '이번 주'가 갈린다 */
const kstMon = () => { const t = new Date(`${kstDay()}T00:00:00Z`); return new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); };

test("준비: 보통 자료 + 한국 오늘 수업 하나(입력 없음)", async ({ request }) => {
  test.setTimeout(300_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  await seedNormal(request, owner, me);
  const ws = (me.workspaces as J[])[0].id as string;
  const m = await call(request, owner, "classMeta", {}, ws);
  const term = (m.terms as J[]).find((t) => t.name === "가상 학기").id;
  const sub = (m.subjects as J[]).find((s) => s.name === "대수").id, stf = (m.staff as J[]).find((s) => s.name === "가상수학").id;
  const cells = (m.classes as J[]).map((k) => ({ class_id: k.id, subject_id: sub, staff_id: stf }));
  // 시간을 07:00 으로 — 보통 자료의 토·일 수업(18:30 · 10:00)과 겹치지 않게
  await call(request, owner, "sessionSave", { term_id: term, on_date: kstMon(), start_t: "07:00", end_t: "08:00", week_label: "오늘", mock: false, cells }, ws);
  S.ws = ws;
});

test("브라우저 UTC · 한국 오늘 00:30(UTC 어제 15:30): 홈 '실전특강 성적 미입력' 카드 수 = 입력 현황 '미입력' 수", async ({ page }) => {
  test.setTimeout(180_000);
  const today = kstMon(); // 이번 주 월요일 수업 · 브라우저 시계 = 한국 월요일 00:30(UTC 일요일 15:30)
  const at = new Date(`${today}T00:30:00+09:00`);
  expect(at.toISOString().slice(0, 10), "브라우저(UTC) 날짜가 한국 날짜와 갈림").not.toBe(today);
  await page.clock.setFixedTime(at);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.name);
  expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), "브라우저 시간대").toBe("UTC");
  await page.goto(`/#/${S.ws}/home`);
  // 홈 짜임(항목 117): 할 일 묶음 .ht-g[data-key] · 수 .ht-n b · 전체 목록 주소 data-more(click_audit_fix homeCard 와 같음)
  const g = page.locator('.ht-g[data-key="weekly_missing"]');
  await expect(g).toBeVisible({ timeout: 20_000 });
  const n = Number((await g.locator(".ht-n b").innerText()).replace(/[^0-9]/g, ""));
  expect(n, "한국 오늘 수업이 든 홈 할 일 수").toBeGreaterThan(0);
  await page.goto(`/${String(await g.getAttribute("data-more"))}`);
  // 입력 현황은 주간 기록 › 입력 현황 표(redesign — 옛 '미입력 n' 칩 없음). 화면의 '이번 주'(class/state today = kstDay)가 한국 오늘 수업이 든 주라
  //   그 줄에 아무도 넣지 않은 칸(0/n명)이 있어야 한다 — 브라우저(UTC) 날짜로 세면 어제가 든 주를 이번 주로 잡는다
  const grid = page.getByRole("table", { name: "주간 기록 입력 현황" });
  await expect(grid).toBeVisible({ timeout: 20_000 });
  const cur = grid.locator("tbody tr.pick");
  await expect(cur).toHaveCount(1);
  await expect(cur.locator("td").first(), "이번 주 = 한국 월요일 수업 주('오늘')").toContainText(/^오늘/);
  await expect(cur.locator("a[aria-label$='명 입력']").filter({ hasText: /^0\/\d+$/ }).first()).toBeVisible();
});
