// 입시의 글이 화면에 실제로 있는 것과 같은가 — ① 사용 안내의 규칙 글: 그림 글자 없이, 화면의 칩 이름 그대로(원장님 요구 9)
//   ② 작업공간 B 엑셀 백업의 '진단' 시트: 화면의 [총평] 칸에 쓴 글이 '총평' 칸에 나옴(틀33 — 전에는 작업공간 A 의 칸 이름).
// 자료는 모두 가상. BEFORE=1 이면 고치기 전 화면에서 같은 차례로 사진만 찍는다.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";
import { checkCol } from "./check_col";
import { apiCall, openAs, settled, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.beforeAll(resetDb);
const BEFORE = !!process.env.BEFORE;
const shot = shooter("admission_words");
const ME = "owner@test.kr", LOAD = { timeout: 15_000 }, WIDE = { width: 1707, height: 897 };
const REPORT = "가상 총평: 영어 성적이 3학년에 올랐고 출결 감점이 없습니다.";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let sid = "";

test("준비: 입시 켜기 · 작업공간 B 가상 학생 하나", async ({ request }) => {
  sql("update core.workspace_areas set ready = true where area = 'admission'");
  const tk = await token(request, ME, "원장");
  const ct = (await apiCall(request, "me", {}, tk, "yonsei")).centers.find((c: { workspace_id: string }) => c.workspace_id === "yonsei");
  sid = (await apiCall(request, "studentSave", { name: "가상총평", center_id: ct.id, school_name: "가상중학교" }, tk, "yonsei")).id;
  await apiCall(request, "studentTrackSave", { student_id: sid, school_year: 2028 }, tk, "yonsei");
});

test("사용 안내 글에 그림 글자가 없음(안내 글 파일 모두 · 두 작업공간)", () => {
  test.skip(BEFORE, "고치기 전 사진");
  const src = `${import.meta.dirname}/../../web/src`;
  const files = [...readdirSync(`${src}/shell/guide`).filter((f) => f.endsWith(".ts")).map((f) => `shell/guide/${f}`),
    ...readdirSync(`${src}/areas`).flatMap((a) => readdirSync(`${src}/areas/${a}`).filter((f) => /guide|help/.test(f) && f.endsWith(".ts")).map((f) => `areas/${a}/${f}`))];
  expect(files.length, "안내 글 파일을 찾음").toBeGreaterThan(8);
  // ◀ ▶ 는 화면 단추에 그대로 적힌 화살표라 그림 글자로 치지 않는다
  const bad = files.flatMap((f) => readFileSync(`${src}/${f}`, "utf8").split("\n").flatMap((l, i) => [...l.matchAll(/\p{Extended_Pictographic}/gu)].filter((m) => !"◀▶".includes(m[0])).map((m) => `${f}:${i + 1} ${m[0]}`)));
  expect(bad).toEqual([]);
});

/** 사용 안내 창의 [규칙 · 셈 설명]을 열고 그 글이 보이게 */
async function rules(page: Page, line: string, name: string): Promise<void> {
  await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click();
  const d = page.locator("dialog[open][aria-label='사용 안내']");
  await d.getByRole("tab", { name: "규칙 · 셈 설명", exact: true }).click();
  const l = d.locator("li").filter({ hasText: line }).first();
  await l.scrollIntoViewIfNeeded();
  await settled(page);
  await shot(page, name);
  if (!BEFORE) await expect(d).not.toContainText(/[🚨🔒]/u);
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
}

test("작업공간 B: 화면에서 총평을 저장 → 목록의 칩은 '주의'이고 안내 글도 '주의' → 백업 '진단' 시트의 '총평' 칸에 그 글", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await openAs(page, ME, `/#/yonsei/students/${sid}/record`);
  const f = page.getByLabel("점수 넣기", { exact: true });
  await f.getByLabel("영어 3학년 1학기").selectOption("B", LOAD);
  await f.getByLabel("총평", { exact: true }).fill(REPORT);
  await page.getByRole("button", { name: "점수 저장" }).click();
  await expect(page.locator(".card[aria-label='총평']")).toContainText(REPORT, LOAD);
  await page.locator(".card[aria-label='총평']").scrollIntoViewIfNeeded();
  await shot(page, "1_화면의_총평");
  await page.goto("/#/yonsei/record");
  const tr = page.locator(".content tbody tr").filter({ hasText: "가상총평" });
  await expect(tr.locator(".chip.bad"), "목록 '성적 주의' 칸 칩의 글자").toHaveText("주의", LOAD);
  if (!BEFORE) await checkCol(page, tr, "생기부 점수", "주의");
  await shot(page, "2_목록의_칩");
  await page.setViewportSize({ width: 1280, height: 897 });
  if (!BEFORE) await checkCol(page, tr, "생기부 점수", "주의");
  await shot(page, "2_목록의_칩_1280");
  await page.setViewportSize(WIDE);
  await page.getByRole("group", { name: "빠른 거름" }).getByRole("button", { name: /^주의/ }).click();
  await expect(page.locator(".content table.t tbody tr"), "거름 '주의'는 그대로").toHaveCount(1);
  await expect(tr).toHaveCount(1);
  await page.getByRole("group", { name: "빠른 거름" }).getByRole("button", { name: /^전체/ }).click();
  await rules(page, "B 이하가 있다는 뜻", "3_규칙글_B");
  if (!BEFORE) {
    await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click();
    const d = page.locator("dialog[open][aria-label='사용 안내']");
    await d.getByRole("tab", { name: "규칙 · 셈 설명", exact: true }).click();
    await expect(d).toContainText("'성적 주의' 칸의 '주의'는 영어 또는 국어·사회에 B 이하가 있다는 뜻입니다.");
    await page.keyboard.press("Escape");
  }
  // 백업 파일을 받아 '진단' 시트를 연다
  await page.goto("/#/yonsei/apply/settings");
  await page.getByLabel("엑셀로 내보내기", { exact: true }).getByRole("button", { name: "엑셀로 내보내기" }).click(LOAD);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), page.getByRole("dialog", { name: "엑셀로 내보내기" }).getByRole("button", { name: "내려받기" }).click()]);
  const rows = (await readXlsx(new Uint8Array(readFileSync(await dl.path())))).find((s) => s.name === "진단")!.rows as unknown[][];
  const at = rows[0].indexOf(BEFORE ? "옛 과학고 보고서" : "총평"), mine = rows.slice(1).find((r) => String(r[0]).startsWith("가상총평"))!;
  // 받은 파일의 시트를 표로 옮겨 사진에 남긴다(가상 자료)
  const paper = await page.context().newPage();
  await paper.setViewportSize({ width: 1707, height: 300 });
  const esc = (v: unknown) => String(v ?? "").slice(0, 60).replace(/[&<]/g, (c) => (c === "&" ? "&amp;" : "&lt;"));
  await paper.setContent(`<body style="font:15px sans-serif;padding:16px"><p>${esc(dl.suggestedFilename())} › 진단 시트(받은 파일을 그대로 옮김, 긴 칸은 60자까지)</p><table border="1" cellpadding="8" style="border-collapse:collapse">${rows.map((r) => `<tr>${rows[0].map((_, i) => `<td>${esc(r[i])}</td>`).join("")}</tr>`).join("")}</table>`);
  await shot(paper, "4_백업파일_진단시트");
  await paper.close();
  expect(mine[at], "그 칸의 값 = 화면에서 쓴 총평").toBe(REPORT);
  if (!BEFORE) expect(rows[0].join(" "), "작업공간 B 의 시트에 과학고 이름 없음").not.toContain("과학고");
});

test("작업공간 A 자소서: 규칙 글도 목록의 칩 이름('잠금')으로", async ({ page }) => {
  await page.setViewportSize(WIDE);
  await openAs(page, ME, "/#/weiz/essay");
  await rules(page, "선생님이 고친 횟수", "5_규칙글_A_자소서");
});

test("끝: 시험 DB 영역 다시 끄기", () => { sql("update core.workspace_areas set ready = false where area = 'admission'"); });
