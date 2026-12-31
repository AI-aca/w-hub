// 모의고사: 이름이 같은 학생을 화면마다 같은 글로 가르고(첫째도 '(1)'), 내보낸 엑셀을 그대로 다시 올리면 점수가 제 학생에게 간다. 이름 찾기는 새 꼴 · 옛 꼴 · 이름만 모두 알아듣고, 여럿이면 고르지 않는다.
//   자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 mock_same_name/.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = base.configure({ timeout: 25_000 });
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 20_000 });
const S: J = {}, shot = shooter("mock_same_name"), ED = "sn-adm@test.kr";
const call = (a: string, b: J = {}, tk = S.owner): Promise<J> => apiCall(S.rq, a, b, tk, "weiz");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shown = ["쌍둥이 (1)", "쌍둥이 (2)", "쌍둥이 (3)", "학교쌍 (가상가중)", "학교쌍 (가상나중)", "홀로가상"];

/** '학교' 칸이 따로 있는 표에서 이름 / 학교 */
const inCol = ["쌍둥이 (1) / 가상가중", "쌍둥이 (2) / 가상가중", "쌍둥이 (3) / 가상가중", "학교쌍 / 가상가중", "학교쌍 / 가상나중", "홀로가상 / 가상가중"], PR = 891;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'");
  S.rq = await rqNew.newContext();
  S.owner = await token(S.rq, "owner@test.kr", "원장");
  await token(S.rq, ED); await call("userSave", { email: ED, name: "가상다샘", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin" }] });
  const center_id = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  S.ids = [];
  for (const [name, name_no, school_name] of [["쌍둥이", 0, "가상가중"], ["쌍둥이", 1, "가상가중"], ["쌍둥이", 2, "가상가중"], ["학교쌍", 0, "가상가중"], ["학교쌍", 1, "가상나중"], ["홀로가상", 0, "가상가중"]] as const) {
    S.ids.push((await call("studentSave", { name, name_no, school_name, center_id })).id);
  }
  S.e = (await call("mockCreate", { school_year: 2026, round: 1, title: "가상 쌍둥 모의" })).id;
  const g = await call("mockGet", { id: S.e });
  await call("mockItemAdd", { id: S.e, subject: "math", items: [{ no: "1", area: g.exam.areas.math[0], max: 10 }] });
  const t = await call("mockTakerAdd", { id: S.e, student_ids: S.ids });
  for (const [i, id] of (S.ids as string[]).entries()) await call("mockCell", { id: S.e, attempt_id: t.takers.find((x: J) => x.student_id === id).id, item_id: t.items.math[0].id, value: i + 1, from: null });
});
test.afterAll(() => S.rq?.dispose());

test("성적 입력 표: 첫째도 (1), 학교가 다르면 학교 · 바뀐 내역도 같은 글", async ({ page }) => {
  await openAs(page, ED, `/#/weiz/mock/${S.e}/input`, 60_000);
  for (const [i, n] of shown.entries()) await expect(page.getByLabel(`${n} 수학 1번`)).toHaveValue(String(i + 1), { timeout: 60_000 });
  // 이름 칸에는 번호만, 학교는 센터 다음 칸(읽어 주는 이름 · 바뀐 내역은 학교까지)
  const tb = page.getByRole("table", { name: "모의고사 성적", exact: true });
  expect((await tb.locator("thead tr").first().locator("th").allInnerTexts()).slice(0, 5).map((x) => x.trim())).toEqual(["번호", "이름", "센터", "학교", "학년"]);
  expect(await tb.locator("thead tr").evaluateAll((trs) => trs.slice(2).map((tr) => (tr as HTMLTableRowElement).cells.length)), "만점 · 평균 줄도 칸 수가 같음").toEqual(Array(2).fill(await tb.locator("tbody tr").first().locator("td").count()));
  expect((await tb.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [1, 3].map((c) => (tr as HTMLTableRowElement).cells[c].innerText.trim()).join(" / ")))).sort()).toEqual([...inCol].sort());
  await shot(page, "1_성적입력"); await prPhoto(page, PR, "mock-input"); await prPhoto(page, PR, "mock-input-1280", 1280);
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const d = page.getByRole("dialog"); for (const n of shown) await expect(d).toContainText(n);
});

