// 모의고사 › 성적표 · 종합성적 · 시험 목록 · 모의고사 설정: 방금 친 점수의 답이 오기 전에(또는 보내지 못해 보관 중에) 보고 · 인쇄하고 · 엑셀로 받는 걸음과, 거른 채 · 시험을 바꾼 직후에 하는 걸음.
//   종이와 엑셀은 밖으로 나가는 것이라, 화면에 보인 것과 찍힌 것이 같고 내가 친 점수가 말없이 빠지지 않는지 본다. 성적 입력 쪽 걸음은 mock_held_walk. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { API } from "./urls";

const PR = 1102, LOAD = { timeout: 30_000 }, S: J = {}, ME = "hs-me@test.kr", NAMES = ["가상가", "가상나", "가상다", "가상라"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const cell = (p: Page, n: string, no = 1, sb = "수학") => p.getByLabel(`${n} ${sb} ${no}번`, { exact: true });
const takers = async (rq: APIRequestContext, id = S.e) => (await call(rq, "mockGet", { id })).takers as J[];
/** action 의 첫 요청을 open() 까지 붙든다. 서버에는 바로 들어가고 답만 늦음 */
async function late(p: Page, action: string): Promise<{ open: () => void; got: Promise<void>; done: Promise<void> }> {
  let open = () => {}, in1 = () => {}, out = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { open = ok; }), here = new Promise<void>((ok) => { in1 = ok; }), done = new Promise<void>((ok) => { out = ok; });
  await p.route((u) => u.href === API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action || n++) return r.fallback();
    const res = await r.fetch(); in1(); await gate;
    await r.fulfill({ response: res }); out();
  });
  return { open, got: here, done };
}

