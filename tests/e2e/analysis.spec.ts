// 내신 › 기출 분석 화면 시험:
//   문항 입력(자동 저장·빈 줄·단원 목록·충돌 창·연결 끊김·3번 실패·바뀐 내역 옆 창·되돌리기·엑셀로 올리기·존칭·오타 검사) ·
//   문항 리포트(새로 고침 유지·범례 색·이미지/PDF 저장) · 출제 통계(이미지 저장) · 기출 시험 목록(table.t·문항 입력 이동) ·
//   내신 설정(과목 순서 ↑↓·선택 목록 자동 저장·학원 표시 이름 자동 저장) · 열람 권한 · 영역 꺼짐.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Download, type Locator, type Page } from "@playwright/test";
import { conflictLook } from "./conflict_kit";
import { expectBad, expectSaved, loginAs, prepare, resetDb } from "./fixtures";
import { naesinYear } from "./naesin_year";
import { API, SIGN, WEB } from "./urls";
import { closeChecks, type DlgCase, saveChecks } from "./dlg_checks";
import { auditPrint, savedPdf } from "./print_audit";
import { prPhoto } from "./pr_photo";
import { prShot } from "./pr_shot";
import { linesInSvg, sameLines, takeSaved, watchSaved } from "./saved_lines";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const PRINT_OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`;
/** 공용 틀 [보기·인쇄](paper-rest-117): 보기 창 종이 1장(제목) · 잘림·옆 넘침 없음 · [인쇄] = 그 종이만 인쇄 자리로. 저장한 그림과 같은지는 analysis_one_look.spec.ts */
async function paperOpen(page: Page, btn: import("@playwright/test").Locator, title: string, shotName: string) {
  await btn.click();
  const pv = page.locator("dialog.pv");
  await expect(pv.locator(".paper")).toHaveCount(1);
  await expect(pv.locator(".paper-title")).toHaveText(title);
  await expect(pv.locator(".paper.over")).toHaveCount(0);
  expect(await pv.locator(".paper .paper-b").evaluate((b) => b.scrollWidth <= b.clientWidth + 1), "종이 옆으로 넘친 것 없음").toBe(true);
  // 문항 표의 긴 난이도·형태·유형은 칸에서 잘리지 않고 줄을 바꾼다(둘러보기 12-17 — 칸 너비 상한을 넘으면 잘렸다)
  expect(await pv.locator(".ana-paper .rp-q td.nw").evaluateAll((ts) => ts.filter((t) => t.scrollWidth > t.clientWidth + 1).map((t) => t.textContent)), "문항 표 칸 잘림 없음").toEqual([]);
  if (shots) await pv.screenshot({ path: `${shots}/${shotName}.png` });
  await page.evaluate(() => { window.print = () => {}; });
  await pv.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.locator("#paper-print .paper.ana-paper")).toHaveCount(1);
  await expect(page, "인쇄 창 PDF 파일 이름 = 출력물 이름(둘러보기 12-17)").toHaveTitle(new RegExp(`^${title} `));
  await auditPrint(page, PRINT_OUT, `A_내신_${title.replace(/\s+/g, "")}`, { allowPages: 1 }); // 인쇄물 점검(A4 미리보기)
  await page.evaluate(() => { if (document.getElementById("paper-print")) dispatchEvent(new Event("afterprint")); });
  return pv;
}
const closePv = async (page: Page) => { await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click(); await expect(page.locator("dialog.pv")).toHaveCount(0); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = naesinYear; // 화면이 처음 여는 학년도(3월에 넘어감)
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 분석 화면 열고 소라 · 학년도 · 문항중 · 2학년 · 1학기 중간 고르기 */
async function open(page: Page, email: string, tab = "input", exam = true) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/weiz/analysis/${tab}`);
  await page.getByLabel("센터", { exact: true }).selectOption({ label: "송도" });
  await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = page.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "문항중" }).getAttribute("value"))!);
  await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  if (exam) await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
}
const key = () => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });

test("준비: 분석 영역 켜기·계정(관리·입력·열람)·과목·학교·선택 목록", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'analysis'`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.c = Object.fromEntries(centers.map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  for (const [e, role] of [["an-adm@test.kr", "admin"], ["an-ed@test.kr", "editor"], ["an-ed2@test.kr", "editor"], ["an-vw@test.kr", "viewer"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "analysis", role, center_ids: null }] });
  }
  const cid = S.cid = S.c["weiz:송도"];
  await call(request, S.owner, "naesinSubjectSave", { center_id: cid, name: "수학", layout: "basic", sort: 10 });
  await call(request, S.owner, "naesinSubjectSave", { center_id: cid, name: "과학", layout: "basic", sort: 20 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '문항중', '중')`);
  const boot = await call(request, S.owner, "naesinPick", { area: "analysis" });
  S.school = (boot.schools as J[]).find((s) => s.name === "문항중")!.id;
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["qtype", ["계산", "추론", "개념"]], ["difficulty", ["상", "중", "하"]],
    ["unit", ["[중2] 수와 식 (22개정)", "[중2] 일차함수 (22개정)", "[중1] 정수 (22개정)"]]] as [string, string[]][]) {
    await call(request, S.owner, "anaCodesSave", { kind, subject: "수학", level: "중", names });
  }
});

test("문항 입력(자동 저장): 새 시험 5빈줄 → 값 넣으면 자동 저장(단원 목록은 그 학년·개정만) · 공용 저장 표시 · 시험 점", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.locator("h1")).toHaveText("문항 입력");
  await expect(main.getByRole("button", { name: "+ 1문항" })).toBeVisible();
  await expect(main.getByRole("button", { name: "+ 5문항" })).toBeVisible();
  await expect(main.getByRole("table", { name: "문항 입력 표" }).locator("tbody tr")).toHaveCount(5);
  await expect(main.getByLabel("1번째 줄 단원").locator("option")).toHaveText(["", "[중2] 수와 식 (22개정)", "[중2] 일차함수 (22개정)"]);
  await main.getByLabel("1번째 줄 형태").selectOption("객관식");
  await expectSaved(page);
  await main.getByLabel("1번째 줄 유형").selectOption("계산");
  await main.getByLabel("1번째 줄 단원").selectOption("[중2] 일차함수 (22개정)");
  await main.getByLabel("1번째 줄 난이도").selectOption("상");
  await main.getByLabel("1번째 줄 세부 내용").fill("기울기 구하기");
  await main.getByLabel("1번째 줄 세부 내용").blur();
  await expectSaved(page);
  await main.getByLabel("문항 분석 총평").fill("기본 개념 위주의 시험입니다.");
  await main.getByLabel("문항 분석 총평").blur();
  await expectSaved(page);
  await expect(page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" })).toHaveAttribute("title", "1문항 · 총평");
  // 캐시 즉시 반영 확인(검수 중간-4): 총평 저장 직후 기출 시험 목록·내신 설정에서 바로 반영됨
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "기출 시험 목록", exact: true }).click();
  await expect(page.locator(".main table.t tbody tr").first()).toContainText("있음");
  await shot(page, "91_분석_문항입력_자동저장");
});

test("문항 입력 동시 수정 충돌 창(내 값으로 바꾸기 / 그대로 두기) 및 바뀐 내역 옆 창 되돌리기", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("기울기 구하기");
  // 다른 분이 같은 칸을 먼저 수정
  const other = await token(request, "an-ed2@test.kr");
  const sh = await call(request, other, "anaSheet", key());
  const q1 = sh.questions[0];
  await call(request, other, "anaCell", { id: sh.paper.id, q_id: q1.id, field: "content", value: "다른 분 문항", from: "기울기 구하기" });
  // 내가 옛 값을 보던 상태에서 수정 → 충돌 창
  await main.getByLabel("1번째 줄 세부 내용").fill("내가 고친 문항");
  await main.getByLabel("1번째 줄 세부 내용").blur();
  const dlg = page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
  await expect(dlg).toContainText("다른 분 문항");
  await dlg.getByRole("button", { name: "그대로 두기" }).click();
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("다른 분 문항");
  // 바뀐 내역 옆 창 → 최근 변경 되돌리기
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const drawer = page.getByRole("dialog", { name: "바뀐 내역" });
  await expect(drawer.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr").first()).toContainText("다른 분 문항");
  await drawer.getByRole("button", { name: "되돌리기" }).first().click();
  await page.getByRole("dialog", { name: "되돌리기" }).getByRole("button", { name: "되돌리기" }).click();
  await expect(page.locator("#toasts")).toContainText("되돌렸습니다");
  await drawer.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("기울기 구하기");
});