/** 시험 목록에서 엑셀을 고르고 미리 보기까지 */
async function pick(page: Page, bytes: Uint8Array, name: string): Promise<void> {
  await page.getByLabel("가져올 엑셀 파일").setInputFiles({ name, mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(bytes) });
}
test("내보낸 엑셀: 맨 오른쪽이 학생 번호 칸 · 그대로 다시 올리면 제 학생에게 · 번호와 이름이 어긋나거나 번호 없는 괄호 숫자면 까닭과 함께 막음", async ({ page }) => {
  await openAs(page, ED, "/#/weiz/mock/0/manage", 60_000);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "점수 엑셀 받기" }).first().click()]);
  const sheets = await readXlsx(new Uint8Array(readFileSync(await dl.path()))), A = sheets[0].rows as unknown[][], head = A[1].findIndex((x) => x === "학생 번호(고치지 마세요)");
  expect(head).toBe(Math.max(...A.map((r) => r.length)) - 1);
  expect(A[1][head - 1], "학생 번호 바로 앞이 학교 칸").toBe("학교");
  expect(A.slice(6).map((r) => [`${r[1]} / ${r[head - 1]}`, r[head]]).sort()).toEqual(inCol.map((n, i) => [n, S.ids[i]]).sort());
  const made = (round: number, fix: (rows: unknown[][]) => void) => {
    const s = structuredClone(sheets) as { name: string; rows: unknown[][] }[];
    for (const x of s) { x.name = x.name.replace("1차", `${round}차`); x.rows = x.rows.map((r) => r.map((v) => (typeof v === "string" ? v.replace("1차", `${round}차`) : v))); }
    fix(s[0].rows); return xlsxBytes(s as Parameters<typeof xlsxBytes>[0]);
  };
  await pick(page, await made(2, () => {}), "가상 2차.xlsx");
  await page.getByRole("button", { name: "가져오기 실행" }).click();
  await page.locator("dialog").getByRole("button", { name: "가져오기" }).click();
  await expect(page.locator("#toasts")).toContainText("1개 파일을 가져왔습니다");
  const e2 = ((await call("mockList")).rows as J[]).find((e) => e.round === 2)!, g = await call("mockGet", { id: e2.id });
  expect(Object.fromEntries((g.takers as J[]).map((t) => [t.student_id, t.m[0]]))).toEqual(Object.fromEntries((S.ids as string[]).map((id, i) => [id, i + 1])));
  await pick(page, await made(3, (rows) => { const r = rows.find((x) => x[1] === "쌍둥이 (1)")!; r[1] = "쌍둥이 (2)"; const q = rows.find((x) => x[1] === "쌍둥이 (3)")!; q[head] = ""; }), "가상 3차.xlsx");
  const main = page.locator(".main");
  await expect(main).toContainText("그 학생 번호는 쌍둥이 (1) 학생입니다"); await expect(main).toContainText("괄호 숫자가 붙은 이름은 학생 번호 칸이 있어야");
  await page.getByText("그 학생 번호는 쌍둥이 (1) 학생입니다").scrollIntoViewIfNeeded(); await shot(page, "2_가져오기_막힘");
});

test("성적 추이의 이름 찾기: 새 꼴 · 옛 꼴로 한 명 · 여럿이면 고르지 않고 알림", async ({ page }) => {
  await openAs(page, ED, `/#/weiz/mock/${S.e}/trend`, 60_000);
  const box = page.getByLabel("학생 이름 검색"), now = page.getByLabel("학생", { exact: true });
  const go = async (q: string) => { await box.fill(q); await box.press("Enter"); await box.blur(); };
  await go("쌍둥이 (2)"); await expect(now).toHaveValue(S.ids[1]);
  await go("쌍둥이2"); await expect(now).toHaveValue(S.ids[2]); // 옛 꼴 = 저장된 번호 2 = 셋째
  await go("학교쌍(가상나중)"); await expect(now).toHaveValue(S.ids[4]);
  await go("쌍둥이"); await expect(page.locator("#toasts")).toContainText("쌍둥이 학생이 3명입니다"); await expect(now).toHaveValue(S.ids[4]);
});

