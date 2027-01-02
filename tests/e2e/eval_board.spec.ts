// 평가 기록 대시보드(원장님 12-31 다섯 가지): ① 이름 ② 반 '전체'(반 칸 · 전체 석차 · 반 석차) ③ 관리 대상 = 반별 성적과 같은 점수(가장 낮은 5명이 같음) ④ 1지망을 넣지 않은 학생 '지망 없음 · 가까운 학교' ⑤ 평가에 드는 시험은 셈으로(넣고 빼는 칸 없음, 과정 밖 학생만 본 시험은 어디에도 없음).
// 자료는 모두 가상(날짜는 돌리는 날에 맞춤). 과정의 시험은 모의고사만 만들고 학기에 손으로 잇지 않는다 — 저절로 드는지 보려고.
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { sql } from "./click_audit_seed";
import { API, SIGN, WEB } from "./urls";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const PR = 931, LOAD = { timeout: 20_000 };
const NAME = "평가 기록 대시보드";
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 반마다 학생(수학 · 과학 원점수 50 만점). 가1반 7명 = 하위 5명 규칙, 가2반 6명 = 두 명만 1지망, 가3반 4명 = 아무도 안 넣음 */
const KIDS: Record<string, [string, number, number][]> = {
  "가1반": [["가상하늘", 48, 47], ["가상바다", 45, 40], ["가상구름", 41, 44], ["가상나무", 38, 36], ["가상노을", 33, 37], ["가상이슬", 30, 28], ["가상새벽", 24, 26]],
  "가2반": [["가상은하", 47, 45], ["가상별빛", 43, 42], ["가상햇살", 39, 41], ["가상단비", 36, 33], ["가상여울", 31, 30], ["가상마루", 22, 25]],
  "가3반": [["가상산들", 44, 39], ["가상보라", 40, 35], ["가상초롱", 34, 32], ["가상아침", 27, 29]],
};
const ALL = Object.values(KIDS).flat();
const HOPE = ["가상은하", "가상단비"]; // 가2반에서 1지망을 넣은 학생
const MISS = "가상여울"; // 3회에서 과학을 안 본 학생(한 명)

