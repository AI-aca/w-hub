// 기출 분석을 선생님이 하는 일 순서로 화면에서 끝까지(PC 1707) — 앞 걷기가 누르지 않은 곳:
//   엑셀(.xlsx) 올리기 → 존칭·오타 검사 → 시험지 사진·PDF 올려 분석(가짜 AI tests/local/fake_ai.ts — 실제 AI 는 부르지 않음) → 한글 내려받기(.hwpx)
//   → 내려받은 파일 안의 문항 수 · 총평이 화면과 같은지.
//   누른 수 = 단추·링크·탭·고르기 한 번(글자 넣기·파일 고르기는 따로). 새로 고침 확인은 page.reload() 뒤 화면 값.
//   존칭·오타 검사의 지시문은 서버 코드에 고정이라 가짜 AI 표지를 넣을 수 없다 → 그 응답만 브라우저에서 흉내(analysis.spec 과 같은 방식).
// 자료는 모두 가상(가상 학교 · 가상 문항). 사진은 SHOTS_DIR 아래 analysis_walk/.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { inflateRawSync } from "node:zlib";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { API, SIGN, WEB } from "./urls";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/analysis_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const SCH = "가상걷기중";
const C1 = "달빛(지역)"; // 시험 DB 의 가명 센터(tests/local/test_centers.sql)
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); await l.press("Tab"); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); clicks = 0; typed = 0; };
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
async function shot(page: Page, name: string) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); }

/** ZIP(.hwpx) 안 파일 하나를 풀어 글자로(로컬 파일 머리 기준 — 저장·deflate 둘 다) */
function unzipText(b: Buffer, want: RegExp): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while ((i = b.indexOf("PK\x03\x04", i, "latin1")) >= 0) {
    const method = b.readUInt16LE(i + 8), size = b.readUInt32LE(i + 18), nlen = b.readUInt16LE(i + 26), xlen = b.readUInt16LE(i + 28);
    const name = b.subarray(i + 30, i + 30 + nlen).toString("utf8"), start = i + 30 + nlen + xlen;
    if (want.test(name)) { const raw = b.subarray(start, start + size); out[name] = (method === 8 ? inflateRawSync(raw) : raw).toString("utf8"); }
    i = start + size;
  }
  return out;
}
/** 한글 본문 XML → 문단 글자 목록 */
const paras = (xml: string) => [...xml.matchAll(/<hp:p\b[\s\S]*?<\/hp:p>/g)].map((m) => [...m[0].matchAll(/<hp:t>([^<]*)<\/hp:t>/g)].map((t) => t[1]).join("")).filter(Boolean);

test.beforeAll(() => { resetDb(); });

