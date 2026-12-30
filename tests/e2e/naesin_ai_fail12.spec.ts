// 항목 150 뒤속(12-22 총괄 지시): 1) 문항 입력 표(1707) — 번호·형태·난이도·올리기·내리기·삭제는 글에 맞게 좁게, 단원·세부 내용은 넓게.
//   단원은 고른 이름이 다 보이고, 세부 내용은 글 칸(grow — 손잡이 없음)이라 칸에 들어가면 글 전체가 펼쳐진다.
//   2) ① 쪽 방향 · ② 글자 읽기(시험 정보 읽기)에서 AI 응답이 실패하면 진행 카드에 까닭과 [다시 하기] — 진행 확인은 멈추고(끝없이 돌지 않음),
//   다시 하면 이어서 ③ 분석 · 검수까지 간다. 가짜 AI(tests/local/fake_ai.ts — 표지 없는 지시문은 400) · 가짜 저장소. 자료는 모두 가상. 사진은 SHOTS_DIR 이 있을 때만.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const UNIT = "[중2] 다항식의 곱셈과 인수분해 연습 (22개정)";
const LONG = "가상 문항 내용: 일차함수 그래프의 기울기와 y절편을 이용해 두 직선의 교점을 구하고 그 넓이를 비교하는 긴 서술형 문항입니다.";
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const meta = (school: string) => JSON.stringify({ school: { text: school }, year: { text: `${year}학년도`, value: year }, grade: { text: "2학년", value: 2 },
  semester: { text: "1학기", value: 1 }, period: { text: "1학기 중간고사", value: "중간" }, subject: { text: "수학", value: "수학" } });
const setPrompt = (key: string, content: string) =>
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('weiz', 'exam_analysis', '${key}', (select coalesce(max(version), 0) + 1 from ai.prompts where workspace_id = 'weiz' and area = 'exam_analysis' and key = '${key}'), '${content.replace(/'/g, "''")}', 'owner@test.kr')`);
const qinput = (school: number, exam: string) => `/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${school}&g=2&e=${encodeURIComponent(exam)}`;

test("준비: 영역 · 과목 · 가상 학교 둘 · 선택 목록(긴 단원) · 긴 글 시험 · AI 키 · 지시문", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  S.cid = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상표중', '중'), ('weiz', ${S.cid}, '가상실패중', '중')`);
  const boot = await call(request, "naesinPick", { area: "analysis" });
  S.tb = (boot.schools as J[]).find((s) => s.name === "가상표중")!.id;
  S.fl = (boot.schools as J[]).find((s) => s.name === "가상실패중")!.id;
  await call(request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하", "특상"] });
  await call(request, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서답형"] });
  await call(request, "anaCodesSave", { kind: "qtype", subject: "수학", level: "중", names: ["일반/교과", "신경향"] });
  await call(request, "anaCodesSave", { kind: "unit", subject: "수학", level: "중", names: [UNIT] });
  const q = (no: string, form: string, d: string) => ({ no, form, source: "", qtype: "일반/교과", unit: UNIT, difficulty: d, variant: "", content: LONG, note: "" });
  await call(request, "anaSave", { school_id: S.tb, school_year: year, subject: "수학", grade: 2, semester: 1, period: "기말", comment: "",
    questions: [q("1", "객관식", "중"), q("서답형 12", "서답형", "특상"), { ...q("3", "객관식", "하"), content: "가상 짧은 문항", note: "" }] });
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  // ① 쪽 방향은 처음에 표지 없음(가짜 AI 400 → 실패) · ② 는 시험 정보가 고른 값과 같게(미스매칭 없이 ③ 으로)
  for (const [k, c] of [["common", "가상 공통 지시문"], ["orient", "가상 방향 지시문(표지 없음)"], ["read", `<<EX_READ>>${meta("가상실패중")}<<END>>`],
    ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]]) setPrompt(k, c);
});

