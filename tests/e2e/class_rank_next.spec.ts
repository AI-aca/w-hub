// 실전특강 합친 석차 · 새 학기 반 나누기(총괄 묶음 라, 12-25): 설정에서 석차 묶음 · 정원 → 평가 › 합친 석차(서버 셈과 같은 값 · 같은 점수 = 같은 석차) →
// 학생·반편성 › 새 학기 반 나누기(고르기 · 끌어 놓기 · 정원 넘침 · 저장 · 다른 분이 먼저 저장 · 고친 채 옮기기 · 시작일 전 잠금 · 적용) · 권한.
// 자료는 모두 가상(날짜는 돌리는 날에 맞춤). 사진은 SHOTS_DIR 아래 class_rank_next/(왼쪽 위에 번호).
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_rank_next`;
const LOAD = { timeout: 20_000 }, PR = 978;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
/** 사진: 1707 x 897(width 로 다른 너비도), 왼쪽 위 번호. 위 띠(작업공간 · 계정 이름)는 가린다. 번호는 열린 창 위에도 보이게 창 안에도 붙인다 */
async function shot(page: Page, no: number, name: string, width = 1707): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width, height: 897 });
  const tag = `content:"${no}";position:fixed;left:8px;top:8px;z-index:99999;background:#c00;color:#fff;font:700 22px/34px sans-serif;width:34px;text-align:center;border-radius:17px`;
  await page.addStyleTag({ content: `.top .ws-switch,.top .chip.wsname{visibility:hidden}.paper-org{visibility:hidden}body::after{${tag}}` });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${String(no).padStart(2, "0")}_${name}${width === 1707 ? "" : `_${width}`}.png` });
  if (width !== 1707) await page.setViewportSize({ width: 1707, height: 897 });
}
async function enter(page: Page, email: string, name: string, path: string): Promise<void> {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, email, name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/${path}`);
}
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const dlg = (page: Page) => page.locator("dialog[open]").last();
const NAMES = ["가상학생가", "가상학생나", "가상학생다", "가상학생라", "가상학생마", "가상학생바"];
const row = (page: Page, i: number) => page.locator(`table[aria-label="새 학기 반 나누기 명단"] tr[data-sid="${S.ids[i]}"]`);
const pick = (page: Page, i: number) => row(page, i).getByLabel(`${NAMES[i]} 새 학기 반`);
const box = (page: Page, name: string) => page.locator("[data-next-cls]").filter({ has: page.locator("b", { hasText: name }) });
const plans = async (rq: APIRequestContext, next: number): Promise<J[]> => (await call(rq, "classBoard", { term_id: S.t1, view: "next", next_term_id: next })).rows;