test("문항 입력 충돌 창을 ✕ 로 닫으면 '그대로 두기'와 같고 다음 충돌 창도 뜸", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const box = page.locator(".main").getByLabel("1번째 줄 세부 내용"), dlg = page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
  await expect(box).toHaveValue("기울기 구하기");
  const other = await token(request, "an-ed2@test.kr"), sh = await call(request, other, "anaSheet", key());
  const put = (value: string, from: string) => call(request, other, "anaCell", { id: sh.paper.id, q_id: sh.questions[0].id, field: "content", value, from });
  await put("다른 분 첫째", "기울기 구하기");
  await box.fill("내 첫째");
  await box.blur();
  await expect(dlg).toContainText("다른 분 첫째");
  await conflictLook(page, dlg);
  await dlg.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(box).toHaveValue("다른 분 첫째");
  await put("다른 분 둘째", "다른 분 첫째");
  await box.fill("기울기 구하기"); // 뒤 시험이 보는 처음 값
  await box.blur();
  await expect(dlg, "앞 창을 닫은 뒤에도 뜸").toContainText("다른 분 둘째");
  await dlg.getByRole("button", { name: /^내 값.*으로 바꾸기$/ }).click();
  await expect.poll(async () => (await call(request, other, "anaSheet", key())).questions[0].content).toBe("기울기 구하기");
});

test("문항 입력 저장 끊김·서버 오류 3번 실패 → [저장 안 됨] 눌러 다시 보내기", async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("기울기 구하기");
  let fail500 = true;
  await page.route("**/api", async (r) => {
    const body = String(r.request().postData() ?? "");
    if (!fail500 || !body.includes("\"anaCell\"")) return r.fallback();
    await r.fulfill({ status: 500, json: { ok: false, error: "서버 오류", code: "server" } });
  });
  await main.getByLabel("1번째 줄 번호").fill("오류 보관 번호");
  await main.getByLabel("1번째 줄 번호").blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장 안 됨");
  await expectBad(main.getByLabel("1번째 줄 번호")); // 보관 중인 칸
  // 5초마다 재시도하여 3번 실패하면 멈춤 → 수동 [저장 안 됨] 클릭으로 복구
  await expect(page.locator("#toasts")).toContainText("3번 실패", { timeout: 20_000 });
  fail500 = false;
  await page.locator(".hsave button.savest").click();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 10_000 });
  await expect(main.getByLabel("1번째 줄 번호")).toHaveValue("오류 보관 번호");
  await page.unroute("**/api");
});

// 항목 128: 새 줄의 보낸 화면 열쇠가 화면을 열 때마다 1부터 다시 세어져(b1·b2…) 새로 고침 뒤 넣은 새 줄을 서버가 '앞서 넣은 줄의 다시 보내기'로 보고
//   어제 넣은 줄을 돌려주던 흠 — 쓴 글이 사라지고 '자동 저장됨'이 떴다. 열쇠를 무작위로 바꾼 뒤에는 새 줄이 그대로 들어간다.
test("새로 고침한 뒤 넣은 새 줄: 앞서 넣은 줄로 바뀌지 않고 쓴 글 그대로 저장", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("기울기 구하기");
  const keys: string[] = [];
  await page.route("**/api", (r) => { const b = r.request().postDataJSON(); if (b?.action === "anaRowAdd") keys.push(String(b.client_key)); return r.fallback(); });
  await main.getByRole("button", { name: "+ 1문항" }).click(); // 전에는 이 빈 줄의 열쇠가 1번째 줄을 넣을 때 쓴 열쇠(b1)와 같았다
  await main.getByLabel("2번째 줄 세부 내용").fill("새로 고침 뒤 넣은 문항");
  await main.getByLabel("2번째 줄 세부 내용").blur();
  await expectSaved(page);
  await expect(main.getByLabel("2번째 줄 세부 내용")).toHaveValue("새로 고침 뒤 넣은 문항");
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("기울기 구하기");
  expect(keys).toHaveLength(1);
  expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
  const tk = await token(request, "an-ed@test.kr");
  const sh = await call(request, tk, "anaSheet", key());
  expect(sh.questions.map((q: J) => q.content)).toEqual(["기울기 구하기", "새로 고침 뒤 넣은 문항"]);
  await page.unroute("**/api");
  // 다음 시험(엑셀 올리기 → 되돌리기 뒤 1문항)이 보는 상태로 돌려 둔다
  await call(request, tk, "anaRowDelete", { id: sh.paper.id, q_id: sh.questions[1].id });
});

// 검수 지적 3: 새 줄 첫 칸 저장이 오가는 사이(또는 응답을 못 받은 뒤) 둘째 칸을 넣어도 둘째 칸 글이 사라지지 않고, 저장되기 전에는 '저장됨'이 아님
test("새 줄 연속 입력: 넣는 사이 쓴 칸·응답을 못 받은 뒤 쓴 칸 모두 저장(한 줄)", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("기울기 구하기");
  const tk = await token(request, "an-ed@test.kr");
  const sheet = async () => (await call(request, tk, "anaSheet", key())) as J;
  // (1번째 줄은 앞 시험들이 고친 상태 그대로 — 새로 넣은 줄만 본다)
  // ① 넣는 사이(응답이 늦음) 둘째 칸을 씀
  let mode: "slow" | "lose" | "" = "slow";
  const adds: string[] = [];
  await page.route("**/api", async (r) => {
    const b = r.request().postDataJSON();
    if (b?.action !== "anaRowAdd" || !mode) return r.fallback();
    adds.push(String(b.client_key));
    const res = await r.fetch();
    if (mode === "lose") return r.abort();
    await new Promise((ok) => setTimeout(ok, 1500));
    return r.fulfill({ response: res });
  });
  await main.getByRole("button", { name: "+ 1문항" }).click();
  await main.getByLabel("2번째 줄 세부 내용").fill("가상 연속 첫 칸");
  await main.getByLabel("2번째 줄 세부 내용").blur();
  await main.getByLabel("2번째 줄 번호").fill("가상 연속 둘째 칸");
  await main.getByLabel("2번째 줄 번호").blur();
  await expect.poll(async () => (await sheet()).questions.slice(1).map((q: J) => [q.content, q.no]), { timeout: 15_000 })
    .toEqual([["가상 연속 첫 칸", "가상 연속 둘째 칸"]]);
  await expectSaved(page);
  await expect(main.getByLabel("2번째 줄 번호")).toHaveValue("가상 연속 둘째 칸");
  expect(adds).toHaveLength(1);
  // ② 새 줄의 응답을 못 받음(서버는 넣음) → '저장됨'이 아님 → 다른 칸을 쓰면 같은 열쇠로 다시 가고(exists) 그 칸은 고침으로 이어 저장
  mode = "lose"; adds.length = 0;
  await main.getByRole("button", { name: "+ 1문항" }).click();
  await main.getByLabel("3번째 줄 세부 내용").fill("가상 잃은 첫 칸");
  await main.getByLabel("3번째 줄 세부 내용").blur();
  await expect.poll(async () => (await sheet()).questions.length).toBe(3);
  await expect(page.locator(".hsave .savest")).not.toHaveText("저장됨");
  await expect(main.getByLabel("3번째 줄 세부 내용")).toHaveValue("가상 잃은 첫 칸");
  mode = "";
  await main.getByLabel("3번째 줄 번호").fill("가상 잃은 뒤 둘째 칸");
  await main.getByLabel("3번째 줄 번호").blur();
  await expect.poll(async () => (await sheet()).questions.slice(1).map((q: J) => [q.content, q.no]), { timeout: 15_000 })
    .toEqual([["가상 연속 첫 칸", "가상 연속 둘째 칸"], ["가상 잃은 첫 칸", "가상 잃은 뒤 둘째 칸"]]);
  await expectSaved(page);
  await expect(main.getByLabel("3번째 줄 번호")).toHaveValue("가상 잃은 뒤 둘째 칸");
  expect(adds).toHaveLength(1);
  await page.unroute("**/api");
  // 다음 시험이 보는 상태(1문항)로 돌려 둔다
  const sh = await sheet();
  for (const q of sh.questions.slice(1).reverse()) await call(request, tk, "anaRowDelete", { id: sh.paper.id, q_id: q.id });
});