test.beforeEach(async ({ request: rq }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';
    insert into people.students (workspace_id, name, center_id) select 'weiz', v.n, (select id from org.centers where workspace_id = 'weiz' order by sort offset v.c limit 1) from (values ('가상가', 0), ('가상나', 1), ('가상다', 0), ('가상라', 1)) v(n, c);`);
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  S.ids = Object.fromEntries(((await call(rq, "studentList", { limit: 500 })).rows as J[]).filter((s) => NAMES.includes(s.name)).map((s) => [s.name, s.id]));
  const make = async (round: number, title: string) => {
    const id = (await call(rq, "mockCreate", { school_year: 2046, round, title })).id;
    await call(rq, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] });
    await call(rq, "mockItemAdd", { id, subject: "sci", items: [{ no: "1", area: "물리", max: 10 }] });
    await call(rq, "mockTakerAdd", { id, student_ids: NAMES.map((n) => S.ids[n]) });
    return id;
  };
  S.e = await make(1, "가상 걷기 하나"); S.e2 = await make(2, "가상 걷기 둘");
  const t = await takers(rq); S.c1 = t.find((x) => x.name === "가상가")!.center; S.c2 = t.find((x) => x.name === "가상나")!.center;
});


/** 화면 열기(두 번째부터는 주소만 바꾼다) */
const see = async (p: Page, tab: string, q = "", id = S.e): Promise<void> => { const h = `#/weiz/mock/${id}/${tab}${q}`; if (p.url().includes("#/")) await p.evaluate((x) => { location.hash = x; }, h); else await openAs(p, ME, `/${h}`, 60_000); };
/** 화면 제목이 바뀔 때까지: 그 전에 시험을 고르거나 단추를 누르면 앞 화면의 것이 눌린다 */
const onTab = (p: Page, name: string) => expect(p.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible(LOAD);
const menu = async (p: Page, name: string) => { await p.getByRole("link", { name, exact: true }).click(); await onTab(p, name); };
const pick = async (p: Page, id: number) => { const s = p.getByLabel("시험", { exact: true }); await s.selectOption(String(id)); await expect(s).toHaveValue(String(id)); await expect(p.getByRole("link", { name: "종합성적", exact: true })).toHaveAttribute("href", new RegExp(`/mock/${id}/`), LOAD); }; // 왼쪽 목록도 그 시험의 것이 된 뒤
/** 성적표 종이의 그 학생 줄: 이름 · 총점 · 수학 문항 점수(쪽 머리의 시험 이름까지) */
const PAPER = (sel: string) => `[...document.querySelectorAll('${sel} .mrp[data-p="1"]')].map((e) => [e.querySelector(".t2").innerText, e.querySelector(".id .v").innerText, e.querySelectorAll(".kp .v")[2].innerText.split("/")[0].trim(), [...e.nextElementSibling.querySelector("tr.me").querySelectorAll("td:not(.pad)")].map((x) => x.innerText).join()].join(" | "))`;
const seen = (p: Page): Promise<string[]> => p.evaluate(PAPER("dialog.pv .pv-pages"));
/** [인쇄] 창 대신 그때의 종이를 적어 둔다 */
const stub = (p: Page) => p.evaluate(`window.__pr = []; window.print = () => { window.__pr.push(${PAPER("#paper-print")}); dispatchEvent(new Event("afterprint")); }`);
const printed = (p: Page): Promise<string[][]> => p.evaluate("window.__pr");
const view = (p: Page, n: string) => p.getByRole("button", { name: `${n} 성적표 보기` }).click();
/** 받은 엑셀의 첫 시트 */
async function xls(p: Page, click: () => Promise<void>): Promise<{ name: string; rows: string[][] }> {
  const [d] = await Promise.all([p.waitForEvent("download", LOAD), click()]);
  const b = await readXlsx(new Uint8Array(readFileSync((await d.path())!))) as unknown as { name: string; rows: unknown[][] }[];
  return { name: d.suggestedFilename(), rows: b[0].rows.map((r) => r.map((c) => String(c ?? ""))) };
}
const row = (x: { rows: string[][] }, n: string) => x.rows.find((r) => r.includes(n))?.join(",") ?? "";
/** 첫 시험: 가상가 3점 · 가상나 4점, 둘째 시험: 가상가 5점 · 가상나 6점(수학 1번) */
async function fill(rq: APIRequestContext): Promise<void> {
  for (const [id, a, b] of [[S.e, "3", "4"], [S.e2, "5", "6"]] as [number, string, string][]) {
    const t = await takers(rq, id), it = (await call(rq, "mockGet", { id })).items.math[0].id;
    for (const [n, v] of [["가상가", a], ["가상나", b]]) await call(rq, "mockCell", { id, attempt_id: t.find((x) => x.name === n)!.id, item_id: it, value: v, from: null });
  }
}
/** 성적 입력에서 첫 시험 가상가의 수학 1번을 v 로 치고, 답이 오기 전에 name 화면으로 */
async function typeThen(p: Page, name: string, v = "9"): Promise<Awaited<ReturnType<typeof late>>> {
  await see(p, "input"); await expect(cell(p, "가상가")).toBeVisible(LOAD); const h = await late(p, "mockCell");
  await cell(p, "가상가").fill(v); await p.keyboard.press("Tab"); await h.got; await menu(p, name); return h;
}

test("성적표: 점수의 답을 기다리는 사이 연 종이도 답이 오면 새 점수로 바뀌고, 찍히는 것이 보이는 것과 같음", async ({ page: p, request: rq }) => {
  await fill(rq); const h = await typeThen(p, "성적표"); await view(p, "가상가"); await expect(p.locator("dialog.pv .mrp")).toHaveCount(2, LOAD); await stub(p);
  console.log("[답 전]", JSON.stringify(await seen(p))); h.open(); await h.done; await p.waitForTimeout(1500);
  const a = await seen(p); await p.locator("dialog.pv").getByRole("button", { name: "인쇄", exact: true }).click(); await expect.poll(() => printed(p), LOAD).toHaveLength(1);
  console.log("[답 뒤 보이는 것]", JSON.stringify(a), "[찍힌 것]", JSON.stringify((await printed(p))[0]));
  expect.soft(a[0]).toContain("| 9"); expect(await printed(p)).toEqual([a]);
});

test("성적표: 연 사이 다른 분이 점수를 고치면 종이도 바뀌어, 찍히는 것이 보이는 것과 같음", async ({ page: p, request: rq }) => {
  await fill(rq); await see(p, "report"); await view(p, "가상가"); await expect(p.locator("dialog.pv .mrp")).toHaveCount(2, LOAD); await stub(p);
  const t = await takers(rq), it = (await call(rq, "mockGet", { id: S.e })).items.math[0].id;
  await call(rq, "mockCell", { id: S.e, attempt_id: t.find((x) => x.name === "가상가")!.id, item_id: it, value: "8", from: 3 });
  await expect(p.locator('tr[data-stu] td.num', { hasText: "8.0" }).first()).toBeAttached(LOAD); await p.waitForTimeout(800);
  const a = await seen(p); await p.locator("dialog.pv").getByRole("button", { name: "인쇄", exact: true }).click(); await expect.poll(() => printed(p), LOAD).toHaveLength(1);
  console.log("[보이는 것]", JSON.stringify(a), "[찍힌 것]", JSON.stringify((await printed(p))[0])); expect(await printed(p)).toEqual([a]);
});

test("성적표: 점수의 답이 오기 전에 [인쇄]를 눌러도 친 점수가 든 종이가 찍힘", async ({ page: p, request: rq }) => {
  await fill(rq); const h = await typeThen(p, "성적표"); await view(p, "가상가"); await expect(p.locator("dialog.pv .mrp")).toHaveCount(2, LOAD); await stub(p);
  await p.locator("dialog.pv").getByRole("button", { name: "인쇄", exact: true }).click(); await p.waitForTimeout(1500); console.log("[답 전에 찍힌 것]", JSON.stringify(await printed(p)));
  h.open(); await h.done; await expect.poll(() => printed(p), LOAD).toHaveLength(1); expect((await printed(p))[0][0]).toContain("| 9");
});

test("성적표: 고른 학생 인쇄도 친 점수의 답을 기다렸다 찍음", async ({ page: p, request: rq }) => {
  await fill(rq); const h = await typeThen(p, "성적표"); await p.getByLabel("모두 고르기").check(); await stub(p);
  await p.getByRole("button", { name: /^고른 학생 인쇄/ }).click(); await p.waitForTimeout(1500); console.log("[답 전에 찍힌 것]", JSON.stringify(await printed(p)));
  h.open(); await h.done; await expect.poll(() => printed(p), LOAD).toHaveLength(1); const a = (await printed(p))[0]; expect(a).toHaveLength(4); expect(a[0]).toContain("| 9");
});

test("보내지 못해 보관 중인 점수가 있으면 인쇄 · 엑셀 전에 몇 칸이 빠지는지 묻고, [취소]하면 아무것도 나가지 않음", async ({ page: p, request: rq }) => {
  await fill(rq); await see(p, "input"); await expect(cell(p, "가상가")).toBeVisible(LOAD);
  await p.route((u) => u.href === API, (r) => ((r.request().postDataJSON() as J | null)?.action === "mockCell" ? r.abort() : r.fallback()));
  await cell(p, "가상가").fill("9"); await p.keyboard.press("Tab"); await expect(p.locator(".savest")).toHaveText("저장 안 됨", LOAD); await menu(p, "성적표"); await p.getByLabel("모두 고르기").check(); await stub(p);
  await p.getByRole("button", { name: /^고른 학생 인쇄/ }).click(); await p.waitForTimeout(1500);
  console.log("[알림]", JSON.stringify(await p.locator("#toasts").innerText()), "[물음]", JSON.stringify(await p.locator("dialog[open]").allInnerTexts()), "[찍힌 것]", JSON.stringify(await printed(p)));
  await expect(p.getByText(/저장하지 못한 점수 1칸/)).toBeVisible(); expect(await printed(p)).toEqual([]);
  await prShot(p, PR, "held_ask"); await prShot(p, PR, "held_ask_1280", 1280);
  const q = p.locator("dialog[open]"), no = async () => { await q.getByRole("button", { name: "취소" }).click(); await expect(q).toHaveCount(0); await p.waitForTimeout(800); }; await no(); expect(await printed(p)).toEqual([]);
  let down = 0; p.on("download", () => { down++; }); await menu(p, "종합성적"); await p.getByRole("button", { name: "엑셀로 내보내기" }).click(); await expect(q).toContainText("저장하지 못한 점수 1칸", LOAD); await no(); expect(down).toBe(0);
  await menu(p, "성적표"); await p.getByRole("button", { name: /^고른 학생 인쇄/ }).click(); await p.getByRole("button", { name: "그대로 인쇄" }).click(); await expect.poll(() => printed(p), LOAD).toHaveLength(1);
});

test("저장이 다 끝난 때에는 묻거나 알리지 않고 바로 나감(인쇄 · 엑셀)", async ({ page: p, request: rq }) => {
  await fill(rq); await see(p, "input"); await expect(cell(p, "가상가")).toBeVisible(LOAD); await cell(p, "가상가").fill("9"); await p.keyboard.press("Tab"); await expect(p.locator(".savest")).toHaveText("저장됨", LOAD);
  await menu(p, "성적표"); await p.getByLabel("모두 고르기").check(); await stub(p); await p.getByRole("button", { name: /^고른 학생 인쇄/ }).click(); await expect.poll(() => printed(p), { timeout: 3000 }).toHaveLength(1);
  await expect(p.locator("dialog[open]")).toHaveCount(0); await expect(p.getByText(/저장한 뒤/)).toHaveCount(0); expect((await printed(p))[0][0]).toContain("| 9");
  await menu(p, "종합성적"); const b = p.getByRole("button", { name: "엑셀로 내보내기" }); await expect(b).toBeEnabled(LOAD); const x = await xls(p, () => b.click()); await expect(p.locator("dialog[open]")).toHaveCount(0); await expect(p.getByText(/저장한 뒤/)).toHaveCount(0); expect(row(x, "가상가")).toContain(",9,");
});

test("종합성적 · 순위별 정리 · 시험 목록의 엑셀도 친 점수의 답을 기다렸다 내보냄", async ({ page: p, request: rq }) => {
  await fill(rq);
  for (const [name, btn, v] of [["종합성적", "엑셀로 내보내기", "9"], ["순위별 정리", "엑셀로 내보내기", "8"], ["시험 목록", "점수 엑셀 받기", "7"]]) {
    const h = await typeThen(p, name, v), b = (name === "시험 목록" ? p.getByRole("row", { name: /하나/ }) : p).getByRole("button", { name: btn }); await expect(b).toBeEnabled(LOAD); setTimeout(h.open, 2500);
    const x = await xls(p, () => b.click()); console.log(`[${name}]`, x.name, "|", row(x, "가상가")); await h.done; expect.soft(row(x, "가상가"), name).toContain(`,${v},`);
  }
});

test("두 시험 합산: 견줄 시험의 점수를 고치고 돌아오면 새 점수로 보이고, 엑셀도 그 점수", async ({ page: p, request: rq }) => {
  await fill(rq); await see(p, "total", "?w=sum", S.e2); const line = p.locator('table[aria-label="두 시험 합산 · 비교"] tbody tr', { hasText: "가상가" }); await expect(line).toBeVisible(LOAD); console.log("[처음]", (await line.innerText()).replace(/\s+/g, " "));
  await menu(p, "성적 입력"); await pick(p, S.e); await expect(cell(p, "가상가")).toHaveValue("3", LOAD); await cell(p, "가상가").fill("9"); await p.keyboard.press("Tab"); await expect(p.locator(".savest")).toHaveText("저장됨", LOAD);
  await pick(p, S.e2); await menu(p, "종합성적"); const tab = p.getByRole("tab", { name: "두 시험 합산 · 비교" }); await expect(tab).toBeVisible(LOAD); await tab.click(); await expect(line).toBeVisible(LOAD); await p.waitForTimeout(1500);
  console.log("[고친 뒤]", (await line.innerText()).replace(/\s+/g, " ")); const x = await xls(p, () => p.getByRole("button", { name: "엑셀로 내보내기" }).click()); console.log("[엑셀]", row(x, "가상가")); // 9 + 5 = 14(고치기 전 점수면 8)
  const [u, d = 1] = String((await call(rq, "mockGet", { id: S.e })).exam.conv.math).split("/").map(Number), want = (14 * u) / d, sum = (s: string) => s.split(/[\s,]+/).map(Number).some((n) => Math.abs(n - want) < 0.06); expect.soft(sum(await line.innerText()), "화면").toBe(true); expect(sum(row(x, "가상가")), "엑셀").toBe(true);
});

test("성적표: 센터로 거른 채 고르고 센터를 바꾸면 보이는 학생만 찍히고, 시험을 바꾸면 새 시험의 것만 찍힘", async ({ page: p, request: rq }) => {
  await fill(rq); await see(p, "report"); await p.getByLabel("모두 고르기").check(); await stub(p);
  const c = p.locator("select").filter({ has: p.locator("option", { hasText: "전체 센터" }) }).first(); await c.selectOption(S.c2);
  await p.getByRole("button", { name: "고른 학생 인쇄 (2명)" }).click(); await expect.poll(() => printed(p), LOAD).toHaveLength(1); expect((await printed(p))[0].map((x) => x.split(" | ")[1]).sort()).toEqual(["가상나", "가상라"]);
  const h = await late(p, "mockChanged"); await pick(p, S.e2); await h.got; await expect(p.getByRole("button", { name: /^고른 학생 인쇄/ })).toHaveCount(0); h.open(); await h.done; // 새 시험의 답 전에는 누를 것이 없음
  await expect(p.getByRole("button", { name: "고른 학생 인쇄", exact: true })).toBeDisabled(LOAD); await p.getByLabel("모두 고르기").check(); await p.getByRole("button", { name: "고른 학생 인쇄 (2명)" }).click();
  await expect.poll(() => printed(p), LOAD).toHaveLength(2); for (const x of (await printed(p))[1]) expect(x).toContain("가상 걷기 둘"); expect((await printed(p))[1].find((x) => x.includes("가상나"))).toContain("| 6");
});

test("성적표: PDF 를 만드는 사이 다음 학생으로 옮겨도 누른 때의 학생 이름으로 받음", async ({ page: p, request: rq }) => {
  await fill(rq); await see(p, "report"); await view(p, "가상가"); const v = p.locator("dialog.pv"); await expect(v.locator(".mrp")).toHaveCount(2, LOAD);
  const [d] = await Promise.all([p.waitForEvent("download", LOAD), (async () => { await v.getByRole("button", { name: "PDF로 저장" }).click(); await p.keyboard.press("ArrowRight"); })()]);
  expect(d.suggestedFilename()).toContain("가상가"); await expect(v.locator(".pv-who")).not.toContainText("가상가");
});

test("엑셀로 내보내기: 센터로 거른 채 누르면 보이는 학생만, 파일 이름에도 그 센터", async ({ page: p, request: rq }) => {
  await fill(rq);
  for (const tab of ["total", "rank"]) {
    await see(p, tab, `?c=${encodeURIComponent(S.c2)}`); await onTab(p, tab === "total" ? "종합성적" : "순위별 정리"); const b = p.getByRole("button", { name: "엑셀로 내보내기" }); await expect(b).toBeEnabled(LOAD); const x = await xls(p, () => b.click());
    expect.soft(x.name).toContain(S.c2); expect.soft(row(x, "가상가"), tab).toBe(""); expect.soft(row(x, "가상나"), tab).not.toBe("");
  }
});

test("모의고사 설정: 배점의 답을 기다리는 사이 다른 시험으로 옮겨 같은 자리를 고쳐도 저마다 제 시험에", async ({ page: p, request: rq }) => {
  await see(p, "settings"); const max = p.locator("tr[data-item] input[aria-label*='배점'], input[aria-label*='배점']").first(); await expect(max).toBeVisible(LOAD); const h = await late(p, "mockItemCell");
  await max.fill("7"); await p.keyboard.press("Tab"); await h.got; await pick(p, S.e2); await expect(p.getByTestId("setup-exam")).toContainText("둘"); await expect(max).toHaveValue("10", LOAD); await max.fill("8"); await p.keyboard.press("Tab"); h.open(); await h.done;
  const m = async (id: number) => (await call(rq, "mockGet", { id })).items.math.map((x: J) => x.max).join(); await expect.poll(() => m(S.e2), LOAD).toBe("8,10"); expect(await m(S.e)).toBe("7,10"); await p.waitForTimeout(1500); await expect.soft(max).toHaveValue("8"); await expect.soft(p.getByText(/다른 분/)).toHaveCount(0);
});

test("바뀐 내역: 시험을 잇달아 고르면 늦게 온 앞 시험의 줄이 아니라 마지막에 고른 시험의 줄이 보임", async ({ page: p, request: rq }) => {
  await fill(rq); await see(p, "input"); await p.getByRole("button", { name: "바뀐 내역" }).click(); const box = p.getByLabel("바뀐 내역을 볼 시험"), t = p.getByRole("table", { name: "바뀐 내역" }); await expect(t).toBeVisible(LOAD);
  const h = await late(p, "mockLog"); await box.selectOption(String(S.e2)); await h.got; await box.selectOption(String(S.e)); await expect(t).toContainText("빈칸 → 3", LOAD); h.open(); await h.done; await p.waitForTimeout(800); await expect(t).toContainText("빈칸 → 3"); await expect(t).not.toContainText("빈칸 → 5");
});