test("준비: 반 셋에 가상 학생 여섯(둘은 같은 점수) · 다음 학기(아직 시작 전) · 다른 과정의 오늘 시작한 학기", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'students')`);
  S.owner = await token(request, "owner@test.kr");
  await call(request, "userSave", { email: "rn1@test.kr", name: "가상보기샘", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "editor" }, { workspace_id: "weiz", area: "scores_weekly", role: "viewer" }] });
  await call(request, "userSave", { email: "rn2@test.kr", name: "가상수업샘", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "viewer" }] });
  for (const name of ["가상 기본과정", "가상 심화과정"]) await call(request, "classSetup", { kind: "course", name });
  const cs = (await call(request, "classMeta")).courses, c1 = cs.find((x: J) => x.name === "가상 기본과정").id, c2 = cs.find((x: J) => x.name === "가상 심화과정").id;
  await call(request, "classSetup", { kind: "term", course_id: c1, name: "가상 이번학기", starts_on: plus(-40), ends_on: plus(20) });
  await call(request, "classSetup", { kind: "term", course_id: c1, name: "가상 다음학기", starts_on: plus(30), ends_on: plus(90) });
  await call(request, "classSetup", { kind: "term", course_id: c2, name: "가상 심화학기", starts_on: today, ends_on: plus(60) });
  await call(request, "classSetup", { kind: "subject", course_id: c1, name: "대수", category: "수학" });
  for (const name of ["가1반", "가2반", "가3반"]) await call(request, "classSetup", { kind: "class", course_id: c1, name });
  await call(request, "classSetup", { kind: "class", course_id: c2, name: "심화1반", cap: 1 });
  const m = await call(request, "classMeta"), term = (n: string) => m.terms.find((x: J) => x.name === n).id, k = (n: string) => m.classes.find((x: J) => x.name === n).id;
  Object.assign(S, { c1, c2, t1: term("가상 이번학기"), t2: term("가상 다음학기"), t3: term("가상 심화학기"), k1: k("가1반"), k2: k("가2반"), k3: k("가3반"), kx: k("심화1반") });
  const subject_id = m.subjects[0].id;
  const d = await call(request, "sessionSave", { term_id: S.t1, on_date: plus(-10), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [S.k1, S.k2, S.k3].map((class_id) => ({ class_id, subject_id, staff_id: null })) });
  S.ids = [];
  for (const [i, name] of NAMES.entries()) {
    const s = await call(request, "studentSave", { name });
    await call(request, "rosterAdd", { course_id: c1, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: c1 })).rows.find((x: J) => x.student_id === s.id), class_id = [S.k1, S.k2, S.k3][i >> 1];
    await call(request, "rosterSave", { course_id: c1, student_id: s.id, ver: r.ver, class_id });
    await call(request, "recordSave", { session_id: d.sessions[0].id, class_id, student_id: s.id, field: "test", value: [70, 90, 90, 50, 80, 60][i] });
    S.ids.push(s.id);
  }
});

test("석차 묶음이 없으면 반마다 · 설정에서 석차 묶음과 정원을 넣으면 두 반이 한 석차로", async ({ page, request }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.t1}/rank`);
  await expect(page.getByTestId("rank-none")).toBeVisible(LOAD);
  await expect(page.locator('table[aria-label="가1반 석차"] tbody tr')).toHaveCount(2);
  await shot(page, 1, "합친석차_묶음없음");
  await page.goto(`/#/weiz/class/${S.t1}/setup`);
  for (const [name, cap] of [["가1반", "1"], ["가2반", ""]]) {
    await page.locator("tr").filter({ hasText: name }).getByRole("button", { name: /고치기/ }).click();
    await dlg(page).getByLabel(/^정원/).fill(cap);
    const g = dlg(page).getByLabel("같이 석차 낼 반", { exact: true });
    if (name === "가1반") { // 처음에는 묶음이 없어 '새로 만들기'로 이름을 쓰고, 둘째 반은 있는 묶음에서 고른다(다시 쓰지 않음)
      await expect(g.locator("option")).toHaveText(["없음(이 반만)", "새로 만들기"]);
      await g.selectOption({ label: "새로 만들기" });
      await dlg(page).getByLabel("새 이름").fill("가묶음");
      await shot(page, 2, "반고치기_새묶음");
    } else {
      await g.selectOption({ label: "가묶음" });
      await expect(dlg(page).getByLabel("새 이름")).toHaveCount(0);
      await shot(page, 9, "반고치기_있는묶음_고르기");
    }
    await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  }
  const k = (await call(request, "classMeta")).classes;
  expect(["가1반", "가2반", "가3반"].map((n) => { const x = k.find((y: J) => y.name === n); return [x.cap, x.rank_grp]; })).toEqual([[1, "가묶음"], [null, "가묶음"], [20, ""]]);
  await page.goto(`/#/weiz/class/${S.t1}/rank`);
  const T = page.locator('table[aria-label="여러 반 석차"] tbody tr');
  await expect(T).toHaveCount(4, LOAD);
  await expect(page.getByTestId("rank-none")).toHaveCount(0);
  const want = (await call(request, "evalResult", { term_id: S.t1, view: "group", rank_grp: "가묶음" })).rows;
  expect(want.map((r: J) => r.rank)).toEqual([1, 1, 3, 4]); // 같은 점수 둘은 같은 석차
  const cells = await T.evaluateAll((trs) => trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((c) => c.textContent!.trim())));
  expect(cells.map((c) => [c[0], c[1], c[7]])).toEqual(want.map((r: J) => [String(r.rank), r.student.name, r.final.toFixed(1)]));
  await shot(page, 3, "합친석차_두반");
  await page.getByLabel("같이 석차 낼 반").selectOption({ label: "가3반 (이 반만)" });
  await expect(page.locator('table[aria-label="가3반 석차"] tbody tr')).toHaveCount(2, LOAD); // 한 반만 고르면 표 이름도 그 반
});