// 새 줄이 저장되는 사이 다른 칸을 치고 있으면 커서 · 치던 글(끝 띄어쓰기까지)이 그대로 이어진다(내신 새 줄 일의 같은 꼴, 12-27)
for (const ms of [150, 600]) {
  test(`새 줄 이어 치기(답 ${ms}ms): 세부 내용 → 번호를 한 글자씩 치는 동안 답이 와도 띄어쓰기가 안 잘리고 새로 고쳐도 그대로`, async ({ page, request }) => {
    test.setTimeout(60_000);
    await open(page, "an-ed@test.kr");
    const main = page.locator(".main"), tk = await token(request, "an-ed@test.kr");
    await page.route("**/api", async (r) => {
      if (!["anaRowAdd", "anaCell"].includes(r.request().postDataJSON()?.action)) return r.fallback();
      const res = await r.fetch();
      await new Promise((ok) => setTimeout(ok, ms));
      return r.fulfill({ response: res });
    });
    await main.getByRole("button", { name: "+ 1문항" }).click();
    await main.getByLabel("2번째 줄 세부 내용").fill("가상 이어 치기");
    await main.getByLabel("2번째 줄 번호").click(); await page.keyboard.press("ControlOrMeta+a"); // 새 줄에는 다음 번호가 적혀 있다
    for (const ch of "가 나 다 라 마 바") { await page.keyboard.type(ch); await page.waitForTimeout(80); }
    await expect(main.getByLabel("2번째 줄 번호")).toBeFocused();
    await expect(main.getByLabel("2번째 줄 번호")).toHaveValue("가 나 다 라 마 바");
    await main.getByLabel("2번째 줄 번호").blur();
    await expectSaved(page);
    await expect.poll(async () => (await call(request, tk, "anaSheet", key())).questions.slice(1).map((q: J) => [q.content, q.no])).toEqual([["가상 이어 치기", "가 나 다 라 마 바"]]);
    await page.reload();
    await expect(main.getByLabel("2번째 줄 번호")).toHaveValue("가 나 다 라 마 바", { timeout: 15_000 });
    await page.unrouteAll({ behavior: "ignoreErrors" });
    const sh = await call(request, tk, "anaSheet", key()); // 다음 시험이 보는 상태(1문항)로
    await call(request, tk, "anaRowDelete", { id: sh.paper.id, q_id: sh.questions[1].id });
  });
}

// 빈 줄 여럿을 이어서 채우면(윗줄 답이 오기 전에 아랫줄) 화면은 차례대로인데 새로 고치면 순서가 뒤섞였다 — '바로 위 저장된 줄'이 아직 안 온 윗줄을 건너뜀(12-27)
for (const ms of [150, 600]) {
  test(`빈 줄 다섯을 이어서 채움(답 ${ms}ms): 새로 고쳐도 친 차례 그대로 · 한 줄씩만 들어감`, async ({ page, request }) => {
    test.setTimeout(90_000);
    await open(page, "an-ed@test.kr");
    const main = page.locator(".main"), tk = await token(request, "an-ed@test.kr"), want = [1, 2, 3, 4, 5].map((i) => `가상 차례 ${i}`);
    const sheet = async () => (await call(request, tk, "anaSheet", key())) as J;
    await page.route("**/api", async (r) => {
      if (r.request().postDataJSON()?.action !== "anaRowAdd") return r.fallback();
      const res = await r.fetch();
      await new Promise((ok) => setTimeout(ok, ms));
      return r.fulfill({ response: res });
    });
    await main.getByRole("button", { name: "+ 5문항" }).click();
    for (const [i, w] of want.entries()) { await main.getByLabel(`${i + 2}번째 줄 세부 내용`).fill(w); await main.getByLabel(`${i + 2}번째 줄 세부 내용`).blur(); }
    await expect.poll(async () => (await sheet()).questions.length, { timeout: 30_000 }).toBe(6);
    await expectSaved(page);
    expect((await sheet()).questions.slice(1).map((q: J) => q.content), "서버 차례").toEqual(want);
    await page.reload();
    await expect(main.getByLabel("6번째 줄 세부 내용")).toHaveValue(want[4], { timeout: 30_000 });
    for (const [i, w] of want.entries()) await expect(main.getByLabel(`${i + 2}번째 줄 세부 내용`)).toHaveValue(w);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    const sh = await sheet(); // 다음 시험이 보는 상태(1문항)로
    for (const q of sh.questions.slice(1).reverse()) await call(request, tk, "anaRowDelete", { id: sh.paper.id, q_id: q.id });
  });
}
test("새 줄 저장을 고친 뒤 원래 되던 길: 한 칸씩 · 고치기 · 비우기 · Enter · 화살표 · 붙여넣기 · 줄 삭제 · 새로 고침 · 바뀐 내역 · 문항 리포트", async ({ page, request }) => {
  test.setTimeout(120_000);
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main"), tk = await token(request, "an-ed@test.kr");
  const c = (i: number, f = "세부 내용") => main.getByLabel(`${i}번째 줄 ${f}`);
  const now = async () => (await call(request, tk, "anaSheet", key())).questions.slice(1).map((q: J) => [q.content, q.no]);
  await main.getByRole("button", { name: "+ 1문항" }).click();
  await c(2).fill("가상 본길 하나"); await c(2).blur(); await expectSaved(page);
  await main.getByRole("button", { name: "+ 1문항" }).click();
  await c(3).fill("가상 본길 둘"); await c(3).blur(); await expectSaved(page);
  await c(2, "번호").fill("가상 번호"); await c(2, "번호").blur();
  await expect.poll(now).toEqual([["가상 본길 하나", "가상 번호"], ["가상 본길 둘", "3"]]);
  await c(2).fill("가상 본길 고침"); await c(2).blur();
  await c(2, "번호").fill(""); await c(2, "번호").blur();
  await expect.poll(now).toEqual([["가상 본길 고침", ""], ["가상 본길 둘", "3"]]);
  await c(2, "번호").focus();
  await page.keyboard.press("Enter"); await expect(c(3, "번호")).toBeFocused();
  await page.keyboard.press("ArrowUp"); await expect(c(2, "번호")).toBeFocused();
  await c(2).focus();
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "가상 붙임 하나\n가상 붙임 둘\n"); document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); });
  await expect.poll(now).toEqual([["가상 붙임 하나", ""], ["가상 붙임 둘", "3"]]);
  await main.getByRole("button", { name: /^3번째 줄.*삭제/ }).click();
  await page.getByRole("dialog", { name: "줄 삭제" }).getByRole("button", { name: "삭제" }).click();
  await expect.poll(now).toEqual([["가상 붙임 하나", ""]]);
  await page.reload();
  await expect(c(2)).toHaveValue("가상 붙임 하나", { timeout: 30_000 });
  await expect(c(3)).toHaveCount(0);
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const d = page.getByRole("dialog", { name: "바뀐 내역" });
  await expect(d.getByRole("table", { name: "바뀐 내역" })).toContainText("가상 붙임 하나");
  await d.getByRole("button", { name: "닫기", exact: true }).click();
  await shot(page, "old_analysis");
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "문항 리포트", exact: true }).click();
  await expect(main).toContainText("가상 붙임 하나", { timeout: 30_000 });
  const sh = await call(request, tk, "anaSheet", key()); // 다음 시험이 보는 상태(1문항)로
  await call(request, tk, "anaRowDelete", { id: sh.paper.id, q_id: sh.questions[1].id });
});