test("준비: 영역 켜기 · 과목 · 가상 학교 · 선택 목록 · 가짜 AI 키 · 시험지 분석 지시문(가짜 AI 표지)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '${SCH}', '중')`);
  S.sc = ((await call(request, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === SCH)!.id;
  await call(request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
  await call(request, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서답형"] });
  await call(request, "anaCodesSave", { kind: "unit", subject: "수학", level: "중", names: [`[중2] 가상 수와 식 (${year + 1 - 2 >= 2024 ? "22개정" : "15개정"})`] });
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const meta = JSON.stringify({ school: { text: SCH }, year: { text: `${year}학년도`, value: year }, grade: { text: "2학년", value: 2 }, semester: { text: "1학기", value: 1 },
    period: { text: "1학기 기말고사", value: "기말" }, subject: { text: "수학", value: "수학" } });
  const P: [string, string][] = [["common", "가상 공통 지시문"], ["orient", "<<EX_ORIENT>>{}<<END>>"], ["read", `<<EX_READ>>${meta}<<END>>`], ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]];
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${P.map(([k, c]) => `('weiz', 'exam_analysis', '${k}', 1, '${c.replace(/'/g, "''")}', 'owner@test.kr')`).join(", ")}`);
});

test("기출 분석 걷기(1707): 엑셀 올리기 → 존칭·오타 검사 → AI 분석 → 한글 내려받기", async ({ page }, info) => {
  test.setTimeout(600_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const main = page.locator(".main");
  const chip = main.locator(".head .chip").filter({ hasText: "문항" });

  // 1. 문항 입력 화면 찾아가기: 위 띠 [내신] → 옆 [문항 입력] → 센터 → 조건 줄(학년도 · 학교 · 학년 · 시험)
  await press(page.locator(".top .menu").getByRole("link", { name: "내신", exact: true }));
  await press(page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "문항 입력", exact: true }));
  await pick(page.getByLabel("센터", { exact: true }), { label: C1 });
  await pick(page.getByLabel("학년도", { exact: true }), String(year));
  const sc = page.getByLabel("학교", { exact: true });
  await pick(sc, (await sc.locator("option", { hasText: SCH }).getAttribute("value"))!);
  await pick(page.getByLabel("학년", { exact: true }), { label: "2학년" });
  await press(page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }));
  await expect(page.getByRole("table", { name: "문항 입력 표" })).toBeVisible();
  await shot(page, "01_문항입력_빈시험");
  done("1. 문항 입력 화면 · 시험 고르기");

  // 2. 엑셀(.xlsx) 올리기: 3문항 + 총평 행
  const head = ["학교", "학기", "중간/기말", "학년", "번호", "형태", "유형", "단원", "난이도", "문항 내용"];
  const unit = `[중2] 가상 수와 식 (${year + 1 - 2 >= 2024 ? "22개정" : "15개정"})`;
  const rows = [head, [SCH, `${year}학년도 1학기`, "중간", "2", "1", "객관식", "계산", unit, "중", "가상 지수법칙 계산"],
    [SCH, `${year}학년도 1학기`, "중간", "2", "2", "객관식", "개념", unit, "하", "가상 다항식의 덧셈"],
    [SCH, `${year}학년도 1학기`, "중간", "2", "서답형 1", "서답형", "추론", unit, "상", "가상 식의 값 서술"], [], ["총평", "기본 계산 위주의 시험이였습니다."]];
  const xlsx = Buffer.from(xlsxBytes([{ name: "문항", rows }]));
  const box = page.getByRole("dialog", { name: "엑셀로 올리기" });
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), press(page.locator(".head").getByRole("button", { name: "엑셀로 넣기" }))]);
  await fc.setFiles({ name: "가상문항.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: xlsx });
  await expect(box).toContainText("문항 3개");
  await expect(box).toContainText("총평 있음");
  await shot(page, "02_엑셀_미리보기");
  await prShot(page, 831, "qupload-preview");
  await press(box.getByRole("button", { name: "적용" }));
  await expect(box).toHaveCount(0, { timeout: 30_000 });
  await expect(chip).toContainText("3문항");
  await page.reload();
  await expect(chip).toContainText("3문항");
  await expect(main.getByLabel("3번째 줄 세부 내용")).toHaveValue("가상 식의 값 서술");
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("기본 계산 위주의 시험이였습니다.");
  await shot(page, "03_엑셀_적용뒤_새로고침");
  await prShot(page, 831, "qinput"); await prShot(page, 831, "qinput-1280", 1280);
  done("2. 엑셀(.xlsx) 올리기", "남음(3문항 · 총평)");

  // 3. 존칭·오타 검사: '이였습니다' → '이었습니다'(가짜 응답)
  await page.route((u) => u.href.endsWith("/api"), async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== "anaSpell") return r.fallback();
    if (!b.items?.length) return r.fulfill({ json: { ok: true, disabled: false } });
    return r.fulfill({ json: { ok: true, fixes: [{ id: "comment", wrong: "이였습니다", right: "이었습니다", reason: "맞춤법" }] } });
  });
  await press(page.getByRole("button", { name: "존칭·오타 검사" }));
  const sp = page.getByRole("dialog", { name: "존칭·오타 검사" });
  await expect(sp).toContainText("고칠 곳이 1곳");
  await page.waitForTimeout(400); // 창 열리는 움직임
  await shot(page, "04_존칭오타_창");
  await press(sp.getByRole("button", { name: "모두 고치기" }));
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("기본 계산 위주의 시험이었습니다.");
  await page.unroute((u) => u.href.endsWith("/api"));
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 15_000 });
  await page.reload();
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("기본 계산 위주의 시험이었습니다.");
  done("3. 존칭·오타 검사 → 모두 고치기", "남음(고친 총평)");

  // 4. 시험지 사진·PDF 올려 분석: 같은 학교 1학기 기말 · 그림 2장 → 확인 → (쪽 방향 그대로) → 검수 → 확정
  await press(page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 기말" }));
  await press(page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }));
  const dlg = page.locator("dialog[open]");
  await expect(dlg.getByLabel("학교", { exact: true })).toHaveValue(String(S.sc));
  await dlg.getByLabel("시험지 그림 파일").setInputFiles([{ name: "p1.png", mimeType: "image/png", buffer: PNG }, { name: "p2.png", mimeType: "image/png", buffer: PNG }]);
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(2);
  await shot(page, "05_AI_고르기");
  await press(dlg.getByRole("button", { name: "다음" }));
  await expect(dlg.locator(".ai-sum")).toContainText(`${year}학년도 ${SCH} 2학년 1학기 기말 수학, 시험지 2쪽 — 맞습니까?`);
  await press(dlg.getByRole("button", { name: "맞습니다, 올리기" }));
  const rot = page.getByRole("region", { name: "쪽 방향 확인" });
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rot.or(rv)).toBeVisible({ timeout: 90_000 });
  if (await rot.isVisible()) await press(rot.getByRole("button", { name: "이 방향으로 읽기" }));
  await expect(rv).toBeVisible({ timeout: 90_000 });
  const grid = rv.getByRole("table", { name: "AI 분석 초안" });
  await expect(grid.locator("tbody tr")).toHaveCount(3);
  await shot(page, "06_AI_검수");
  // 선택 목록 밖 난이도(특상) → 상
  await pick(grid.getByLabel("3번째 줄 난이도"), "상");
  const box2 = rv.getByTestId("ai-todo");
  await expect(box2).toBeVisible();
  await expect(async () => {
    for (const c of await box2.getByRole("checkbox").all()) if (!(await c.isChecked())) { clicks++; await c.check(); }
    await expect(rv.getByRole("button", { name: "확정 저장" })).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await press(rv.getByRole("button", { name: "확정 저장" }));
  await expect(page.getByText("확정했습니다(문항 3개).")).toBeVisible();
  await expect(chip).toContainText("3문항");
  // ④ 총평은 확정한 문항으로 확정 뒤에 쓴다(항목 150 · PR 307): 그동안 '④ 총평' 카드 → 끝나면 표를 다시 불러 총평 칸에(naesin_ai.spec 과 같음)
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("가상 총평: 개념과 계산이 고르게 출제되었습니다.", { timeout: 60_000 });
  await expect(page.getByRole("region", { name: "AI 총평" })).toHaveCount(0);
  const comment = await main.getByLabel("문항 분석 총평").inputValue();
  await page.reload();
  await expect(chip).toContainText("3문항");
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue(comment);
  await shot(page, "07_AI_확정뒤_새로고침");
  done("4. 시험지 사진·PDF 올려 분석(가짜 AI) → 검수 → 확정", "남음(3문항 · 총평)");

  // 5. 한글 내려받기: 파일 안 문항 수 · 총평을 화면과 대조
  const nos = await page.getByRole("table", { name: "문항 입력 표" }).locator("tbody tr").evaluateAll((trs) => trs.map((tr) => (tr.querySelector("input[aria-label$='번호']") as HTMLInputElement | null)?.value ?? "").filter(Boolean));
  const dl = page.waitForEvent("download");
  await press(page.getByRole("button", { name: "한글 내려받기" }));
  const hx = page.getByRole("dialog", { name: "한글 파일 확인" });
  // 알릴 것이 있으면 파일을 만든 뒤 창이 뜬다(작성기를 처음 불러오느라 몇 초) — 창과 내려받기 중 먼저 오는 것을 기다림
  if (await Promise.race([dl.then(() => false), hx.waitFor({ state: "visible", timeout: 60_000 }).then(() => true)])) { await shot(page, "08_한글_알림창"); await press(hx.getByRole("button", { name: "그래도 내려받기" })); }
  const d = await dl;
  const path = info.outputPath("walk.hwpx");
  await d.saveAs(path);
  const files = unzipText(readFileSync(path), /^Contents\/section\d+\.xml$/);
  const text = Object.values(files).flatMap(paras);
  writeFileSync(info.outputPath("walk_hwpx_paras.json"), JSON.stringify({ nos, text }, null, 1));
  // 1번은 확정 때 원문(가짜 AI 원문 "가상 문항 글")과 이어져 원문으로, 2번·서답형 1 은 저장된 문항 내용으로 들어간다
  const forms = await page.getByRole("table", { name: "문항 입력 표" }).locator("tbody tr").evaluateAll((trs) => trs.map((tr) => (tr.querySelector("select[aria-label$='형태']") as HTMLSelectElement | null)?.value ?? "").filter(Boolean));
  const found = { name: d.suggestedFilename(), screen: { nos, forms, comment }, paras: text.length, numbers: text.filter((t) => /^(0\d|서답형 \d+)$/.test(t)),
    strip: text.find((t) => t.startsWith("문항 ")) ?? "", hasComment: text.some((t) => t.includes(comment)),
    contents: ["가상 문항 글", "가상 연립방정식 활용", "가상 확률 서술"].map((c) => text.some((t) => t.includes(c))) };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/hwpx.json`, JSON.stringify(found, null, 1));
  expect(found.contents, "문항 본문 셋이 모두 파일에").toEqual([true, true, true]);
  expect(found.numbers, "파일의 문항 번호 = 화면 문항").toEqual(["01", "02", "서답형 1"]);
  // 시험 정보 줄의 객관식 · 서답형 수 = 화면 형태 칸(총괄 결정 12-22 — 전에는 본문 선지 묶음만 세어 '객관식 0 · 서답형 3')
  const mc = forms.filter((f) => /객관/.test(f)).length;
  expect(found.strip.replace(/\s+/g, " "), "시험 정보 줄 = 화면 문항 수 · 형태 칸").toBe(`문항 ${nos.length} 객관식 ${mc} 서답형 ${nos.length - mc}`);
  expect([nos.length, mc]).toEqual([3, 2]);
  done("5. 한글 내려받기", "-", `파일 문항 ${found.numbers.length}개 · 정보 줄 '${found.strip.replace(/\s+/g, " ")}' · 화면 형태 ${forms.join("/")} · 총평 파일에 ${found.hasComment ? "있음" : "없음"}`);
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
});