test("새 학기 반 나누기: 고르기 · 끌어 놓기 · 정원 넘침 빨강 · 저장 · 시작일 전에는 적용 잠금 · 고친 채 옮기면 물음", async ({ page, request }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.t1}/roster`);
  await page.getByRole("tab", { name: "새 학기 반" }).click();
  await expect(row(page, 0)).toBeVisible(LOAD);
  await expect(page.getByLabel("다음 학기", { exact: true })).toHaveValue(String(S.t2)); // 같은 과정의 다음 학기가 기본
  await prPhoto(page, 965, "words-next"); await prPhoto(page, 965, "words-next-1280", 1280);
  // 석차 묶음이 둘(가묶음 · 가3반)이라 묶음 차례로 모이고 묶음 칸이 보인다
  expect(await page.locator('table[aria-label="새 학기 반 나누기 명단"] tbody tr').evaluateAll((trs) => trs.map((tr) => [...(tr as HTMLTableRowElement).cells].slice(0, 2).map((c) => c.textContent!.trim()))))
    .toEqual([["가묶음", "1"], ["가묶음", "1"], ["가묶음", "3"], ["가묶음", "4"], ["가3반", "1"], ["가3반", "2"]]);
  expect((await page.locator('table[aria-label="새 학기 반 나누기 명단"] thead th').allTextContents()).slice(0, 6), "학교는 이름 바로 오른쪽(원장님 12-29), 그다음 센터").toEqual(["같이 석차 낼 반", "석차", "학생", "학교", "센터", "새 학기 반"]);
  await expect(row(page, 0).locator("td").nth(5).locator("select"), "값 칸도 머리와 같은 차례").toHaveCount(1);
  await expect(page.getByTestId("next-count"), "몇 명 가운데인지").toHaveText("수강생 6명 모두 · 같이 석차 낼 반마다 석차순");
  const btns = await page.locator(".head .hrow button").allTextContents();
  expect(btns.map((t) => t.trim()).filter((t) => /^(임시 저장|새 학기에 넣기)$/.test(t))).toEqual(["임시 저장", "새 학기에 넣기"]);
  await expect(page.getByTestId("next-how")).toHaveText("임시 저장한 반은 [새 학기에 넣기]를 눌러야 다음 학기 명단에 들어갑니다(다음 학기 시작일부터)");
  await shot(page, 4, "새학기_처음");
  await shot(page, 4, "새학기_처음", 1280);
  await pick(page, 1).selectOption({ label: "가1반" });
  await row(page, 2).locator("td").first().dragTo(box(page, "가1반"));
  await expect(pick(page, 2)).toHaveValue(String(S.k1));
  await expect(box(page, "가1반")).toHaveAttribute("data-over", "1");
  await expect(box(page, "가1반")).toContainText("2명 / 정원 1 · 1명 넘음");
  await row(page, 5).getByLabel(`${NAMES[5]} 쉬면서 시작`).check();
  await expect(page.getByRole("button", { name: "새 학기에 넣기" })).toBeDisabled();
  await shot(page, 5, "새학기_정원넘침_저장전");
  await page.getByRole("tab", { name: "지금 반" }).click(); // 고친 채 옮기기 → 물음 → 머무르기
  await expect(dlg(page)).toContainText("저장하지 않은 새 학기 반 배정");
  await dlg(page).getByRole("button", { name: "머무르기" }).click();
  await page.getByRole("button", { name: "임시 저장 (3명)" }).click();
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled(LOAD);
  const by = new Map((await plans(request, S.t2)).map((r) => [r.student.id, [r.next_class, r.next_paused]]));
  expect(S.ids.map((id: string) => by.get(id))).toEqual([[null, false], [S.k1, false], [S.k1, false], [null, false], [null, false], [null, true]]);
  await page.getByRole("button", { name: "새 학기에 넣기" }).click();
  await expect(dlg(page).getByTestId("next-wait")).toContainText(plus(30));
  await expect(dlg(page).getByRole("button", { name: "적용", exact: true })).toBeDisabled();
  // 예정이 없는 학생 셋: 같은 과정이라 적용하면 다음 학기에서 빠짐 — 이름은 펼치지 않아도 보임
  await expect(dlg(page).getByTestId("next-sum")).toContainText("빠짐 3명");
  const drop = dlg(page).getByTestId("next-drop");
  await expect(drop).toContainText("가상 다음학기 반 예정이 없는 학생 3명 — 가상 다음학기에서 빠집니다(가상 이번학기 기록 · 평가 · 리포트는 그대로 남습니다)");
  await expect(drop).toContainText("잘못 빠진 학생이 있으면 닫고 반을 넣으세요.");
  await expect(drop.locator(".chip")).toHaveText([`${NAMES[0]} · 가1반`, `${NAMES[3]} · 가2반`, `${NAMES[4]} · 가3반`]);
  for (const id of ["next-out", "next-keep"]) await expect(dlg(page).getByTestId(id)).toHaveCount(0);
  await shot(page, 6, "적용창_시작일전");
});

test("다른 분이 먼저 저장하면 내 고침은 남고 누구인지 알림 · 다시 저장하면 들어감", async ({ page, request }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.t1}/roster/next/${S.t2}`);
  await pick(page, 3).selectOption({ label: "가2반" }, LOAD);
  const b = await call(request, "classBoard", { term_id: S.t1, view: "next", next_term_id: S.t2 });
  await call(request, "nextPlace", { term_id: S.t1, next_term_id: S.t2, from: b.from, rows: [{ student_id: S.ids[3], class_id: S.k3 }, { student_id: S.ids[4], class_id: S.k3 }] });
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click();
  await expect(page.getByTestId("next-late")).toContainText(`${NAMES[3]}(다른 분: 가3반)`, LOAD);
  await expect(pick(page, 3)).toHaveValue(String(S.k2));
  await expect(pick(page, 4)).toHaveValue(String(S.k3));
  await shot(page, 7, "다른분이_먼저저장");
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click();
  await expect(page.getByTestId("next-late")).toHaveCount(0, LOAD);
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled(LOAD);
  const by = new Map((await plans(request, S.t2)).map((r) => [r.student.id, r.next_class]));
  expect([by.get(S.ids[3]), by.get(S.ids[4])]).toEqual([S.k2, S.k3]);
});