test("표 넷(종합성적 · 순위별 정리 · 두 시험 합산 · 성적표 목록)과 엑셀: 학교 칸이 센터 다음에 있고 이름 옆에는 학교를 다시 붙이지 않음(번호만)", async ({ page }) => {
  // 이름 칸은 번호만, 학교는 학교 칸
  const want = [["쌍둥이 (1)", "가상가중"], ["쌍둥이 (2)", "가상가중"], ["쌍둥이 (3)", "가상가중"], ["학교쌍", "가상가중"], ["학교쌍", "가상나중"], ["홀로가상", "가상가중"]].map((x) => x.join(" / ")).sort();
  const g = await call("mockGet", { id: S.e });
  expect(Object.fromEntries((g.takers as J[]).map((t) => [t.student_id, t.school])), "서버 답의 학교").toEqual(Object.fromEntries((S.ids as string[]).map((id, i) => [id, i === 4 ? "가상나중" : "가상가중"])));
  if (!((await call("mockList")).rows as J[]).some((e) => e.round === 2)) { // 두 시험 합산에 쓸 둘째 시험(위 시험이 가져온 것이 없을 때)
    const id = (await call("mockCreate", { school_year: 2026, round: 2, title: "가상 쌍둥 모의 둘째" })).id, e = await call("mockGet", { id });
    await call("mockItemAdd", { id, subject: "math", items: [{ no: "1", area: e.exam.areas.math[0], max: 10 }] });
    const t = await call("mockTakerAdd", { id, student_ids: S.ids });
    for (const x of t.takers as J[]) await call("mockCell", { id, attempt_id: x.id, item_id: t.items.math[0].id, value: 5, from: null });
  }
  for (const [to, aria, name] of [["total", "종합성적", "이름"], ["rank", "순위별 정리", "이름"], ["total?w=sum", "두 시험 합산 · 비교", "이름"], ["report", "성적표 학생 목록", "학생"]] as const) {
    if (aria === "종합성적") await openAs(page, ED, `/#/weiz/mock/${S.e}/${to}`, 60_000); else await page.goto(`/#/weiz/mock/${S.e}/${to}`);
    const tb = page.getByRole("table", { name: aria, exact: true });
    await expect(tb.locator("tbody tr"), aria).toHaveCount(6);
    const heads = (await tb.locator("thead tr").first().locator("th").allInnerTexts()).map((x) => x.replace(/[▲▼\s]/g, "")), at = heads.indexOf(name);
    expect(heads.slice(at, at + 4), `${aria} 칸 차례`).toEqual([name, "센터", "학교", "학년"]);
    const got = await tb.locator("tbody tr").evaluateAll((trs, i) => trs.map((tr) => [i, i + 2].map((c) => (tr as HTMLTableRowElement).cells[c].innerText.trim()).join(" / ")), at);
    expect(got.sort(), `${aria} 이름 · 학교`).toEqual(want);
    await shot(page, `3_학교칸_${aria.replace(/[ ·]+/g, "")}`);
    const pic = { "종합성적": "total", "순위별 정리": "rank", "두 시험 합산 · 비교": "pair", "성적표 학생 목록": "report-list" }[aria];
    await prPhoto(page, 866, pic); await prPhoto(page, 866, `${pic}-1280`, 1280);
    if (aria === "순위별 정리") { // 1280 에서도 옆으로 밀지 않고 환산 총점까지 보임(총괄 12-31) — 검사 기계의 넓은 글꼴 포함
      const w0 = page.viewportSize()!; await page.setViewportSize({ width: 1280, height: 800 });
      for (const wide of process.env.CI ? ["0"] : ["0", ".08em"]) { // 글꼴 폭이 PC 마다 달라 글자 사이를 넓힌 것으로도 잰다. 검사 기계(CI)는 글꼴이 이미 넓어 그대로만
        const st = await page.addStyleTag({ content: `main *{letter-spacing:${wide}}` });
        await expect.poll(() => tb.evaluate((el) => { const b = el.closest(".gridwrap")!; return b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().right - (el as HTMLTableElement).tBodies[0].rows[0].cells[17].getBoundingClientRect().right <= 3; }), { message: `1280 순위별 정리(글자 사이 ${wide}): 표가 넘치지 않고 오른쪽에 빈 칸도 없음` }).toBe(true);
        await st.evaluate((x) => (x as Element).remove());
      }
      await prPhoto(page, 944, "rank-1280", 1280); await prPhoto(page, 944, "rank"); await page.setViewportSize(w0);
    }
    if (aria === "성적표 학생 목록") continue; // 엑셀이 없는 화면
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "엑셀로 내보내기" }).click()]);
    const rows = (await readXlsx(new Uint8Array(readFileSync(await dl.path()))))[0].rows.map((r) => r.map(String)), x = rows[0].indexOf("이름");
    expect(rows[0].slice(x, x + 4), `${aria} 엑셀 칸 차례`).toEqual(["이름", "센터", "학교", "학년"]);
    expect(rows.slice(1).map((r) => [r[x], r[x + 2]].join(" / ")).sort(), `${aria} 엑셀 이름 · 학교`).toEqual(want);
  }
});

test("성적표 종이: 이름에는 학교를 붙이지 않고 따로 적음 · 이름이 겹치지 않는 학생의 종이는 그대로", async ({ page }) => {
  await openAs(page, ED, `/#/weiz/mock/${S.e}/report`, 60_000);
  for (const [who, name, school] of [["학교쌍 (가상나중)", "학교쌍", "가상나중"], ["홀로가상", "홀로가상", ""]] as const) {
    await page.getByRole("button", { name: `${who} 성적표 보기`, exact: true }).click();
    const pv = page.locator("dialog.pv"), id = pv.locator(".mrp .who .id").first();
    await expect(id.locator(".v")).toHaveText(name); await expect(id.locator("[data-school]")).toHaveCount(school ? 1 : 0);
    if (school) { await expect(id.locator("[data-school]")).toHaveText(school); await expect(pv.locator(".mrp .foot").first()).toContainText(`${school} · ${name}`); await prPhoto(page, PR, "paper"); }
    await page.keyboard.press("Escape"); await expect(pv).toHaveCount(0);
  }
});