// 12-22: 위 시험이 번갈아 시간 초과한 까닭 — [+ 1문항]을 누르고 1초 안에 새 줄에 써서 칸을 떠나면 그 저장(anaRowAdd)과 이어 부른 읽기가 [+ 1문항]에 묶여
//   단추가 바쁨(누름 막기, net.ts)이 되고, 저장이 도는 동안 다시 누른 [+ 1문항]이 말없이 버려졌다. 저장을 붙잡아 두고 다시 눌러 늘 같은 결과로 본다
test("[+ 1문항]을 누르고 바로 쓴 새 줄의 저장이 도는 동안에도 [+ 1문항]이 먹힘(글 칸에 쓴 저장을 단추에 묶지 않음)", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("기울기 구하기");
  let release!: () => void;
  const gate = new Promise<void>((ok) => { release = ok; });
  let held = false;
  await page.route("**/api", async (r) => {
    if (r.request().postDataJSON()?.action === "anaRowAdd" && !held) { held = true; await gate; }
    return r.fallback();
  });
  const add = main.getByRole("button", { name: "+ 1문항" });
  await add.click();
  await main.getByLabel("2번째 줄 세부 내용").fill("가상 빠른 새 줄");
  await main.getByLabel("2번째 줄 세부 내용").blur();
  await expect.poll(() => held).toBe(true); // 새 줄 저장이 서버로 가는 중(붙잡음)
  await expect(add).not.toHaveAttribute("aria-busy", "true");
  await add.click();
  await expect(main.getByLabel("3번째 줄 세부 내용")).toBeVisible();
  release();
  await expectSaved(page);
  await page.unroute("**/api");
  const tk = await token(request, "an-ed@test.kr");
  const sh = await call(request, tk, "anaSheet", key());
  expect(sh.questions.map((q: J) => q.content)).toEqual(["기울기 구하기", "가상 빠른 새 줄"]);
  for (const q of sh.questions.slice(1).reverse()) await call(request, tk, "anaRowDelete", { id: sh.paper.id, q_id: q.id });
});

// #168 확인 검수 N6: 새 줄에 글을 쓰는 중(아직 칸을 떠나지 않아 보내지 않음)에 다른 칸 저장이 끝나도 '저장 안 된 새 줄'·[저장 안 됨]이 뜨지 않음
test("새 줄을 쓰는 중에 다른 칸 저장이 끝나도 '저장 안 됨'이 아님(보내려 한 적 없는 줄은 세지 않음)", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 세부 내용")).toHaveValue("기울기 구하기");
  const no0 = await main.getByLabel("1번째 줄 번호").inputValue();
  const adds: string[] = [];
  await page.route("**/api", async (r) => {
    const b = r.request().postDataJSON();
    if (b?.action === "anaRowAdd") adds.push(String(b.client_key));
    if (b?.action !== "anaCell") return r.fallback();
    const res = await r.fetch();
    await new Promise((ok) => setTimeout(ok, 1500));
    return r.fulfill({ response: res });
  });
  await main.getByRole("button", { name: "+ 1문항" }).click();
  await main.getByLabel("1번째 줄 번호").fill("가상 쓰는 중 번호");
  await main.getByLabel("1번째 줄 번호").blur(); // 저장이 1.5초 걸림
  await main.getByLabel("2번째 줄 세부 내용").fill("가상 쓰는 중 새 줄"); // 칸을 떠나지 않음 = 아직 보내지 않음
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 10_000 });
  await expect(page.locator(".hsave .savest")).not.toHaveAttribute("title", /저장 안 된 새 줄/);
  expect(adds).toHaveLength(0);
  await main.getByLabel("2번째 줄 세부 내용").blur(); // 이제 보냄
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 10_000 });
  expect(adds).toHaveLength(1);
  const tk = await token(request, "an-ed@test.kr");
  const sh = await call(request, tk, "anaSheet", key());
  expect(sh.questions.map((q: J) => [q.content, q.no])).toEqual([["기울기 구하기", "가상 쓰는 중 번호"], ["가상 쓰는 중 새 줄", "2"]]);
  await page.unroute("**/api");
  // 다음 시험이 보는 상태(1문항, 번호 그대로)로 돌려 둔다
  await call(request, tk, "anaRowDelete", { id: sh.paper.id, q_id: sh.questions[1].id });
  await call(request, tk, "anaCell", { id: sh.paper.id, q_id: sh.questions[0].id, field: "no", value: no0, from: "가상 쓰는 중 번호" });
});

test("엑셀(CSV)로 올리기: 미리보기 → 적용(anaUpload) → [바뀐 내역]에서 되돌리기", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  const csv = ["학교,학기,중간/기말,학년,번호,형태,유형,단원,난이도,세부 내용",
    `문항중,${year}학년도 1학기,중간,2,1,객관식,계산,[중2] 수와 식,중,"지수법칙, 계산"`,
    `문항중,${year}학년도 1학기,중간,2,2,서술형,추론,[중2] 일차함수,특별,그래프 해석`,
    `문항중,${year}학년도 1학기,중간,2,3,객관식,개념,[중2] 일차함수,하,세 번째`, "", "총평,업로드한 총평입니다."].join("\n");
  const file = { name: "문항.csv", mimeType: "text/csv", buffer: Buffer.from("\uFEFF" + csv, "utf8") };
  const box = page.getByRole("dialog", { name: "엑셀로 올리기" }); // 미리보기는 창(뼈대 9절)
  const pickBtn = () => page.locator(".head").getByRole("button", { name: "엑셀로 넣기" });
  const choose = async (btn: Locator) => { const [fc] = await Promise.all([page.waitForEvent("filechooser"), btn.click()]); await fc.setFiles(file); await expect(box).toContainText("문항 3개"); };
  const upCase: DlgCase = { name: "엑셀로 올리기", open: () => choose(pickBtn()), opener: pickBtn, save: () => box.getByRole("button", { name: "적용" }), action: "anaUpload" };
  await closeChecks(page, upCase); // 고칠 칸이 없는 창: Esc·바깥 누름(끝나면 열려 있음)
  // 창 안에서 파일을 다시 골라도 '고친 것'이 아님 → Esc 로 묻지 않고 닫힘(파일 칸 data-nodirty)
  await choose(box.getByRole("button", { name: "다른 파일 고르기" }));
  await page.keyboard.press("Escape");
  await expect(box, "파일만 다시 골랐으면 묻지 않고 닫힘").toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "닫을까요?" })).toHaveCount(0);
  // 창이 열린 채 주소의 ? 뒤(시험)만 바뀌면 창을 닫는다(uploadGuard — 앞 시험 미리보기가 새 시험에 들어가지 않게)
  await choose(pickBtn());
  const swap = (a: string, b: string) => page.evaluate(([a, b]) => { const [h, q] = location.hash.split("?"); const sp = new URLSearchParams(q); for (const [k, v] of [...sp]) if (v.includes(a)) sp.set(k, v.replace(a, b)); location.hash = `${h}?${sp}`; }, [a, b]);
  await swap("중간", "기말");
  await expect(box, "시험이 바뀌면 엑셀 창이 닫힘").toHaveCount(0);
  await swap("기말", "중간");
  await expect(main.locator(".head .chip")).toContainText("1문항");
  await choose(pickBtn());
  await expect(box).toContainText("총평 있음");
  { const vp = page.viewportSize()!; for (const w of [1440, 390]) { await page.setViewportSize({ width: w, height: 844 }); await page.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.timeline instanceof DocumentTimeline && x.effect?.getComputedTiming().iterations !== Infinity).map((x) => x.finished.catch(() => undefined)))); await shot(page, `dlg_upload_${w}`); } await page.setViewportSize(vp); } // 창 사진 1440·390(열리는 움직임이 끝난 뒤)
  await saveChecks(page, upCase); // [적용] 두 번 눌러도 요청 하나 · 적용 중 닫기 물음 · 닫힌 뒤 커서는 [엑셀로 올리기]
  await expect(box, "적용하면 창이 닫힘").toHaveCount(0);
  await expect(main.locator(".head .chip")).toContainText("3문항");
  await expect(main.getByLabel("2번째 줄 세부 내용")).toHaveValue("그래프 해석");
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("업로드한 총평입니다.");
  // [바뀐 내역]에서 업로드 전으로 되돌리기
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  const drawer = page.getByRole("dialog", { name: "바뀐 내역" });
  await expect(drawer.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr").first()).toContainText("엑셀로 모두 바꾸기");
  await drawer.getByRole("button", { name: "되돌리기" }).first().click();
  await page.getByRole("dialog", { name: "되돌리기" }).getByRole("button", { name: "되돌리기" }).click();
  await expect(page.locator("#toasts")).toContainText("되돌렸습니다");
  await drawer.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(main.locator(".head .chip")).toContainText("1문항");
});

