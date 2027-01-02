// 입시 › 지원·합격 · 입학요강을(를) 셋째 길로 걸음(목록 94번): 화면을 열어 둔 사이 다른 선생님(또는 학생)이 줄을 넣거나 빼거나 같은 줄을 고친 뒤, 이어 치거나 누름.
//   값이 누른 그 줄에 들어가는지 · 다른 분 값을 말없이 덮지 않는지 · 까닭을 알리는지를 화면과 DB 로 본다. '다른 분'은 서버에 바로 보낸 저장이다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdNext } from "./hold_kit";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_third_apply");
const KIDS = ["가상걸음갑", "가상걸음을", "가상걸음병"] as const;
const WS = { weiz: { name: "작업공간 A", s1: "가상걸음과학고", s2: "가상두걸음과학고", target: "과학고 지원학교" }, yonsei: { name: "작업공간 B", s1: "가상걸음외고", s2: "가상두걸음외고", target: "지원학교" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws);
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    for (const s of [WS[ws].s1, WS[ws].s2]) await call(ws, "admEssaySchoolSave", { school_name: s, school_year: null, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 800, details: [] }] });
    for (const n of KIDS) {
      const id = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
      await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      const t = (await db`select id::int as id from people.student_tracks where student_id = ${id}`)[0].id;
      S[`${ws} ${n}`] = t; S[`${ws} ${n} sid`] = id;
    }
  }
});
test.beforeEach(async () => { // 갑 · 을 = 첫 학교 · A반, 병 = 둘째 학교 · B반. 모두 관리 중
  for (const ws of BOTH) for (const n of KIDS) {
    const t = S[`${ws} ${n}`], one = n === "가상걸음병";
    await db`update people.student_tracks set status = 'active', school_year = 2028 where id = ${t}`;
    const r = ((await call(ws, "admList", { include_done: true })).rows as J[]).find((x) => x.track_id === t)!;
    await call(ws, "admProfileSave", { track_id: t, ver: r.ver, track_ver: r.track_ver, target_school: one ? WS[ws].s2 : WS[ws].s1, ...(ws === "yonsei" ? { class_group: one ? "B반" : "A반" } : {}) });
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const list = async (ws: Ws) => (await call(ws, "admList", { include_done: true })).rows as J[];
const now = async (ws: Ws, k: string) => Object.fromEntries((await list(ws)).filter((r) => KIDS.includes(r.name)).map((r) => [r.name, r[k]]));
const go = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);
const row = (page: Page, n: string) => page.locator(".adm-list tbody tr").filter({ hasText: n });
const btn = (page: Page, n: string, what: string) => row(page, n).getByRole("button", { name: `${n} ${what}`, exact: true });
const dlg = (page: Page) => page.getByRole("dialog", { name: "지원학교 · 담당" }), toasts = (page: Page) => page.locator("#toasts");

const open = async (page: Page, ws: Ws) => { await openAs(page, OWNER, `/#/${ws}/apply`, 60_000); if (ws === "weiz") await page.getByRole("tab", { name: "과학고", exact: true }).click(); await expect(row(page, "가상걸음갑")).toHaveCount(1); };
const rowOf = async (ws: Ws, n: string) => (await list(ws)).find((r) => r.track_id === S[`${ws} ${n}`])!;
/** 다른 분이 한 저장 */
const prof = async (ws: Ws, n: string, b: J) => { const r = await rowOf(ws, n); await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: r.target_school, ...b }); }; // 화면처럼 지원학교를 늘 함께 보냄(빼면 서버가 미정으로 저장)
const pass = async (ws: Ws, n: string, value: string) => { const r = await rowOf(ws, n); await call(ws, "admPassSave", { track_id: r.track_id, key: "result_1st", value, ver: r.ver }); };
const who = (ws: Ws) => (ws === "weiz" ? { l: "수학 선생님", k: "math_teacher" } : { l: "담당 선생님", k: "teacher_name" }), sel = (page: Page, n: string) => row(page, n).locator("select").first(); // 첫 합불 칸 = 과학고 1차 · 서류 전형
const late = (page: Page) => page.waitForTimeout(1200), put = (page: Page) => dlg(page).getByRole("button", { name: "저장", exact: true }).click();
test.beforeEach(async () => { await db`update admission.profiles set result_1st = '대기', result_2nd = '대기', result_final = '대기', ver = ver + 1`; for (const ws of BOTH) for (const n of KIDS) await prof(ws, n, { [who(ws).k]: "처음쌤" }); });