test("다른 과정의 이미 시작한 학기: 적용하면 수강 등록이 만들어지고 다시 열면 바뀌는 학생이 없음", async ({ page, request }) => {
  await enter(page, "owner@test.kr", "원장", `class/${S.t1}/roster/next/${S.t2}`);
  await page.getByLabel("다음 학기", { exact: true }).selectOption({ label: "가상 심화과정 · 가상 심화학기" }, LOAD);
  await pick(page, 1).selectOption({ label: "심화1반" }, LOAD);
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click();
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled(LOAD);
  await page.getByRole("button", { name: "새 학기에 넣기" }).click();
  await expect(dlg(page).getByTestId("next-sum")).toContainText("새로 등록 1명", LOAD);
  // 다른 과정이라 예정이 없는 다섯은 알리기만 하고 바꾸는 것이 없음
  const out = dlg(page).getByTestId("next-out");
  await expect(out).toContainText("가상 심화과정 · 가상 심화학기 반 예정이 없는 학생 5명 — 가상 심화과정 · 가상 심화학기에 나오지 않습니다(지금 과정에서 바뀌는 것은 없습니다)");
  await expect(out.locator(".chip")).toHaveText(NAMES.filter((_, i) => i !== 1));
  await expect(dlg(page).getByTestId("next-drop")).toHaveCount(0);
  await shot(page, 8, "적용창_바뀌는학생");
  // 창을 연 뒤 다른 분이 예정을 바꾸면 적용하지 않고 새 미리 보기(할 일 65번의 같은 꼴) — 다시 되돌려 놓으면 또 묻고, 그대로면 적용된다
  const other = async (class_id: number | null) => { const b = await call(request, "classBoard", { term_id: S.t1, view: "next", next_term_id: S.t3 }); await call(request, "nextPlace", { term_id: S.t1, next_term_id: S.t3, from: b.from, rows: [{ student_id: S.ids[2], class_id }] }); };
  const stale = dlg(page).getByTestId("next-stale"), go = dlg(page).getByRole("button", { name: "적용", exact: true });
  await expect(stale).toHaveCount(0);
  await other(S.kx);
  await go.click();
  await expect(stale).toHaveText("미리 본 뒤에 반 예정이나 지금 반이 달라져 적용하지 않았습니다. 아래는 지금 값으로 다시 만든 미리 보기입니다. 확인하고 다시 적용하세요.", LOAD);
  await expect(stale).toBeInViewport();
  await expect(dlg(page).getByTestId("next-sum")).toContainText("새로 등록 2명");
  await expect(dlg(page).getByRole("table", { name: "적용하면 바뀌는 것" }).locator("tbody tr")).toHaveCount(2);
  expect((await call(request, "rosterList", { course_id: S.c2 })).rows, "아무도 들어가지 않음").toHaveLength(0);
  await shot(page, 10, "적용창_그사이바뀜"); await shot(page, 10, "적용창_그사이바뀜", 1280);
  await other(null);
  await go.click();
  await expect(dlg(page).getByTestId("next-sum")).toContainText("새로 등록 1명", LOAD);
  expect((await call(request, "rosterList", { course_id: S.c2 })).rows).toHaveLength(0);
  await dlg(page).getByRole("button", { name: "적용", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await expect(page.locator("#toasts")).toContainText("새로 등록 1명 · 반 바꿈 0명 · 휴회 0명)");
  const rows = (await call(request, "rosterList", { course_id: S.c2 })).rows;
  expect(rows.map((r: J) => [r.student_id, r.class_id, r.status])).toEqual([[S.ids[1], S.kx, "active"]]);
  await page.getByRole("button", { name: "새 학기에 넣기" }).click();
  await expect(dlg(page)).toContainText("바뀌는 학생이 없습니다", LOAD);
});

test("권한: 수업 입력 · 성적 열람은 보기만 · 성적 열람이 없으면 보기 칸이 없고 주소로 열면 안내", async ({ browser }) => {
  const a = await browser.newPage();
  await enter(a, "rn1@test.kr", "가상보기샘", `class/${S.t1}/roster/next/${S.t2}`);
  await expect(pick(a, 0)).toBeDisabled(LOAD);
  await expect(a.getByRole("button", { name: "새 학기에 넣기" })).toHaveCount(0);
  await expect(a.locator("main")).toContainText("보기 전용입니다");
  await a.close();
  const b = await browser.newPage();
  await enter(b, "rn2@test.kr", "가상수업샘", `class/${S.t1}/roster`);
  await expect(b.locator('[aria-label="학생·반편성 표"]')).toBeVisible(LOAD);
  await expect(b.getByRole("tab", { name: "새 학기 반" })).toHaveCount(0);
  await b.goto(`/#/weiz/class/${S.t1}/roster/next`);
  await expect(b.getByTestId("denied")).toBeVisible(LOAD);
  await b.close();
});

test("뒤에 시작하는 학기가 없으면 아무것도 고르지 않고 적용은 꺼짐 · 지난 학기를 직접 골라도 저장 · 적용 못 함 · 있으면 전처럼", async ({ page, request }) => {
  // 가장 늦게 시작하는 '가상 다음학기'에서 보면 나머지는 모두 앞 학기다
  await enter(page, "owner@test.kr", "원장", `class/${S.t2}/roster/next`);
  const sel = page.getByLabel("다음 학기", { exact: true }), apply = page.getByRole("button", { name: "새 학기에 넣기" });
  await expect(page.getByTestId("next-none")).toContainText("다음 학기를 먼저 만드세요", LOAD);
  await expect(sel.locator("option:checked")).toHaveText("고르지 않음");
  await expect(apply).toBeDisabled();
  await shot(page, 10, "다음학기_없음");
  await sel.selectOption(String(S.t1));
  await expect(page.getByTestId("next-past")).toContainText(plus(-40), LOAD);
  await expect(apply).toBeDisabled();
  await expect(page.getByRole("button", { name: /^임시 저장/ })).toHaveCount(0);
  await expect(pick(page, 0)).toBeDisabled();
  await shot(page, 11, "지난학기_직접_고름");
  await page.goBack();
  await expect(page.getByTestId("next-none")).toBeVisible(LOAD);
  await expect(sel.locator("option:checked")).toHaveText("고르지 않음");
  const res = await (await request.post(API, { headers: { origin: WEB }, data: { action: "nextPlace", token: S.owner, ws: "weiz", term_id: S.t2, next_term_id: S.t1, from: "x", rows: [{ student_id: S.ids[0], class_id: S.k1 }] } })).json();
  expect(res.code).toBe("not_next");
  await page.goto(`/#/weiz/class/${S.t1}/roster/next`);
  await expect(sel).toHaveValue(String(S.t2), LOAD);
  await expect(apply).toBeEnabled(LOAD);
  await expect(page.getByTestId("next-past")).toHaveCount(0);
  await shot(page, 12, "다음학기_있음");
});

test("2차 반 예정이 없는 학생은 2차에서 빠짐: 적용 창의 이름 목록 → 적용 → 반편성 · 학생 화면 표시 → 1차 평가 · 리포트에는 그대로 → 닫고 예정을 넣으면 돌아옴", async ({ page, request }) => {
  test.setTimeout(180_000); // 여섯 화면을 차례로 연다
  await call(request, "classSetup", { kind: "course", name: "가상 이어듣기" });
  const c = (await call(request, "classMeta")).courses.find((x: J) => x.name === "가상 이어듣기").id;
  for (const [name, a, b] of [["1차", -40, -1], ["2차", 0, 60]] as [string, number, number][]) await call(request, "classSetup", { kind: "term", course_id: c, name, starts_on: plus(a), ends_on: plus(b) });
  await call(request, "classSetup", { kind: "subject", course_id: c, name: "대수", category: "수학" });
  for (const name of ["나1반", "나2반"]) await call(request, "classSetup", { kind: "class", course_id: c, name });
  const m = await call(request, "classMeta"), id = (L: J[], n: string) => L.find((x: J) => x.course_id === c && x.name === n)!.id;
  const t1 = id(m.terms, "1차"), t2 = id(m.terms, "2차"), a1 = id(m.classes, "나1반"), a2 = id(m.classes, "나2반"), subject_id = id(m.subjects, "대수");
  const d = await call(request, "sessionSave", { term_id: t1, on_date: plus(-10), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [a1, a2].map((class_id) => ({ class_id, subject_id, staff_id: null })) });
  const d2 = await call(request, "sessionSave", { term_id: t2, on_date: today, start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: [a1, a2].map((class_id) => ({ class_id, subject_id, staff_id: null })) });
  const KIDS: [string, number | null][] = [["가상휴회중", a2], ["가상빠짐둘", a2], ["가상반없음", null], ["가상옮김", a1], ["가상빠짐", a1], ["가상새학생", a2], ["가상남음", a1]], K: J = {};
  for (const [name, cls] of KIDS) {
    K[name] = (await call(request, "studentSave", { name })).id;
    await call(request, "rosterAdd", { course_id: c, student_ids: [K[name]] });
    if (cls) await call(request, "rosterSave", { course_id: c, student_id: K[name], field: "class_id", value: cls });
    if (cls) await call(request, "recordSave", { session_id: d.sessions[0].id, class_id: cls, student_id: K[name], field: "test", value: 80 });
  }
  const v = (await call(request, "rosterList", { course_id: c })).rows.find((x: J) => x.student_id === K.가상휴회중).ver;
  await call(request, "classPause", { course_id: c, student_id: K.가상휴회중, paused: true, on_date: plus(-5), from_ver: v });
  await call(request, "recordSave", { session_id: d2.sessions[0].id, class_id: a2, student_id: K.가상빠짐둘, field: "test", value: 70 }); // 빠질 학생에게 2차 기록이 이미 있음
  // 이름이 같은 새 학생 둘(2번을 먼저 넣음 — 넣은 차례가 아니라 번호 차례로 보여야)
  const same: string[] = [];
  for (const name_no of [2, 1]) {
    const { id: sid } = await call(request, "studentSave", { name: "가상한이름", name_no }); same.push(sid);
    await call(request, "rosterAdd", { course_id: c, student_ids: [sid] });
    await call(request, "rosterSave", { course_id: c, student_id: sid, field: "class_id", value: a1 });
  }
  // 새 학생만 오늘 등록, 나머지는 1차가 시작할 때 등록한 것으로
  sql(`update class.change_log set at = at - interval '35 days' where course_id = ${c} and target = 'roster' and student_id <> all('{${[K.가상새학생, ...same].join()}}'::uuid[])`);

  await enter(page, "owner@test.kr", "원장", `class/${t1}/roster/next/${t2}`);
  const pickOf = (n: string) => page.getByLabel(`${n} 새 학기 반`);
  await expect(pickOf("가상반없음"), "1차에 반이 없던 학생에게도 예정을 넣을 수 있음").toBeVisible(LOAD);
  await expect(page.locator('table[aria-label="새 학기 반 나누기 명단"] th').first()).toHaveText("같이 석차 낼 반"); // 반마다 석차(묶음 둘)
  await pickOf("가상남음").selectOption({ label: "나1반" }); await pickOf("가상옮김").selectOption({ label: "나2반" });
  await page.getByRole("button", { name: "임시 저장 (2명)" }).click();
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled(LOAD);
  // 이름 차례는 화면이 정한다: 서버가 거꾸로 보내도(DB 의 글자 정렬은 기계마다 다름) 가나다 → 학교 → 번호 차례. 두 번째로 열 때는 온 그대로
  await page.route(API, async (route) => {
    if ((route.request().postDataJSON() as J)?.action !== "nextPreview") return route.fallback();
    const res = await route.fetch(), j = await res.json();
    await route.fulfill({ response: res, json: { ...j, changes: [...j.changes].reverse(), unplanned: [...j.unplanned].reverse() } });
  });
  await page.getByRole("button", { name: "새 학기에 넣기" }).click();
  const drop = dlg(page).getByTestId("next-drop");
  await expect(drop).toContainText("2차 반 예정이 없는 학생 4명 — 2차에서 빠집니다(1차 기록 · 평가 · 리포트는 그대로 남습니다)", LOAD);
  await expect(drop.locator(".chip")).toHaveText(["가상반없음 · 반 없음", "가상빠짐 · 나1반", "가상빠짐둘 · 나2반 · 2차 기록 있음", "가상휴회중 · 나2반"]);
  await expect(drop).toContainText("잘못 빠진 학생이 있으면 닫고 반을 넣으세요.");
  await expect(dlg(page).getByTestId("next-keep").locator(".chip")).toHaveText(["가상새학생 · 나2반", "가상한이름 (1) · 나1반", "가상한이름 (2) · 나1반"]);
  await page.unroute(API);
  await shot(page, 13, "적용창_빠지는학생");
  await shot(page, 13, "적용창_빠지는학생", 1280);
  // 잘못 빠진 학생: 창을 닫고 예정을 넣는다
  await dlg(page).locator(".df").getByRole("button", { name: "닫기" }).click();
  await pickOf("가상빠짐둘").selectOption({ label: "나2반" });
  await page.getByRole("button", { name: "임시 저장 (1명)" }).click();
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled(LOAD);
  await page.getByRole("button", { name: "새 학기에 넣기" }).click();
  await expect(drop.locator(".chip")).toHaveText(["가상반없음 · 반 없음", "가상빠짐 · 나1반", "가상휴회중 · 나2반"], LOAD);
  await dlg(page).getByRole("button", { name: "적용", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("적용했습니다(새로 등록 0명 · 반 바꿈 1명 · 휴회 0명 · 빠짐 3명).", LOAD);
  await shot(page, 14, "적용뒤_답"); await shot(page, 14, "적용뒤_답", 1280);

  // 반편성 표: 그냥 미배정으로 읽히지 않음
  await page.goto(`/#/weiz/class/${t2}/roster`);
  const tr = (n: string) => page.locator('[aria-label="학생·반편성 표"] tbody tr').filter({ has: page.getByLabel(`${n} 반`, { exact: true }) });
  await expect(tr("가상빠짐").locator("[data-dropped]")).toHaveText("2차에서 빠짐 (1차까지 수강)", LOAD);
  await expect(tr("가상빠짐").locator("[data-st]")).toHaveCount(0);
  await expect(tr("가상빠짐").getByLabel("가상빠짐 반", { exact: true }).locator("option:checked")).toHaveText("반 없음");
  await expect(tr("가상휴회중").locator(".ro-st")).toContainText("휴회"); await expect(tr("가상휴회중").locator("[data-dropped]")).toHaveCount(1);
  await expect(page.locator('.kpi[data-cls="none"] .v')).toHaveText("0명");
  await shot(page, 15, "반편성표_표시"); await shot(page, 15, "반편성표_표시", 1280);
  // 빠짐 글이 메모 칸을 가리거나 상태 칸 · 표를 넘치게 하지 않는다: 1280 · 1707, 이 PC 글꼴 그대로 · 한글 한 글자가 글자 크기만큼 넓은 글꼴(CI)을 흉내 내서
  const narrow = await page.evaluate(() => { const g = document.createElement("canvas").getContext("2d")!; g.font = `100px ${getComputedStyle(document.body).fontFamily}`; return g.measureText("가").width < 97; });
  for (const width of [1280, 1707]) for (const wide of narrow ? [false, true] : [false]) {
    await page.setViewportSize({ width, height: 897 });
    await page.locator("table.roster").evaluate((t, on) => t.querySelectorAll<HTMLElement>("*").forEach((x) => { x.style.letterSpacing = on ? ".09em" : ""; }), wide);
    await page.waitForTimeout(500);
    expect(await page.locator("main tbody tr", { has: page.locator("[data-dropped]") }).evaluateAll((L) => L.map((el) => {
      const w = el.closest(".gridwrap")!, r = (q: string) => el.querySelector(q)!.getBoundingClientRect(), st = r(".ro-st"), n = r("[data-dropped]");
      return { 넘침: Math.max(0, w.scrollWidth - w.clientWidth - 1), 메모가림: Math.max(0, Math.round(r('input[aria-label$="메모"]').right - st.left)), 글: n.left >= st.left - 1 && n.right <= st.right + 1 };
    })), `${width}${wide ? " 넓은 글꼴" : ""}: 빠짐 글`).toEqual(Array(3).fill({ 넘침: 0, 메모가림: 0, 글: true }));
    if (wide) await shot(page, 15, "반편성표_넓은글꼴", width);
  }
  await page.locator("table.roster").evaluate((t) => t.querySelectorAll<HTMLElement>("*").forEach((x) => { x.style.letterSpacing = ""; }));
  // 담임 보기: 2차에는 빠진 학생이 없고 수에도 들지 않음, 1차에는 그대로
  await page.setViewportSize({ width: 1707, height: 897 });
  const home = page.getByRole("table", { name: "담임 학생 목록" });
  for (const [t, n, has] of [[t2, 6, 0], [t1, 8, 1]] as const) {
    await page.goto(`/#/weiz/class/${t}/roster/homeroom`);
    await expect(page.locator("[data-hr-title]")).toHaveText(`전체 · 수강 중 ${n}명`, LOAD);
    for (const k of ["가상빠짐", "가상반없음"]) await expect(home.getByText(k, { exact: true })).toHaveCount(has);
    await page.addStyleTag({ content: "body::after{content:none!important}.top .ws-switch{visibility:visible!important}" }); // 앞 걸음 사진의 번호를 뗌
    for (const w of [1707, 1280] as const) await prPhoto(page, PR, `homeroom-${has ? "first" : "second"}-term-${w}`, w);
  }
  // 학생 화면
  await page.goto(`/#/weiz/students/${K.가상빠짐}/class`);
  const card = page.getByTestId("stu-course").filter({ hasText: "가상 이어듣기" });
  await expect(card).toContainText("반: 2차에서 빠짐 (1차까지 수강)", LOAD);
  await expect(card).not.toContainText("수강 중");
  await shot(page, 16, "학생화면_표시"); await shot(page, 16, "학생화면_표시", 1280);
  // 1차를 고르면 평가에 그대로, 2차에는 없음
  await call(request, "recordSave", { session_id: d2.sessions[0].id, class_id: a1, student_id: K.가상남음, field: "test", value: 90 });
  await page.goto(`/#/weiz/class/${t1}/dash/${a1}`);
  const main = page.locator("main");
  await expect(main.locator(`[data-sid="${K.가상빠짐}"]`).first()).toBeVisible(LOAD);
  await shot(page, 17, "1차_평가에_그대로"); await shot(page, 17, "1차_평가에_그대로", 1280);
  await page.goto(`/#/weiz/class/${t2}/dash/${a1}`);
  await expect(main.locator(`[data-sid="${K.가상남음}"]`).first()).toBeVisible(LOAD);
  await expect(main.locator(`[data-sid="${K.가상빠짐}"]`)).toHaveCount(0);
  // 적용한 뒤 예정을 고쳐 다시 적용: 건너뛰지 않고 시작일부터 새 반 · 2차 기록이 있으면 비고에 알림 · 1차는 그대로
  await page.goto(`/#/weiz/class/${t1}/roster/next/${t2}`);
  await pickOf("가상남음").selectOption({ label: "나2반" }, LOAD); await pickOf("가상옮김").selectOption({ label: "나1반" });
  await page.getByRole("button", { name: "임시 저장 (2명)" }).click();
  await expect(page.getByRole("button", { name: "임시 저장", exact: true })).toBeDisabled(LOAD);
  // 미리 보기가 늦게 오는 동안 다른 학기로 옮겼으면 그 학기 표 위에 앞 학기의 창을 열지 않는다. 돌아와 다시 누르면 그 학기로 적용(틀296)
  let go = () => {};
  const held = new Promise<void>((ok) => { go = ok; }), slow = async (r: Route) => { if ((r.request().postData() ?? "").includes('"action":"nextPreview"')) await held; await r.fallback(); };
  await page.route(API, slow);
  const asked = page.waitForRequest((r) => (r.postData() ?? "").includes('"action":"nextPreview"'));
  await page.getByRole("button", { name: "새 학기에 넣기" }).click();
  await asked;
  await page.goto(`/#/weiz/class/${S.t1}/roster/next/${t2}`);
  await expect(page.locator(`table[aria-label="새 학기 반 나누기 명단"] tr[data-sid="${S.ids[0]}"]`)).toBeVisible(LOAD);
  const came = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"action":"nextPreview"'));
  go(); await (await came).finished();
  await page.waitForTimeout(700); // 답이 온 뒤 창이 열릴 만한 시간
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.goto(`/#/weiz/class/${t1}/roster/next/${t2}`);
  await expect(pickOf("가상남음")).toBeVisible(LOAD);
  await page.getByRole("button", { name: "새 학기에 넣기" }).click(LOAD);
  await expect(dlg(page).locator("table tbody tr")).toHaveText([/가상남음\s*반 바꿈\s*나1반\s*나2반\s*2차 기록 있음/, /가상옮김\s*반 바꿈\s*나2반\s*나1반\s*-/], LOAD);
  await shot(page, 19, "다시_적용"); await shot(page, 19, "다시_적용", 1280);
  const body = page.waitForRequest((r) => (r.postData() ?? "").includes('"action":"nextApply"')).then((r) => JSON.parse(r.postData()!) as J);
  await dlg(page).getByRole("button", { name: "적용", exact: true }).click();
  expect([(await body).term_id, (await body).next_term_id]).toEqual([t1, t2]);
  await page.unroute(API, slow);
  await expect(page.locator("#toasts")).toContainText("반 바꿈 2명", LOAD);
  await page.goto(`/#/weiz/class/${t1}/dash/${a1}`);
  for (const n of ["가상남음", "가상옮김"]) await expect(main.locator(`[data-sid="${K[n]}"]`).first(), `1차에는 ${n} 그대로 나1반`).toBeVisible(LOAD);
  // 1차 리포트를 이제(2차가 시작한 뒤) 만들어도 들어감
  await page.goto(`/#/weiz/class/${t1}/report`);
  await page.getByRole("button", { name: "리포트 만들기" }).click(LOAD);
  const mk = page.getByRole("dialog", { name: "리포트 만들기" }), end = mk.getByLabel("끝 주");
  await expect(end.locator("option:checked")).toHaveText(/^1차 1주차/); // 처음 값 = 시작 주와 같은 학기에서 기록이 있는 마지막 주(2차에 기록이 있어도)
  await end.selectOption({ label: (await end.locator("option", { hasText: "1차 1주차" }).innerText()).trim() });
  await mk.getByRole("button", { name: "만들기", exact: true }).click(LOAD);
  await expect(page.getByRole("table", { name: "학생 리포트 목록" }).locator("tbody tr").filter({ hasText: "가상빠짐" }).first()).toBeVisible(LOAD);
  await shot(page, 18, "1차_리포트에_그대로");
});