test("존칭·오타 검사 단추: 모의 AI 응답으로 정정 적용(anaCells)", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await page.route("**/api", async (r) => {
    const body = String(r.request().postData() ?? "");
    if (!body.includes("\"anaSpell\"")) return r.fallback();
    if (body.includes("\"items\":[]")) return r.fulfill({ json: { ok: true, disabled: false } });
    return r.fulfill({ json: { ok: true, fixes: [{ id: "comment", wrong: "위주의", right: "중심의", reason: "표현" }] } });
  });
  await page.getByRole("button", { name: "존칭·오타 검사" }).click();
  const dlg = page.getByRole("dialog", { name: "존칭·오타 검사" });
  await expect(dlg).toContainText("고칠 곳이 1곳");
  await dlg.getByRole("button", { name: "모두 고치기" }).click();
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("기본 개념 중심의 시험입니다.");
  await page.unroute("**/api");
});

test("문항 리포트: 새로 고침 유지·범례 색·이미지·PDF 파일 이름(배경을 묻지 않음) · 저장한 것의 줄 꺾임 = 화면", async ({ page, request }) => {
  await watchSaved(page);
  const ed = await token(request, "an-ed@test.kr");
  const sh = await call(request, ed, "anaSheet", key()), COMMENT = "🎯 기본 개념 위주의 시험입니다.\n서술형은 📈 그래프 해석.", SHOWN = COMMENT.replace(/[🎯📈] /gu, "");
  // 표본은 실제로 넘칠 만큼 긴 글자(난이도·형태·유형 칸이 최대 너비 190·160·190px 까지 늘어남 → 고정 칸 합 792px):
  //   고침 전 CSS(1250px 까지 두 단·표 최소 620px)로 되돌리면 1280px 에서 오른쪽 단 카드(약 590px)를 넘어 아래 잘림 시험이 실패한다(검수 D5).
  await call(request, ed, "anaUpload", { id: sh.paper.id, base: sh.ver, author: "김T", comment: COMMENT, questions: [
    { no: "1", form: "객관식", qtype: "계산", unit: "[중2] 수와 식", difficulty: "중", content: "지수법칙" },
    { no: "2", form: "서술형(풀이 과정과 근거 모두 서술)", qtype: "그래프 해석과 넓이 추론 응용", unit: "[중2] 일차함수와 그 그래프의 활용", difficulty: "상(예외 조건·변형 심화 문항)",
      content: "좌표평면 위 두 직선의 교점과 기울기를 이용해 삼각형의 넓이를 구하고, 그 과정을 서술하는 문제(부분 점수 있음)" },
    { no: "3", form: "객관식", qtype: "개념", unit: "[중2] 일차함수", difficulty: "하", content: "기울기" }] });
  await open(page, "an-vw@test.kr", "report");
  const rs = page.locator(".main .rs");
  await expect(rs.locator(".rs-head h2")).toContainText("문항중 2학년 1학기 중간고사");
  await expect(rs.locator(".rs-comment p"), "총평의 그림 글자는 보여 줄 때 뗌").toHaveText(SHOWN);
  expect(new Set(await rs.locator(".rs-q th").evaluateAll((hs) => hs.map((h) => getComputedStyle(h).textAlign))), "머리는 모두 가운데(다른 표와 같은 규칙)").toEqual(new Set(["center"]));
  // 새로 고쳐도 고른 시험 유지
  await page.reload();
  await expect(rs.locator(".rs-head h2")).toContainText("문항중 2학년 1학기 중간고사");
  // 단원은 원본처럼 학년 머리 [중2] 와 (22개정) 을 떼고 보임(표 · 그림 — 27번 ①. 저장된 값은 그대로)
  await expect(rs.locator(".rs-q tbody td.u").first()).toHaveText("수와 식");
  await expect(rs.locator(".rs-charts"), "그림의 단원 이름도 줄임").not.toContainText(/\[중2\]|개정\)/);
  // 1280px 표 오른쪽 잘림 0(검수 중간-1) · 360px 학년도 두 줄 꺾임 0(검수 중간-2)
  //   한 너비에서만 재면 사이드바 너비·글꼴에 따라 우연히 통과할 수 있어 1280 근처 여러 너비, 좁은 화면 여러 너비에서 잰다.
  const clipAt: Record<number, number> = {};
  for (const w of [1260, 1280, 1300, 1340]) {
    await page.setViewportSize({ width: w, height: 800 });
    clipAt[w] = await page.evaluate(() => {
      const t = document.querySelector(".rs-q")!, c = t.closest(".rs-card")!;
      return Math.round(t.getBoundingClientRect().right - c.getBoundingClientRect().right);
    });
  }
  expect(Object.values(clipAt).every((x) => x <= 1), `표 오른쪽 잘림(px) ${JSON.stringify(clipAt)}`).toBe(true);
  const linesAt: Record<number, number> = {};
  for (let w = 340; w <= 440; w += 4) {
    await page.setViewportSize({ width: w, height: 800 });
    linesAt[w] = await page.evaluate(() => {
      const el = document.querySelector(".rs-head h2 small")!;
      const r = document.createRange(); r.selectNodeContents(el);
      return new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
    });
  }
  expect(Object.values(linesAt).every((x) => x === 1), `학년도 줄 수 ${JSON.stringify(linesAt)}`).toBe(true);
  await page.setViewportSize({ width: 1360, height: 860 });
  const legend = rs.locator(".dn .lg em").first();
  await expect(legend).toBeVisible();
  const [lc, base] = await legend.evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e.closest(".rs")!).color]);
  expect(lc).toBe(base);
  const got: Download[] = [];
  page.on("download", (d) => got.push(d));
  await page.getByRole("button", { name: "이미지로 저장" }).click();
  await expect.poll(() => got.length, { timeout: 20_000 }).toBe(1);
  const base0 = `${year}학년도_문항중_2학년_1학기_중간_수학`;
  expect(got[0].suggestedFilename()).toBe(`${base0}.png`);
  expect(readFileSync((await got[0].path())!).subarray(1, 4).toString("latin1")).toBe("PNG");
  const png = await takeSaved(page);
  expect(png.length, "그림 한 장").toBe(1);
  await sameLines(page, png, "문항 리포트 그림");
  expect(png[0].live.map((x) => x[0]), "표 머리 '번호' 는 한 줄").toContain("번호");
  // 재는 셈이 흠을 잡는지: 그림 틀의 말 표시가 한국어가 아니면 띄어쓰기가 있는 줄의 너비가 달라진다
  //   표시를 빼기만 하면 브라우저가 컴퓨터의 말을 따른다 — 한국어 윈도우에서는 그래도 한국어라 달라지지 않는다. 그래서 영어로 바꿔 잰다
  const bare = await linesInSvg(page, png[0].svg.replace(' lang="ko"', ' lang="en"'));
  expect(bare.filter((x, i) => Math.abs(x[1] - (png[0].live[i]?.[1] ?? 0)) > 1).length, "말 표시가 한국어가 아니면 너비가 다른 줄이 생김").toBeGreaterThan(0);
  if (shots) await got[0].saveAs(`${shots}/an_png_문항리포트.png`); // 보기·인쇄 종이 사진과 나란히 보려고
  // [PDF로 저장]: 머리 단추도 보기 창 단추도 배경을 묻지 않고 보기 창 종이를 같은 이름으로(총괄 결정 12-30)
  await savedPdf(page, page.getByRole("button", { name: "PDF로 저장" }), PRINT_OUT, "A_내신_문항리포트_머리단추", `${base0}.pdf`);
  const pdf = await takeSaved(page);
  expect(pdf.length, "PDF 쪽 그림").toBe(1);
  // PDF 는 떼어 낸 사본을 찍어 화면 줄을 따로 재지 못한다 — 같은 종이인 [이미지로 저장]의 화면 줄과 견줌
  await sameLines(page, [{ svg: pdf[0].svg, live: png[0].live }], "문항 리포트 PDF");
  // [보기·인쇄]: 종이 안 문항 표 = 화면 문항 표(칸 이름 · 차례 · 값이 같음)
  const rowsOf = (sel: string) => page.locator(sel).evaluate((t) => {
    const hs = [...t.querySelectorAll("thead th")].map((h) => (h.textContent ?? "").trim());
    return [...t.querySelectorAll("tbody tr")].map((tr) => Object.fromEntries([...tr.querySelectorAll("td")].map((c, i) => [hs[i], (c.textContent ?? "").replace(/\s+/g, " ").trim()])));
  });
  const screen = await rowsOf(".main .rs-q");
  const spill = await page.locator(".main .rs-q .pill").evaluateAll((ps) => ps.map((p) => Math.round(p.getBoundingClientRect().right - p.closest("td")!.getBoundingClientRect().right)));
  expect(Math.max(...spill), `긴 형태 · 유형 글은 칸 안에서 줄을 바꿈(칸 밖으로 나온 px) ${spill}`).toBeLessThanOrEqual(0);
  await prShot(page, 920, "report-lines");
  const pv = await paperOpen(page, page.getByRole("button", { name: "보기·인쇄" }), "문항 리포트", "an_paper_문항리포트");
  await expect(pv.locator(".paper-info")).toContainText("문항중 2학년 1학기 중간고사 · 수학");
  expect(await rowsOf("dialog.pv .paper table.rp-q")).toEqual(screen);
  await savedPdf(page, pv.getByRole("button", { name: "PDF로 저장" }), PRINT_OUT, "A_내신_문항리포트_보기창", `${base0}.pdf`);
  await prPhoto(page, 852, "question-report");
  // 칸 사이 세로 선은 화면 표에만(끝 칸 빼고 모두) · 종이 표에는 없음
  const lines = (sel: string) => page.locator(`${sel} tr`).evaluateAll((rs) => [...new Set(rs.map((r) => [...r.children].slice(0, -1).map((c) => getComputedStyle(c).borderRightWidth)).flat())]);
  expect([await lines(".main .rs-q"), await lines("dialog.pv .paper table.rp-q")], "세로 선: 화면 · 종이").toEqual([["1px"], ["0px"]]);
  await expect(page.locator("dialog.pv .paper .rp-comment p"), "종이 총평도 같은 글").toHaveText(SHOWN);
  await closePv(page);
  await page.getByRole("link", { name: "문항 입력", exact: true }).click();
  await expect(page.locator(".main").getByLabel("문항 분석 총평"), "고치는 칸은 저장된 글 그대로").toHaveValue(COMMENT);
});