test("문항 입력 표 1707: 좁은 칸은 글에 맞게 · 단원 이름 다 보임 · 세부 내용은 칸에 들어가면 글 전체 · Enter 는 줄 이동 · 저장", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(qinput(S.tb, "1-기말"));
  const t = page.getByRole("table", { name: "문항 입력 표" });
  await expect(t.locator("tbody tr")).toHaveCount(3, { timeout: 30_000 });
  // 좁힌 칸: 고른 글 · 단추 글이 잘리지 않음(글 폭 + 여백 ≤ 칸 폭)
  const clipped = await t.evaluate((tb) => {
    const bad: string[] = [];
    const textW = (el: HTMLElement, s: string) => { const st = getComputedStyle(el); const sp = document.createElement("span"); sp.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${st.font}`; sp.textContent = s; document.body.append(sp); const w = sp.getBoundingClientRect().width; sp.remove(); return w + parseFloat(st.paddingLeft) + parseFloat(st.paddingRight); };
    for (const el of tb.querySelectorAll<HTMLElement>("tbody select, tbody input")) {
      // 꺾쇠 폭: 고른 값 길이만큼 늘어나는 select(field-sizing:content — 단원)는 브라우저가 꺾쇠까지 넣어 폭을 정하므로 더하지 않음, 다른 select 는 16px 로 봄
      const sized = getComputedStyle(el).getPropertyValue("field-sizing") === "content";
      const v = (el as HTMLInputElement).value, arrow = el instanceof HTMLSelectElement && !sized ? 16 : 0;
      if (v && textW(el, v) + arrow > el.clientWidth + 0.5) bad.push(`${el.getAttribute("aria-label")}: ${Math.round(textW(el, v) + arrow)} > ${el.clientWidth}`);
    }
    for (const b of tb.querySelectorAll<HTMLElement>("tbody td.act button")) if (b.scrollWidth > b.clientWidth || b.getBoundingClientRect().width > (b.parentElement as HTMLElement).clientWidth + 0.5) bad.push(`${b.getAttribute("aria-label")}: ${b.scrollWidth}/${b.clientWidth}`);
    for (const th of tb.querySelectorAll<HTMLElement>("thead th")) if (th.scrollWidth > th.clientWidth + 0.5) bad.push(`머리 ${th.textContent}: ${th.scrollWidth}/${th.clientWidth}`);
    return bad;
  });
  expect(clipped).toEqual([]);
  // 넓힌 칸: 단원 · 세부 내용이 좁은 칸보다 넓고 표가 화면 폭 안(옆으로 밀지 않음)
  const w = async (label: string) => (await t.getByLabel(label).boundingBox())!.width;
  expect(await w("1번째 줄 번호")).toBeLessThanOrEqual(100); // 서답형 12 까지(CI 글꼴이 더 넓음)
  expect(await w("1번째 줄 단원")).toBeGreaterThan(300);
  // 1707 에서 좁은 칸(약 600px)과 긴 단원(약 340px)을 뺀 나머지는 모두 세부 내용(비고 칸은 없앰, 12-29)
  const wc = await w("1번째 줄 세부 내용");
  await expect(t.getByLabel(/번째 줄 비고$/)).toHaveCount(0);
  const un = await t.getByLabel("1번째 줄 단원").evaluate((el) => { const td = el.closest("td")!; return td.getBoundingClientRect().width - el.scrollWidth; });
  expect(un, "단원 칸에 남는 폭 없음 = 남는 폭은 모두 세부 내용").toBeLessThan(4);
  expect(wc).toBeGreaterThan(300);
  const [sw, vw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(sw).toBeLessThanOrEqual(vw + 1);
  // 단원 고른 이름 전체가 칸 안에(같은 글꼴 span 폭 + 여백 + 꺾쇠 ≤ 칸 폭 — 위 clipped 검사에 들어 있음) · 칸에 올리면 이름 전체
  await expect(t.getByLabel("1번째 줄 단원")).toHaveAttribute("title", UNIT);
  expect(await t.getByLabel("1번째 줄 단원").evaluate((e) => getComputedStyle(e).getPropertyValue("field-sizing"))).toBe("content");
  // 세부 내용: 칸을 떠나 있으면 한 줄 높이, 들어가면 글 전체가 보이게 늘어남(굴림 없음) · 손잡이 없음
  const ct = t.getByLabel("1번째 줄 세부 내용");
  await expect(ct).toHaveJSProperty("tagName", "TEXTAREA");
  const h0 = (await ct.boundingBox())!.height;
  expect(h0).toBeLessThanOrEqual(41);
  expect(await ct.evaluate((e) => getComputedStyle(e).resize)).toBe("none");
  expect(await ct.evaluate((e) => { const s = getComputedStyle(e); return e.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.lineHeight); }), "보이는 높이 = 첫 줄까지(둘째 줄 글자가 반쯤 비치지 않음)").toBeLessThanOrEqual(1);
  await shot(page, "f12_01_문항입력표");
  await ct.focus();
  await expect.poll(async () => (await ct.boundingBox())!.height).toBeGreaterThan(h0 + 10);
  expect(await ct.evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
  await shot(page, "f12_02_세부내용_들어감");
  // 고치고 Enter → 아래 줄 같은 칸으로(줄바꿈 없음) · 떠난 칸은 다시 한 줄 · 저장
  await ct.fill(`${LONG} 고침`);
  await ct.press("Enter");
  await expect(t.getByLabel("2번째 줄 세부 내용")).toBeFocused();
  await expect.poll(async () => (await ct.boundingBox())!.height).toBeLessThanOrEqual(41);
  await expect.poll(async () => ((await call(page.request, "anaSheet", { school_id: S.tb, school_year: year, subject: "수학", grade: 2, semester: 1, period: "기말" })).questions as J[])[0]?.content, { timeout: 15_000 }).toBe(`${LONG} 고침`);
  await expect(ct).toHaveValue(`${LONG} 고침`);
  // [메모] 줄이 든 칸: 접히면 끝에 '메모' 표시(글과 겹치지 않음) · 올려 두면 글 전체 · 누르면 칸에 들어가고 표시는 사라짐 · [메모] 줄이 없는 칸에는 없음
  const mc = t.getByLabel("3번째 줄 세부 내용"), mark = t.locator("tbody tr").nth(2).locator("td.t-content .chip"), MT = `${LONG}\n[메모] 가상 메모`;
  await expect(t.locator("td.t-content .chip")).toHaveCount(0);
  await mc.fill(MT);
  await mc.blur();
  await expect(mark).toHaveText("메모", { timeout: 15_000 });
  await expect(mark).toHaveAttribute("title", MT);
  expect(await mark.evaluate((e) => { const a = e.previousElementSibling as HTMLElement; return e.getBoundingClientRect().left - (a.getBoundingClientRect().right - parseFloat(getComputedStyle(a).borderRightWidth)); }), "글이 그려지는 끝(테두리 안쪽)보다 오른쪽").toBeGreaterThanOrEqual(0);
  await prShot(page, 901, "memo-mark");
  // 1280: 세부 내용 칸이 왼쪽 끝만 보여도 표시는 다 보임(붙은 세 칸 · 흐림에 가리지 않음) · 글과 겹치지 않음 · 붙은 칸의 단추가 칸 밖으로 나가지 않음
  const was = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => mark.evaluate((e) => {
    const r = e.getBoundingClientRect(), y = r.top + r.height / 2, act = e.closest("tr")!.querySelector("td.act")!.getBoundingClientRect(), a = e.previousElementSibling as HTMLElement;
    const seen = [r.left + 2, r.left + r.width / 2, r.right - 2].every((x) => document.elementFromPoint(x, y) === e);
    return { 다_보임: seen, 흐림_밖: r.right <= act.left - 16, 글_앞: r.right <= a.getBoundingClientRect().left + parseFloat(getComputedStyle(a).borderLeftWidth) };
  }), { message: "1280 에서 '메모' 표시" }).toEqual({ 다_보임: true, 흐림_밖: true, 글_앞: true });
  expect(await t.locator("td.act .btn").evaluateAll((bs) => bs.filter((b) => { const r = b.getBoundingClientRect(), c = b.closest("td")!.getBoundingClientRect(); return r.left < c.left || r.right > c.right || b.scrollWidth > b.clientWidth; }).length), "칸 밖으로 나간 단추").toBe(0);
  await prShot(page, 901, "memo-mark-1280", 1280);
  await page.setViewportSize(was);
  await mark.click();
  await expect(mc).toBeFocused();
  await expect(mark).toBeHidden();
  // 왼쪽 화살표로 칸 이동(글 맨 앞에서)
  await ct.focus();
  await ct.press("Home"); await ct.press("Control+Home");
  await ct.press("ArrowLeft");
  await expect(t.getByLabel("1번째 줄 난이도")).toBeFocused();
});

test("① 쪽 방향 · ② 글자 읽기 AI 실패: 까닭과 [다시 하기] · 진행 확인 멈춤 → 다시 하면 이어서 검수까지", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(qinput(S.fl, "1-중간"));
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("시험지 그림 파일").setInputFiles([{ name: "p1.png", mimeType: "image/png", buffer: PNG }, { name: "p2.png", mimeType: "image/png", buffer: PNG }]);
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(2);
  await dlg.getByRole("button", { name: "다음" }).click();
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  const card = page.getByRole("region", { name: "AI 분석 진행" });
  /** 멈춘 뒤 진행 확인(anaAiGet)이 더 불리지 않는지 — 3초마다 부르므로 7초 동안 0번이어야 함 */
  const quiet = async () => {
    let n = 0;
    const on = (r: { postData: () => string | null }) => { if ((r.postData() ?? "").includes("\"anaAiGet\"")) n++; };
    await page.waitForTimeout(1_000); // 실패를 받은 마지막 부르기가 끝나도록
    page.on("request", on);
    await page.waitForTimeout(7_000);
    page.off("request", on);
    expect(n, "실패로 멈춘 뒤에는 진행 확인을 되풀이하지 않음").toBe(0);
  };
  // ① 실패: 까닭 · [다시 하기] · 진행 확인 멈춤
  await expect(card.getByRole("alert")).toContainText("2쪽의 방향을 확인하지 못했습니다", { timeout: 60_000 });
  await expect(card.getByRole("button", { name: "다시 하기" })).toBeVisible();
  await expect(card.locator("ol.ai-steps li.bad")).toContainText("쪽 방향");
  await quiet();
  await shot(page, "f12_03_쪽방향실패");
  // ② 실패로 가게: ① 은 표지(돌릴 쪽 없음 → 바로 ②), ② 는 표지 없음
  setPrompt("orient", "<<EX_ORIENT>>{}<<END>>");
  setPrompt("read", "가상 읽기 지시문(표지 없음)");
  await card.getByRole("button", { name: "다시 하기" }).click();
  await expect(card.getByRole("alert")).toContainText("2쪽을 읽지 못했습니다", { timeout: 60_000 });
  await expect(card.getByRole("button", { name: "다시 하기" })).toBeVisible();
  await expect(card.locator("ol.ai-steps li.bad")).toContainText("글자");
  await expect(card.locator("ol.ai-steps li").first().locator(".chip.ok")).toHaveText("끝남");
  await quiet();
  await shot(page, "f12_04_글자읽기실패");
  // 다시 하기 → ② 성공(시험 정보 같음) → ③ → 검수
  setPrompt("read", `<<EX_READ>>${meta("가상실패중")}<<END>>`);
  await card.getByRole("button", { name: "다시 하기" }).click();
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 90_000 });
  await expect(page.locator("#toasts .toast.bad")).toHaveCount(0);
  await shot(page, "f12_05_다시하기_검수");
});

test("끝: 시험 DB 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
});