async function open(page: Page, path: string, width = 1707): Promise<void> {
  await prepare(page);
  await page.setViewportSize({ width, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}
const ev = (page: Page) => page.locator("table.ev");
/** 반별 성적 표 → 학생 이름: { 머리글: 글 } (화면 차례 그대로) */
async function table(page: Page): Promise<[string, Record<string, string>][]> {
  await expect(ev(page).locator("tbody tr").first()).toBeVisible(LOAD);
  const raw = await ev(page).evaluate((t) => ({ h: [...t.querySelectorAll("thead th")].map((x) => (x.textContent ?? "").replace(/[▲▼]/g, "").trim()), r: [...t.querySelectorAll("tbody tr")].map((x) => [...x.querySelectorAll("td")].map((y) => (y.textContent ?? "").replace(/\s+/g, " ").trim())) }));
  return raw.r.map((c) => [ALL.find(([n]) => c[raw.h.indexOf("이름")].startsWith(n))![0], Object.fromEntries(raw.h.map((h, i) => [h, c[i]]))]);
}

/** 1280 에서 표가 상자 안 · 이름이 한 글자씩 꺾이지 않음. 글자 사이 .09em = GitHub 처럼 글꼴이 넓은 컴퓨터 흉내.
 *  표 맞춤은 폭이 바뀐 다음 프레임에 돌므로 맞춘 뒤의 넘침(px)을 잰다 — 끝내 넘치면 실패 */
async function fits(page: Page, name: string): Promise<void> {
  const over = () => ev(page).evaluate((t) => Math.max(0, t.scrollWidth - t.parentElement!.clientWidth - 1));
  const tall = () => ev(page).locator("tbody td.l b").evaluateAll((L) => L.filter((e) => e.getBoundingClientRect().height > 30).map((e) => e.textContent));
  // 폭을 바꾸면 그 폭으로 맞춤이 끝날 때까지 기다린다 — 1707 을 거치자마자 1280 으로 줄이면 상자 폭이 그대로라 다시 맞추지 않아 앞 글꼴로 맞춘 표를 잰다
  const done = (w: number) => expect.poll(() => ev(page).evaluate((t) => { const b = t.parentElement!; return innerWidth + " " + (b.dataset.fitW === String(b.clientWidth)); }), `${name} ${w}: 표 맞춤 끝`).toBe(`${w} true`);
  for (const gap of ["", ".09em"]) {
    const at = `${name} 1280${gap && " · 넓은 글꼴"}`;
    await page.setViewportSize({ width: 1707, height: 897 });
    await done(1707);
    await ev(page).evaluate((t, x) => { t.style.letterSpacing = x; }, gap);
    await page.setViewportSize({ width: 1280, height: 800 });
    await done(1280);
    await expect.poll(over, `${at}: 넘친 px`).toBe(0);
    await expect.poll(tall, `${at}: 꺾인 이름`).toEqual([]);
    if (gap) await page.screenshot({ path: `test-results/shots/eval_board/${name}_1280_넓은글꼴.png` });
  }
  await ev(page).evaluate((t) => { t.style.letterSpacing = ""; });
  await page.setViewportSize({ width: 1707, height: 897 });
}

/** 다시 받는 동안은 화면이 흐리다 — 다 받은 뒤에 찍는다 */
async function snap(page: Page, name: string, width?: 1707 | 1280): Promise<void> {
  await expect(page.locator("main.main[data-net=load]")).toHaveCount(0, LOAD);
  await expect(page.getByRole("progressbar")).toHaveCount(0, LOAD);
  await page.waitForTimeout(300);
  await prShot(page, PR, name, width);
}

test("준비: 과정(학년도만 정함) · 반 셋에 학생 17명 · 모의고사 세 회 · 과정 밖 학생만 본 시험 · 아직 아무도 안 본 시험 · 두 명만 1지망", async ({ request }) => {
  test.setTimeout(180_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock', 'students')`);
  const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  await call(request, "classSetup", { kind: "course", name: "가상 과정" });
  const course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "setupCell", { kind: "course", id: course, field: "school_year", value: 2031, from: null });
  await call(request, "classSetup", { kind: "term", course_id: course, name: "가상 이번학기", starts_on: plus(-60), ends_on: plus(30) });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) await call(request, "classSetup", { kind: "subject", course_id: course, name, category });
  for (const name of Object.keys(KIDS)) await call(request, "classSetup", { kind: "class", course_id: course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.cls = Object.fromEntries((m.classes as J[]).map((c) => [c.name, c.id])); S.sid = {};
  await call(request, "sessionSave", { term_id: S.term, on_date: plus(-50), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: Object.values(S.cls).flatMap((class_id) => (m.subjects as J[]).slice(0, 1).map((s) => ({ class_id, subject_id: s.id, staff_id: null }))) });
  for (const [c, L] of Object.entries(KIDS)) for (const [name] of L) S.sid[name] = (await call(request, "studentSave", { name })).id;
  await call(request, "rosterAdd", { course_id: course, student_ids: Object.values(S.sid) });
  for (const r of (await call(request, "rosterList", { course_id: course })).rows as J[]) await call(request, "rosterSave", { course_id: course, student_id: r.student_id, ver: r.ver, class_id: S.cls[Object.keys(KIDS).find((c) => KIDS[c].some(([n]) => S.sid[n] === r.student_id))!] });
  const mock = (round: number, d: number, rows: J[]) => seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2031, round, date: plus(d), mathMax: 50, sciMax: 50, rows: rows as never, link: false,
    cutoffs: [{ name: "서울, 경기, KSA", math: 96, sci: 62 }, { name: "인천, 대구", math: 82, sci: 54 }] });
  for (const [i, d] of [-45, -30, -15].entries()) await mock(i + 1, d, ALL.map(([n, a, b], j) => ({ student_id: S.sid[n], m: a - ((i + j) % 3), s: n === MISS && i === 2 ? null : b - ((i * 2 + j) % 3) })));
  const out = (await call(request, "studentSave", { name: "가상과정밖" })).id;
  await mock(4, -8, [{ student_id: out, m: 40, s: 40 }]);
  await mock(5, 10, []);
  for (const n of HOPE) await call(request, "hopeSave", { term_id: S.term, student_id: S.sid[n], field: "hope1", value: "서울과학고", from: "" });
});

test("이름: 왼쪽 메뉴와 화면 제목이 '평가 기록 대시보드' · 1280 에서도 왼쪽 글이 한 줄", async ({ page }) => {
  await open(page, `dash/${S.cls["가1반"]}`);
  const side = page.getByRole("navigation", { name: "실전특강 화면" }), link = side.getByRole("link", { name: /^평가 기록 대시보드/ });
  await expect(page.getByRole("heading", { level: 1, name: NAME, exact: true })).toBeVisible(LOAD);
  await expect(ev(page)).toBeVisible(LOAD);
  await snap(page, "eval-menu-title");
  const h = (l: typeof link) => l.evaluate((e) => Math.round(e.getBoundingClientRect().height));
  const badge = link.locator("small");
  await expect(badge).toHaveText(/^할 일 \d+$/, LOAD);
  // 줄 끝 표시까지의 여유(px, 0 보다 작으면 이름과 겹치거나 줄 밖으로 나감) — '할 일' 수는 두 자리 · 세 자리로 바꿔 잰다(자료는 그대로, 보이는 글만)
  const room = () => link.evaluate((e) => { const r = (q: string) => e.querySelector(q)!.getBoundingClientRect(); return Math.floor(Math.min(r("small").left - r(".tx").right, e.getBoundingClientRect().right - r("small").right)); });
  for (const width of [1707, 1280] as const) for (const n of [12, 123]) {
    const at = `${width} · 할 일 ${n}`;
    await page.setViewportSize({ width, height: 897 });
    await badge.evaluate((e, x) => { e.textContent = `할 일 ${x}`; }, n);
    expect(await h(link), `${at}: 다른 줄과 같은 높이(두 줄로 꺾이지 않음)`).toBe(await h(side.getByRole("link", { name: "학생 리포트", exact: true })));
    expect(await room(), `${at}: 이름 · 표시 · 줄 끝 사이`).toBeGreaterThanOrEqual(2);
    await prShot(page, PR, `eval-menu-todo${n}${width === 1280 ? "-1280" : ""}`, width);
  }
});

test("반 '전체': 맨 앞 · 보이는 반의 학생 모두 · 반 칸 · 전체 석차와 반 석차 = 총점으로 다시 센 것 · 위 카드 = 표의 학생 · 새로 고침 · 엑셀", async ({ page }) => {
  await open(page, `dash/${S.cls["가1반"]}`);
  const sel = page.locator(".head .cond").getByLabel("반", { exact: true });
  await expect(sel.locator("option")).toHaveText(["전체", "가1반", "가2반", "가3반"], LOAD);
  await sel.selectOption({ label: "전체" });
  await expect(page).toHaveURL(/\/dash\/all$/);
  await expect(ev(page).locator("tbody tr")).toHaveCount(ALL.length, LOAD);
  const T = await table(page), fin = (n: string) => Number(T.find(([x]) => x === n)![1]["총점"]);
  expect(Object.keys(T[0][1]).slice(0, 5)).toEqual(["전체 석차", "반", "반 석차", "이름", "학교"]);
  for (const [n, c] of T) {
    const mine = Object.keys(KIDS).find((k) => KIDS[k].some(([x]) => x === n))!, up = (L: string[]) => 1 + L.filter((x) => fin(x) > fin(n)).length;
    expect([c["반"], c["전체 석차"], c["반 석차"]], n).toEqual([mine, String(up(ALL.map(([x]) => x))), String(up(KIDS[mine].map(([x]) => x)))]);
  }
  await expect(page.locator(".kpi").first()).toContainText(`전체 인원${ALL.length}명`);
  const mean = T.reduce((a, [, c]) => a + Number(c["총점"]), 0) / T.length;
  expect(Math.abs(Number(await page.locator(".kpi", { hasText: "총점 평균" }).locator(".v").innerText()) - mean)).toBeLessThan(0.11);
  await expect(page.locator(".kpi", { hasText: "1지망 합격선을 넘은 학생" })).toContainText(/1지망 넣은 2명 가운데 · 10점 안쪽으로 모자란 학생 \d+명 · 지망 없음 15명/);
  // 모의고사 평균 칸은 점수만, 안 본 과목 표시는 바로 뒤 제 칸에(한 칸에 한 가지)
  const H = Object.keys(T[0][1]), mk = H.findIndex((h) => h.startsWith("최근 모의고사"));
  expect(H.slice(mk, mk + 3)).toEqual(["최근 모의고사 3번 평균(200점)", "안 본 과목", "총점"]);
  for (const [n, c] of T) { expect(c[H[mk]], n).toMatch(/^\d+\.\d$/); expect(c["안 본 과목"], n).toBe(n === MISS ? "있음" : "-"); }
  await expect(ev(page).locator("tbody tr", { hasText: MISS }).getByText("있음", { exact: true })).toHaveAttribute("title", /^3회\(물리 안 봄\) — /);
  await snap(page, "roster-all");
  await snap(page, "roster-all-1280", 1280);
  await fits(page, "전체");
  const by = (h: string) => ev(page).locator("thead th", { hasText: h }).click();
  await by("안 본 과목");
  expect((await table(page))[0][0], "안 본 과목으로 정렬: 그런 학생이 먼저").toBe(MISS);
  await snap(page, "roster-missed");
  await snap(page, "roster-missed-1280", 1280);
  await page.setViewportSize({ width: 1707, height: 897 });
  await by("전체 석차");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기", exact: true }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^실전특강_평가_전체_\d{8}\.xlsx$/);
  const xl = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows as unknown[][];
  // 엑셀 칸은 화면과 따로 정해 둔 그대로: 안 본 과목 칸은 없고 모의고사 평균은 숫자만
  expect(xl[0]).toEqual(["전체 석차", "반", "반 석차", "이름", "학교", "대수", "수학 평균", "물리", "과학 평균", "오답노트 미흡", "이론노트 미흡", "최근 모의고사 3번 평균(200점)", "총점", "1지망", "1지망 판단(지망 없으면 가까운 학교)", "합격선과 차이", "수학 차이(수학만 모자랄 때)", "관리 대상", "경보 건수"]);
  expect(xl.slice(1).map((r) => [String(r[0]), r[1], String(r[2])]), "화면과 같은 석차 · 같은 차례").toEqual(T.map(([, c]) => [c["전체 석차"], c["반"], c["반 석차"]]));
  expect(xl.slice(1).filter((r) => r.at(-6) === "지망 없음")).toHaveLength(15);
  // 학생 상세 옆 창: 반 석차와 전체 석차를 같이
  await ev(page).locator("tbody tr", { hasText: "가상은하" }).locator('[data-act="detail"]').click();
  await expect(page.locator("dialog.ev-sheet .dh")).toContainText(/가2반 · 반 1위 \/ 6명 · 전체 \d+위 \/ 17명/);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(sel).toHaveValue("all", LOAD);
  await expect(ev(page).locator("tbody tr")).toHaveCount(ALL.length, LOAD);
});

test("지망 없음: 아무도 안 넣은 반 = 카드 값 자리에 '지망 없음 4명' · 칸에 가까운 학교와 차이 / 두 명만 넣은 반 = 넣은 2명 가운데 · 정렬하면 빈 값은 아래", async ({ page }) => {
  await open(page, `dash/${S.cls["가3반"]}`);
  const card = page.locator(".kpi", { hasText: "1지망 합격선을 넘은 학생" }), gapRe = /^(0\.0|[+−-]\d+(\.\d+)?|\d.* (모자람|넘음))$/;
  /** 1지망이 없는 학생의 세 칸: 지망 없음 · 가까운 학교 · 차이(칸마다 한 가지) */
  const noHope3 = (c: Record<string, string>, n: string) => { expect(c["1지망"], n).toBe("지망 없음"); expect(c["1지망 판단"], n).toMatch(/^\S+(학교|과학고)\S*$/); expect(c["합격선과 차이"], n).toMatch(gapRe); };
  await expect(card.locator(".v")).toHaveText("지망 없음 4명", LOAD);
  for (const [n, c] of await table(page)) {
    noHope3(c, n);
    const avg = parseFloat(Object.entries(c).find(([h]) => h.startsWith("최근 모의고사"))![1]), hi = avg - 158, lo = avg - 136; // 합격선 둘(158 · 136) 가운데 차이가 작은 쪽
    expect(c["1지망 판단"], `${n} 평균 ${avg}`).toContain(Math.abs(hi) < Math.abs(lo) ? "서울과학고" : "인천과학예술");
  }
  await snap(page, "roster-no-hope");
  await snap(page, "roster-no-hope-1280", 1280);
  await fits(page, "반하나");
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls["가2반"]}`);
  await expect(card).toContainText(/1지망 넣은 2명 가운데 · 10점 안쪽으로 모자란 학생 \d명 · 지망 없음 4명/, LOAD);
  for (const [n, c] of await table(page)) if (HOPE.includes(n)) { expect(c["1지망"], n).toBe("서울과학고"); expect(c["1지망 판단"], n).toMatch(/^(안전|근접|소신|도전)$/); expect(c["합격선과 차이"], n).toMatch(gapRe); } else noHope3(c, n);
  await snap(page, "roster-some-hope");
  await snap(page, "roster-some-hope-1280", 1280);
  const th = ev(page).locator("thead th", { hasText: "1지망 판단" });
  for (const mark of ["▼", "▲"]) {
    await th.click();
    await expect(th.locator(".sort-ar")).toHaveText(mark);
    expect((await table(page)).slice(0, 2).map(([n]) => n).sort(), `${mark}: 1지망을 넣은 학생이 먼저`).toEqual([...HOPE].sort());
  }
});

test("관리 대상: 볼 때 고르기 없음 · 반마다 반 하위 5 = 반별 성적에서 총점이 가장 낮은 5명(5명 이하 반은 반 평균 아래만)", async ({ page }) => {
  await open(page, "dash/all");
  const T = await table(page), want: Record<string, string[]> = {};
  for (const [c, L] of Object.entries(KIDS)) {
    const mine = T.filter(([n]) => L.some(([x]) => x === n)).map(([n, r]) => ({ n, f: Number(r["총점"]) })).sort((a, b) => a.f - b.f), avg = mine.reduce((a, x) => a + x.f, 0) / mine.length;
    want[c] = (mine.length > 5 ? mine.slice(0, 5) : mine.filter((x) => x.f < avg)).map((x) => x.n).sort();
    expect(T.filter(([n, r]) => L.some(([x]) => x === n) && /^반(에서 아래 5명| 평균보다 낮음)$/.test(r["관리 대상"])).map(([n]) => n).sort(), `${c}: 반별 성적의 '관리 대상' 칸`).toEqual(want[c]);
  }
  await page.locator(".head .cond").getByRole("tab", { name: "관리 대상" }).click();
  await expect(page.getByRole("heading", { level: 1, name: NAME, exact: true })).toBeVisible();
  await expect(page.locator(".head .cond").getByLabel("볼 때", { exact: true })).toHaveCount(0);
  await page.goto(`/#/weiz/class/${S.term}/care/class/all?f=all`);
  const low = page.locator('table.fu tbody tr[data-kind="low5"]');
  await expect(low).toHaveCount(Object.values(want).flat().length, LOAD);
  const got = await low.evaluateAll((L) => L.map((r) => (r as HTMLElement).innerText));
  for (const [c, L] of Object.entries(want)) expect(ALL.map(([n]) => n).filter((n) => got.some((t) => t.includes(n) && t.includes(c))).sort(), c).toEqual(L);
  await snap(page, "care-low-five");
  await snap(page, "care-low-five-1280", 1280);
});