test("출제 통계: 본문 조건 중복 없음(높음-1) · 머리 [이미지로 저장] · 원형 그래프 4개", async ({ page }) => {
  await open(page, "an-vw@test.kr", "stats");
  const main = page.locator(".main");
  await expect(main.locator(".content select")).toHaveCount(0);
  await expect(main.locator(".kpis")).toContainText("분석한 시험 수1회");
  await expect(main.locator(".kpis")).toContainText("총 문항 수3문항");
  await expect(main.locator(".rp-panel svg")).toHaveCount(4);
  const got: Download[] = [];
  page.on("download", (d) => got.push(d));
  await page.locator(".head").getByRole("button", { name: "이미지로 저장" }).click();
  await expect.poll(() => got.length, { timeout: 20_000 }).toBe(1);
  expect(got[0].suggestedFilename()).toBe(`${year}학년도_문항중_2학년_1학기_중간_수학_출제통계.png`);
  // [보기·인쇄]: 종이 안 요약 수 = 화면 요약 수(시험 수·총 문항 수)
  const pv = await paperOpen(page, page.locator(".head").getByRole("button", { name: "보기·인쇄" }), "출제 통계", "an_paper_출제통계");
  await expect(pv.locator(".paper .rp-kpis")).toContainText("1");
  await expect(pv.locator(".paper .rp-kpis")).toContainText("3");
  await closePv(page);
});

test("기출 시험 목록: 공용 table.t · 범위는 조건 줄 · 시험 칸 링크 = 문항 리포트(문항이 있는 시험) · 줄 끝 [문항 입력] = 문항 입력", async ({ page }) => {
  await open(page, "an-vw@test.kr", "list", false);
  await expect(page.locator(".cond").getByLabel("범위")).toBeVisible();
  const t = page.locator(".main table.t");
  await expect(t.locator("tbody tr")).toHaveCount(1);
  await expect(t.locator("tbody tr").first()).toContainText("1학기 중간");
  // 찾기 시험 A14 · B04(항목 117): 정리본을 보려고 누른 시험이 입력 화면을 열었다 → 문항이 있는 시험은 문항 리포트로
  await t.locator("tbody tr").first().getByRole("button", { name: "1학기 중간", exact: true }).click(); // 줄 누르기 대신 시험 칸 글 링크(항목 117)
  await expect(page).toHaveURL(/#\/weiz\/naesin\/qreport(\?|$)/);
  await expect(page.locator(".main h1")).toHaveText("문항 리포트");
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "기출 시험 목록", exact: true }).click();
  await t.locator("tbody tr").first().getByRole("button", { name: /1학기 중간 문항 입력$/ }).click();
  await expect(page).toHaveURL(/#\/weiz\/naesin\/qinput(\?|$)/);
  await expect(page.locator(".main h1")).toHaveText("문항 입력");
});