for (const ws of BOTH) {
  const W = WS[ws], w = who(ws);

  test(`${W.name} [고치기] 창을 연 사이 다른 분이 같은 학생의 담당을 바꿈: 덮지 않고 까닭을 알림 → 다시 누르면 내 글`, async ({ page }) => {
    await open(page, ws); await btn(page, "가상걸음갑", "지원학교 · 담당 고치기").click(); await expect(dlg(page).getByLabel(w.l, { exact: true })).toHaveValue("처음쌤"); await prof(ws, "가상걸음갑", { [w.k]: "다른분쌤" });
    await dlg(page).getByLabel(w.l, { exact: true }).fill("내가친쌤"); await put(page); await late(page); await shot(page, `${ws}_1_담당_같은칸`);
    expect(await now(ws, w.k), "첫 [저장] 뒤").toMatchObject({ 가상걸음갑: "다른분쌤", 가상걸음을: "처음쌤" }); await expect(dlg(page)).toContainText(/다른 분|그사이|먼저/);
    await put(page); await expect.poll(async () => (await now(ws, w.k)).가상걸음갑).toBe("내가친쌤"); expect((await now(ws, w.k)).가상걸음을).toBe("처음쌤");
  });

  test(`${W.name} [고치기] 창을 연 사이 다른 분이 지원학교를 바꿈 → 나는 담당만 고쳐 저장: 지원학교가 앞 학교로 되돌아가지 않음`, async ({ page }) => {
    await open(page, ws); await btn(page, "가상걸음갑", "지원학교 · 담당 고치기").click(); await expect(dlg(page).getByLabel(w.l, { exact: true })).toHaveValue("처음쌤"); await prof(ws, "가상걸음갑", { target_school: W.s2 });
    await dlg(page).getByLabel(w.l, { exact: true }).fill("내가친쌤"); await put(page); await late(page); await shot(page, `${ws}_2_지원학교`); if (await dlg(page).count()) await put(page);
    await expect.poll(async () => (await now(ws, w.k)).가상걸음갑).toBe("내가친쌤"); expect((await now(ws, "target_school")).가상걸음갑, "다른 분이 바꾼 지원학교").toBe(W.s2);
  });

  test(`${W.name} 다른 분이 먼저 합불을 고른 학생의 같은 칸을 고름: 덮지 않고 알리고, 칸은 다른 분 값으로`, async ({ page }) => {
    await open(page, ws); await expect(sel(page, "가상걸음갑")).toHaveValue("대기"); await pass(ws, "가상걸음갑", "불"); await sel(page, "가상걸음갑").selectOption("합"); await expect(toasts(page)).toContainText("다른 분이 먼저"); await late(page); await shot(page, `${ws}_3_합불`);
    expect(await now(ws, "result_1st")).toMatchObject({ 가상걸음갑: "불", 가상걸음을: "대기" }); await expect(sel(page, "가상걸음갑")).toHaveValue("불"); await expect(sel(page, "가상걸음을")).toHaveValue("대기");
  });

  test(`${W.name} 다른 분이 학생을 넣어 줄이 끼어든 뒤 합불을 이어 고름: 저마다 누른 학생에게`, async ({ page }) => {
    await open(page, ws); const n = await page.locator(".adm-list tbody tr").count(), id = (await call(ws, "studentSave", { name: "가상가끼움", school_name: "가상중학교" })).id; await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
    const r = (await list(ws)).find((x) => x.student_id === id)!; await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: W.s1 });
    try {
      await sel(page, "가상걸음갑").selectOption("합"); await btn(page, "가상걸음병", "지원학교 · 담당 고치기").click(); await dlg(page).getByLabel(w.l, { exact: true }).fill("새쌤"); await put(page); await expect(dlg(page)).toHaveCount(0); // 저장 뒤 목록을 새로 받음
      await sel(page, "가상걸음을").selectOption("불"); await late(page); await shot(page, `${ws}_4_끼어듦`); expect((await list(ws)).filter((x) => x.track_id === r.track_id || KIDS.includes(x.name)).map((x) => [x.name, x.result_1st ?? "", x[w.k]]).sort()).toEqual([["가상가끼움", "", ""], ["가상걸음갑", "합", "처음쌤"], ["가상걸음병", "대기", "새쌤"], ["가상걸음을", "불", "처음쌤"]].sort());
      console.log(`[${ws}] 줄 수 ${n} → ${await page.locator(".adm-list tbody tr").count()}`);
    } finally { await db`update people.student_tracks set status = 'done' where id = ${r.track_id}`; }
  });

  test(`${W.name} 다른 분이 입시를 끝낸 학생의 담당을 저장함: 친 값은 그 학생에게만 들어가고, 줄이 빠졌다고 알림`, async ({ page }) => {
    await open(page, ws); await btn(page, "가상걸음갑", "지원학교 · 담당 고치기").click(); const r = await rowOf(ws, "가상걸음갑"); await call(ws, "admHide", { track_id: r.track_id, hidden: true, track_ver: r.track_ver });
    await dlg(page).getByLabel(w.l, { exact: true }).fill("내가친쌤"); await put(page); await late(page); await shot(page, `${ws}_5_끝낸학생`); expect(await now(ws, w.k)).toMatchObject({ 가상걸음갑: "내가친쌤", 가상걸음을: "처음쌤", 가상걸음병: "처음쌤" }); await expect(row(page, "가상걸음갑")).toHaveCount(0); await expect(toasts(page)).toContainText("지금 고른 조건에서는 보이지 않습니다");
  });
}