test("설정의 모의고사 표: 넣고 빼는 칸 없음 · 과정 학생이 본 세 회가 저절로 평가에 · 아직 아무도 안 본 시험은 까닭 · 과정 밖 학생만 본 시험은 표에도 리포트 만들기에도 없음", async ({ page }) => {
  await open(page, "rules");
  const t = page.getByRole("table", { name: "평가에 드는 모의고사 표" }), rows = t.locator("tbody tr");
  await expect(rows.locator("td:first-child")).toHaveText(["2031학년도 1회", "2031학년도 2회", "2031학년도 3회", "2031학년도 5회"], LOAD);
  await expect(rows.locator("td:nth-child(6)")).toHaveText(["1회", "2회", "3회", "점수를 넣으면 들어갑니다"]);
  await expect(t.getByRole("checkbox")).toHaveCount(0);
  for (const [name, width, height] of [["setup-mocks", 1707, 897], ["setup-mocks-1280", 1280, 800]] as const) {
    await page.setViewportSize({ width, height });
    await t.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await snap(page, name, width);
  }
  await page.goto(`/#/weiz/class/${S.term}/report`);
  await page.getByRole("button", { name: "리포트 만들기" }).click();
  const d = page.getByRole("dialog", { name: "리포트 만들기" });
  await expect(d.getByRole("checkbox", { name: /회 넣기$/ })).toHaveCount(3, LOAD);
  await expect(d).not.toContainText("가상 모의 4회");
});

test("학생 화면 [실전특강] 탭: 대시보드와 같은 총점 글 · 한 회를 뺀 학생은 '최근 모의고사 2번 평균'", async ({ page, request }) => {
  const id = S.sid["가상새벽"], r = ((await call(request, "evalRounds", { term_id: S.term })).rounds as J[])[0];
  await call(request, "mockSkipSave", { term_id: S.term, mock_id: r.id, student_id: id, skip: true });
  await open(page, `dash/${S.cls["가1반"]}`);
  const mine = (await table(page)).find(([n]) => n === "가상새벽")![1];
  await page.goto(`/#/weiz/students/${id}/class`);
  const k = page.getByTestId("stu-course").locator(".kpi", { hasText: "총점" });
  await expect(k.locator(".v")).toHaveText(mine["총점"], LOAD);
  await expect(k).toContainText("최근 모의고사 2번 평균");
});