test("기출 시험 목록(H-1): 숨긴 학교급·시험은 학교 목록·주소에 쓰지 않음 · 문항 입력으로 돌아가면 그대로", async ({ page }) => {
  sql(`insert into org.schools (workspace_id, center_id, name, level) select 'weiz', center_id, '목록고', '고' from org.schools where name = '문항중'`); // 이 시험에서만 쓰는 가상 고등학교
  try {
    await open(page, "an-vw@test.kr", "input"); // 문항중(중) · 2학년 · 1학기 중간
    const cond = page.locator(".cond"), nav = page.getByRole("navigation", { name: "내신 화면" });
    await expect(cond.getByLabel("학교급", { exact: true })).toHaveValue("중");
    await nav.getByRole("link", { name: "기출 시험 목록", exact: true }).click();
    await expect(page.locator(".main h1")).toHaveText("기출 시험 목록");
    const school = cond.getByLabel("학교", { exact: true });
    await expect(school.locator("option", { hasText: "목록고" })).toHaveCount(1);
    await expect(school.locator("option", { hasText: "문항중" })).toHaveCount(1);
    await expect(page).not.toHaveURL(/[?&](l|e)=/);
    await nav.getByRole("link", { name: "문항 입력", exact: true }).click();
    await expect(page.locator(".main h1")).toHaveText("문항 입력");
    await expect(page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" })).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/[?&]e=1-/);
  } finally {
    sql(`delete from org.schools where name = '목록고' and workspace_id = 'weiz'`);
  }
});

test("출제 통계: 학교급을 고른 적이 없어도 학교급 칸·학교 첫 줄·요약 글·거르는 값이 모두 같은 학교급 · 주소의 학교급이 쓰지 않는 학교뿐이면 칸에 보이는 학교급으로 거름", async ({ page }) => {
  sql(`insert into org.schools (workspace_id, center_id, name, level) select 'weiz', center_id, '통계고', '고' from org.schools where name = '문항중'`); // 이 시험에서만 쓰는 가상 고등학교
  try {
    const lv: string[] = [];
    page.on("request", (r) => { const b = r.postDataJSON?.() as J | null; if (b?.action === "anaStats") lv.push(String(b.level)); });
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "an-vw@test.kr", "an-vw@test.kr");
    await page.goto("/#/weiz/naesin/qstats");
    await page.getByLabel("센터", { exact: true }).selectOption(String(S.cid));
    const cond = page.locator(".cond"), sum = cond.locator(".cond-v"), school = cond.getByLabel("학교", { exact: true });
    await expect(cond.getByLabel("학교급", { exact: true })).toHaveValue("중");
    await expect(school).toHaveValue("0");
    await expect(school.locator("option").first()).toHaveText("중학교 전체");
    await expect(sum).toContainText("중학교 전체");
    await expect(sum).not.toContainText("전체 학교");
    await expect.poll(() => lv.at(-1)).toBe("중");
    // 주소의 학교급(고)이 '사용 안 함' 학교뿐이면 칸에는 없음 → 칸에 보이는 학교급(중)으로 거름·요약
    sql(`update org.schools set active = false where name = '통계고' and workspace_id = 'weiz'`);
    await page.goto("/#/weiz/naesin/qstats?l=%EA%B3%A0");
    await page.reload();
    await page.getByLabel("센터", { exact: true }).selectOption(String(S.cid));
    await expect(sum).toContainText("중학교 전체");
    await expect(school.locator("option").first()).toHaveText("중학교 전체");
    await expect.poll(() => lv.at(-1), "거르는 학교급 = 보이는 학교급").toBe("중");
    // 사용 안 함 학교라도 이 학년도 시험지가 있으면 학교 목록·학교급 칸에 남고 그 학교급으로 거른다(있는 자료가 사라지지 않음)
    sql(`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period) select 'weiz', id, ${year}, '수학', 1, 2, '기말' from org.schools where name = '통계고' and workspace_id = 'weiz'`);
    await page.goto("/#/weiz/naesin/qstats?l=%EA%B3%A0");
    await page.reload();
    await page.getByLabel("센터", { exact: true }).selectOption(String(S.cid));
    await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
    await expect(cond.getByLabel("학교급", { exact: true })).toHaveValue("고");
    await expect(school.locator("option", { hasText: "통계고 (사용 안 함)" })).toHaveCount(1);
    await expect(sum).toContainText("고등학교 전체");
    await expect.poll(() => lv.at(-1)).toBe("고");
  } finally {
    sql(`delete from exam_analysis.papers where school_id in (select id from org.schools where name = '통계고' and workspace_id = 'weiz')`);
    sql(`delete from org.schools where name = '통계고' and workspace_id = 'weiz'`);
  }
});

test("출제 통계: 학년도를 바꿔 학교급이 바뀌면(그 해에만 사용 안 함 고등학교 시험지) 숫자도 보이는 학교급으로 다시 물음 · 되돌려도 같음", async ({ page }) => {
  const other = naesinYear + 1; // 처음 열리는 해가 아닌 해 — 이 해에만 고등학교 시험지가 있다(3월이 지나도 늘 다른 해)
  sql(`insert into org.schools (workspace_id, center_id, name, level, active) select 'weiz', center_id, '통계고', '고', false from org.schools where name = '문항중'`); // 이 시험에서만 쓰는 가상 고등학교
  sql(`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period) select 'weiz', id, ${other}, '수학', 1, 2, '기말' from org.schools where name = '통계고' and workspace_id = 'weiz'`);
  sql(`insert into exam_analysis.paper_questions (paper_id, seq, no, form, qtype, unit, difficulty, content) select p.id, n, n::text, case when n % 2 = 0 then '서답형' else '객관식' end, '계산', '가상 단원', case when n = 1 then '상' else '하' end, '가상 문항' from exam_analysis.papers p join org.schools s on s.id = p.school_id, generate_series(1, 3) n where s.name = '통계고' and s.workspace_id = 'weiz'`); // 보이는 수가 고등학교 시험의 것인지 사진에서도 보이게
  try {
    const asked: string[] = [];
    page.on("request", (r) => { const b = r.postDataJSON?.() as J | null; if (b?.action === "anaStats") asked.push(`${b.school_year} ${b.level}`); });
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "an-vw@test.kr", "an-vw@test.kr");
    await page.goto(`/#/weiz/naesin/qstats?l=%EA%B3%A0&y=${naesinYear}`); // 처음 해는 적어서 연다(앞 시험의 자료가 없어도 같게)
    await page.getByLabel("센터", { exact: true }).selectOption(String(S.cid));
    const cond = page.locator(".cond"), sum = cond.locator(".cond-v"), yr = page.getByLabel("학년도", { exact: true });
    await expect(yr).toHaveValue(String(naesinYear));
    await expect(sum).toContainText("중학교 전체");
    await expect.poll(() => asked.at(-1)).toBe(`${naesinYear} 중`);
    await yr.selectOption(String(other));
    await expect(sum).toContainText("고등학교 전체");
    await expect.poll(() => asked.at(-1), "고등학교 전체라고 보이면 고등학교로 묻는다").toBe(`${other} 고`);
    await expect(page.locator(".main"), "고등학교 시험의 문항 셋").toContainText("3문항");
    await prPhoto(page, 0, "qstats-level", 1707);
    await prPhoto(page, 0, "qstats-level-1280", 1280);
    await yr.selectOption(String(naesinYear));
    await expect(sum).toContainText("중학교 전체");
    await expect.poll(() => asked.at(-1), "처음 해로 되돌리면 중학교로 묻는다").toBe(`${naesinYear} 중`);
  } finally {
    sql(`delete from exam_analysis.papers where school_id in (select id from org.schools where name = '통계고' and workspace_id = 'weiz')`);
    sql(`delete from org.schools where name = '통계고' and workspace_id = 'weiz'`);
  }
});

test("열람 권한: 표는 보기만(올리기·검사·삭제 단추 없음), 설정 없음", async ({ page }) => {
  await open(page, "an-vw@test.kr");
  const main = page.locator(".main");
  await expect(main).toContainText("보기 전용");
  await expect(page.locator(".head").getByLabel("엑셀 파일 고르기")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "존칭·오타 검사" })).toHaveCount(0);
  await expect(main.getByLabel("1번째 줄 세부 내용")).toBeDisabled();
  await expect(page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "내신 설정" })).toHaveCount(0);
});