// ── 입학요강 ──
const F = ["2027 가상가 요강.pdf", "2027 가상나 요강.pdf"];
async function mats(ws: Ws): Promise<number[]> {
  await db`delete from admission.materials where file_name like '%가상%'`; const ids: number[] = [];
  for (const f of F) ids.push((await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_path, file_size, created_by) values (${ws}, 'guide', ${WS[ws].s1}, ${f}, ${`guide/${crypto.randomUUID()}.pdf`}, 1000, ${OWNER}) returning id::int as id`)[0].id as number);
  return ids;
}
const files = async (ws: Ws) => (await db`select file_name as f, school_name as s, status as st from admission.materials where workspace_id = ${ws} and file_name like '%가상%' order by id`).map((x) => [x.f, x.s, x.st]);
const mbtn = (page: Page, f: string, what: string) => page.getByRole("button", { name: `${f} ${what}`, exact: true }), fd = (page: Page) => page.getByRole("dialog", { name: "파일 고치기" });
for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} 입학요강: 창을 연 사이 다른 분이 파일 이름을 고침 → 나는 학교만 바꿔 저장: 다른 분이 고친 이름이 되돌아가지 않음`, async ({ page }) => {
    const [a] = await mats(ws); await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000); await mbtn(page, F[0], "고치기").click(); await call(ws, "admMatSave", { id: a, file_name: "2027 가상다른분이고침.pdf", school: W.s1 });
    await fd(page).getByLabel("자료 학교").selectOption(ws === "weiz" ? "한성과고" : W.s2); await fd(page).getByRole("button", { name: "저장", exact: true }).click(); await late(page); await shot(page, `${ws}_6_요강_이름덮음`); expect((await files(ws))[0][0], "다른 분이 고친 이름").toBe("2027 가상다른분이고침.pdf");
  });

  test(`${W.name} 입학요강: 창을 연 사이 다른 분이 학교를 바꿈 → 나는 이름만 고쳐 저장: 바꾼 학교가 되돌아가지 않고, 알린 뒤 다시 저장하면 둘 다 들어감`, async ({ page }) => {
    const [a] = await mats(ws); await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000); await mbtn(page, F[0], "고치기").click(); await call(ws, "admMatSave", { id: a, file_name: F[0], school: W.s2 });
    await fd(page).getByLabel("파일 이름", { exact: true }).fill("2027 가상내가고친이름.pdf"); await fd(page).getByRole("button", { name: "저장", exact: true }).click(); await late(page); await shot(page, `${ws}_6b_요강_학교되돌림`); expect((await files(ws))[0][1], "다른 분이 바꾼 학교").toBe(W.s2);
    await expect(fd(page).getByRole("alert")).toContainText("다른 분"); await expect(fd(page).getByLabel("자료 학교")).toHaveValue(W.s2); await expect(fd(page).getByLabel("파일 이름", { exact: true })).toHaveValue("2027 가상내가고친이름.pdf");
    await fd(page).getByRole("button", { name: "저장", exact: true }).click(); await expect(fd(page)).toHaveCount(0); expect((await files(ws))[0].slice(0, 2)).toEqual(["2027 가상내가고친이름.pdf", W.s2]);
  });

  test(`${W.name} 입학요강: 다른 분이 파일을 넣어 줄이 끼어든 뒤 둘째 파일을 고침 · 숨김: 누른 그 파일만`, async ({ page }) => {
    await mats(ws); await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000); await expect(mbtn(page, F[1], "고치기")).toBeVisible();
    await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_path, file_size, created_by) values (${ws}, 'guide', '', '2027 가상끼움 요강.pdf', ${`guide/${crypto.randomUUID()}.pdf`}, 1000, ${OWNER})`;
    await mbtn(page, F[1], "숨기기").click(); await page.getByRole("dialog", { name: "파일 숨기기" }).getByRole("button", { name: "숨기기", exact: true }).click(); await expect(mbtn(page, "2027 가상끼움 요강.pdf", "고치기")).toBeVisible();
    await mbtn(page, F[0], "고치기").click(); await fd(page).getByLabel("파일 이름").fill("2027 가상내가고침.pdf"); await fd(page).getByRole("button", { name: "저장", exact: true }).click(); await expect(fd(page)).toHaveCount(0); await shot(page, `${ws}_7_요강_끼어듦`);
    expect((await files(ws)).map((x) => [x[0], x[2]])).toEqual([["2027 가상내가고침.pdf", "active"], [F[1], "archived"], ["2027 가상끼움 요강.pdf", "active"]]);
  });

  test(`${W.name} 입학요강: 다른 분이 완전히 삭제한 파일을 고쳐 저장함: 까닭을 알리고 다른 파일은 그대로`, async ({ page }) => {
    const [a] = await mats(ws); await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000); await mbtn(page, F[0], "고치기").click(); await db`delete from admission.materials where id = ${a}`;
    await fd(page).getByLabel("파일 이름").fill("2027 가상내가고침.pdf"); await fd(page).getByRole("button", { name: "저장", exact: true }).click(); await late(page); await shot(page, `${ws}_8_요강_없어짐`); await expect(page.locator("body")).toContainText(/찾을 수 없|없습니다|지워|삭제/); expect((await files(ws)).map((x) => x[0])).toEqual([F[1]]);
  });
}

// ── 학생 링크 · 학급 ──
const clip = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { __c: string[] }; w.__c = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__c.push(t); return Promise.resolve(); } } });
});
const copied = (page: Page) => page.evaluate(() => (window as unknown as { __c: string[] }).__c), link = async (ws: Ws, n: string) => (await call(ws, "admLink", { track_id: S[`${ws} ${n}`] })).token as string;
for (const ws of BOTH) test(`${WS[ws].name} 187 창을 연 사이 다른 분이 먼저 새 링크를 만듦 → 나도 [새 링크 만들기]: 복사된 링크가 지금 열리는 그 학생의 링크이고, 다른 학생 링크는 그대로`, async ({ page }) => {
  const was = Object.fromEntries(await Promise.all(KIDS.map(async (n) => [n, await link(ws, n)]))); await clip(page); await open(page, ws); await btn(page, "가상걸음을", "지원학교 · 담당 고치기").click(); const first = (await call(ws, "admLink", { track_id: S[`${ws} 가상걸음을`], renew: true })).token as string;
  await dlg(page).getByRole("button", { name: "새 링크 만들기" }).click(); const q = page.getByRole("dialog", { name: "새 링크 만들기" }); await shot(page, `${ws}_9_새링크_물음`); await q.getByRole("button", { name: "새 링크 만들기" }).click(); await expect.poll(async () => (await copied(page)).length).toBe(1); await late(page); await shot(page, `${ws}_9_새링크`);
  const is = Object.fromEntries(await Promise.all(KIDS.map(async (n) => [n, await link(ws, n)]))); expect((await copied(page))[0], "복사된 것 = 지금 링크").toContain(is["가상걸음을"]); expect([is["가상걸음갑"], is["가상걸음병"]]).toEqual([was["가상걸음갑"], was["가상걸음병"]]);
  console.log(`[${ws}] 먼저 만든 분의 링크가 ${first === is["가상걸음을"] ? "그대로 열림" : "막힘"}`);
});

test("작업공간 B 185 창을 연 사이 다른 분이 그 학생의 학급을 바꿈 → 나는 담당만 고쳐 저장: 바꾼 학급이 되돌아가지 않음 · 같은 학급 칸을 서로 바꾸면 덮지 않고 까닭을 알림", async ({ page }) => {
  await open(page, "yonsei"); await btn(page, "가상걸음갑", "지원학교 · 담당 고치기").click(); const g = dlg(page).getByLabel("학급", { exact: true }); await expect(g).toHaveValue("A반"); await prof("yonsei", "가상걸음갑", { class_group: "B반" });
  await dlg(page).getByLabel("담당 선생님", { exact: true }).fill("내가친쌤"); await put(page); await late(page); await shot(page, "yonsei_10_학급_되돌림"); if (await dlg(page).count()) await put(page); await expect(dlg(page)).toHaveCount(0); expect(await now("yonsei", "class_group"), "다른 분이 바꾼 학급").toEqual({ 가상걸음갑: "B반", 가상걸음을: "A반", 가상걸음병: "B반" });
  await btn(page, "가상걸음갑", "지원학교 · 담당 고치기").click(); await expect(g).toHaveValue("B반"); await prof("yonsei", "가상걸음갑", { class_group: "A반" }); await g.selectOption("C반"); await put(page); await late(page); await shot(page, "yonsei_10_학급_같은칸");
  expect((await now("yonsei", "class_group")).가상걸음갑, "첫 [저장] 뒤").toBe("A반"); await expect(dlg(page)).toContainText(/다른 분|그사이|먼저/);
});

// 목록 121번: 저장한 바로 뒤(목록이 새로 오기 전) 같은 것을 다시 엶 → 방금 저장한 값 · 이어 저장해도 '다른 분이 먼저'로 막히지 않음
for (const ws of BOTH) test(`${WS[ws].name} 입학요강 파일을 고쳐 저장한 바로 뒤 다시 [고치기]: 방금 저장한 이름으로 열리고 이어 저장됨`, async ({ page }) => {
  await mats(ws); await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000); await mbtn(page, F[0], "고치기").click(); await fd(page).getByLabel("파일 이름").fill("2027 가상방금고침.pdf");
  const h = await holdNext(page, "admMatList"), put = () => fd(page).getByRole("button", { name: "저장", exact: true }).click(); await put(); await expect(fd(page)).toHaveCount(0); await expect.poll(h.held).toBe(true);
  await page.getByRole("button", { name: /^2027 가상(가 요강|방금고침)\.pdf 고치기$/ }).click(); await shot(page, `${ws}_121_요강_다시_열기`); await expect.soft(fd(page).getByLabel("파일 이름")).toHaveValue("2027 가상방금고침.pdf");
  await fd(page).getByLabel("파일 이름").fill("2027 가상두번고침.pdf"); await put(); await expect(fd(page), "내 앞 저장을 다른 분 것으로 막지 않음").toHaveCount(0); h.free(); expect((await files(ws)).map((x) => x[0])).toEqual(["2027 가상두번고침.pdf", F[1]]);
});