test("내신 설정(관리 권한): 과목 순서 ↑↓ · 선택 목록 자동 저장 · 학원 표시 이름 자동 저장 · 주 단추 1개 이하", async ({ page }) => {
  await open(page, "an-adm@test.kr");
  // [시험 삭제]는 머리 단추 줄이 아니라 문항 표 아래 따로(둘러보기 Wk150)
  await expect(page.locator(".head").getByRole("button", { name: "시험 삭제" })).toHaveCount(0);
  await expect(page.locator(".main .an-danger").getByRole("button", { name: "시험 삭제" })).toBeVisible();
  await page.goto("/#/weiz/naesin/qsettings");
  const main = page.locator(".main");
  // 과목 순서 ↑↓
  await expect(main.getByRole("table", { name: "과목 목록" }).locator("tbody tr").first()).toContainText("수학");
  await main.getByRole("button", { name: "과학 위로" }).click();
  await expect(main.getByRole("table", { name: "과목 목록" }).locator("tbody tr").first()).toContainText("과학");
  await expectSaved(page);
  // 선택 목록 자동 저장
  await main.getByLabel("선택 목록").fill("객관식\n서술형\n단답형");
  await main.getByLabel("선택 목록").blur();
  await expectSaved(page);
  // 변형 유무 목록 옆에만: 리포트 변형 문항 비율은 '유'로 시작하는 값만 센다는 안내
  await expect(main.getByTestId("variant-hint")).toHaveCount(0);
  await main.locator(".an-filters label", { hasText: "종류" }).locator("select").selectOption("variant");
  await expect(main.getByTestId("variant-hint")).toHaveText("문항 리포트의 변형 문항 비율은 유로 시작하는 값(예: 유 · 유(변형))만 변형으로 셉니다.");
  await page.setViewportSize({ width: 1707, height: 960 });
  await shot(page, "words_variant_hint");
  // 학원 표시 이름 자동 저장
  await main.getByLabel("학원 표시 이름").fill("소라 학원");
  await main.getByLabel("학원 표시 이름").blur();
  await expectSaved(page);
  // 주 단추 1개 이하
  expect(await main.locator(".btn.pri").count()).toBeLessThanOrEqual(1);
});

test("영어(출처·유형형) 문항 입력: 출처 고르기에 '듣기'가 늘 있음(설정 목록에 없어도 · 원장님 12-22 15번) · 저장된 다른 값도 그대로 보임", async ({ page, request }) => {
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.cid, name: "영어", layout: "english", sort: 30 });
  await call(request, S.owner, "anaCodesSave", { kind: "source", subject: "영어", level: "중", names: ["교과서", "부교재"] });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "an-ed@test.kr", "an-ed@test.kr");
  await page.goto(`/#/weiz/analysis/input?c=${S.cid}&y=${year}&s=${encodeURIComponent("영어")}&l=${encodeURIComponent("중")}&sc=${S.school}&g=2&e=${encodeURIComponent("1-중간")}`);
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 출처")).toBeVisible({ timeout: 20_000 }); // 주소로 바로 열어 과목·시험을 받는 동안 기다림
  await expect(main.getByLabel("1번째 줄 출처").locator("option")).toHaveText(["", "교과서", "부교재", "듣기"]);
  await main.getByLabel("1번째 줄 출처").selectOption("듣기", { timeout: 5000 });
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await page.reload();
  await expect(main.getByLabel("1번째 줄 출처")).toHaveValue("듣기");
  await expect(main.getByLabel("1번째 줄 출처").locator("option"), "저장된 듣기와 늘 두는 듣기가 겹치지 않음").toHaveText(["", "교과서", "부교재", "듣기"]);
});

// 총괄 12-23 ④: 저장이 실패해도 쓴 글이 칸에 남고 다시 보낼 수 있다.
//   새 시험의 총평: 시험 만들기(anaEnsure)가 실패하면 전에는 커서가 떠난 칸이 빈 값으로 돌아가 쓴 총평이 사라졌다
test("새 시험 총평: 시험 만들기가 실패해도 쓴 글이 남고 [저장 안 됨]으로 다시 보내면 저장 · 새로 고쳐도 그대로", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, "an-ed@test.kr", "input", false);
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "2학기 기말" }).click();
  const main = page.locator(".main"), memo = main.getByLabel("문항 분석 총평");
  await expect(memo).toHaveValue("");
  let fail = true;
  await page.route("**/api", async (r) => {
    if (!fail || !String(r.request().postData() ?? "").includes("\"anaEnsure\"")) return r.fallback();
    await r.fulfill({ status: 500, json: { ok: false, error: "서버 오류", code: "server" } });
  });
  await memo.fill("가상 총평: 시험 만들기 실패 뒤에도 남는 글");
  await memo.blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장 안 됨");
  await expect(page.locator("#toasts")).toContainText("쓴 글은 칸에 남겨 두었습니다");
  await page.locator(".main h1").click(); // 다른 곳을 누르고 다시 그려도
  await expect(memo, "실패해도 쓴 글이 칸에 남음").toHaveValue("가상 총평: 시험 만들기 실패 뒤에도 남는 글");
  fail = false;
  await page.locator(".hsave button.savest").click();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 15_000 });
  await page.unroute("**/api");
  await page.reload();
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "2학기 기말" }).click();
  await expect(page.locator(".main").getByLabel("문항 분석 총평")).toHaveValue("가상 총평: 시험 만들기 실패 뒤에도 남는 글", { timeout: 15_000 });
});

//   단원 설명(내신 설정): 저장이 실패하면 전에는 옛 값으로 돌아가 쓴 설명이 사라졌다
test("단원 설명: 저장이 실패해도 쓴 글이 남고 [다시 저장]으로 저장 · 새로 고쳐도 그대로", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, "an-adm@test.kr", "input", false);
  await page.goto("/#/weiz/naesin/qsettings");
  const card = page.locator("table[aria-label='단원 설명']");
  const sel = page.locator(".main .card", { hasText: "단원 설명(AI 문항 분석)" }).locator("select"); // 표는 고른 과목에 단원이 있을 때만 그려져(앞 시험이 과목 순서·영어를 바꿈) 머리 글로 찾는다
  await sel.first().selectOption("수학"); // 과목(앞 시험이 과목 순서를 바꿈)
  await sel.nth(1).selectOption("중");
  const inp = card.getByLabel("[중2] 수와 식 (22개정) 설명", { exact: true });
  await expect(inp).toBeEnabled({ timeout: 15_000 });
  let fail = true;
  await page.route("**/api", async (r) => {
    if (!fail || !String(r.request().postData() ?? "").includes("\"anaUnitNoteSave\"")) return r.fallback();
    await r.fulfill({ status: 500, json: { ok: false, error: "서버 오류", code: "server" } });
  });
  await inp.fill("가상 단원 설명: 실패 뒤에도 남는 글");
  await inp.blur();
  await expect(card.getByRole("alert")).toContainText("저장하지 못했습니다");
  await expect(inp, "실패해도 쓴 글이 칸에 남음").toHaveValue("가상 단원 설명: 실패 뒤에도 남는 글");
  await expectBad(inp);
  fail = false;
  await card.getByRole("button", { name: "다시 저장" }).click();
  await expect(card.getByRole("alert")).toHaveCount(0, { timeout: 15_000 });
  await page.unroute("**/api");
  await page.reload();
  await sel.first().selectOption("수학"); // 새로 고치면 고른 과목·학교급이 처음 값으로 돌아간다
  await sel.nth(1).selectOption("중");
  await expect(page.locator("table[aria-label='단원 설명']").getByLabel("[중2] 수와 식 (22개정) 설명", { exact: true })).toHaveValue("가상 단원 설명: 실패 뒤에도 남는 글", { timeout: 15_000 });
});

test("영역이 꺼져 있으면 분석 메뉴가 보이지 않는다", async ({ page }) => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'analysis'`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "an-adm@test.kr", "an-adm@test.kr");
  await expect(page.locator(".main")).toBeVisible();
  await expect(page.locator('a[href*="/analysis"]')).toHaveCount(0);
});
