// 항목 150 걷기(1707, 원장님 말씀 하나씩 — 총괄 지시): 위 메뉴 [내신] → 기출 분석 › 문항 입력 → [시험지 사진·PDF 올려 분석]부터 확정 · 리포트까지,
//   그리고 앞 시험(naesin_ai · naesin_ai_bundle)이 보지 않은 것 — 과목 고르기와 작업공간마다 AI 대상 과목(A 수학·과학 · B 영어) · 30MB 넘는 파일 ·
//   여러 쪽 PDF(쪽 그림으로) · 분석 중에 다른 화면에 갔다 오기 / 새로 고침(이어 보임) · ③ 문항 분석 실패 → [다시 하기] · 확정 뒤 문항 입력 표 · 총평.
//   가짜 AI(tests/local/fake_ai.ts 표지) · 가짜 저장소. 실제 AI · 실제 시험지는 쓰지 않는다. 사진은 SHOTS_DIR 이 있을 때만.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { homepageOn } from "./homepage_on";
import { API, SIGN, WEB } from "./urls";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = calYear;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 표의 고르기 칸 가운데 고른 글이 칸보다 긴 것(clientWidth 는 반올림한 값이라 1px 여유) */
const cut = (t: Locator): Promise<string[]> => t.locator("tbody select").evaluateAll((all) => (all as HTMLSelectElement[]).flatMap((e) => {
  const st = getComputedStyle(e), c = document.createElement("canvas").getContext("2d")!; c.font = st.font;
  const text = e.selectedOptions[0]?.text ?? "", room = e.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
  return c.measureText(text).width > room + 1 ? [`${e.getAttribute("aria-label")}: ${text}`] : [];
}));
/** 가상 PDF 세 쪽(A4) — 스캔본처럼 글자 층 없이 도형만 */
function pdf3(): Buffer {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>"];
  for (let i = 0; i < 3; i++) {
    const body = `0 g 60 ${700 - i * 100} 400 10 re f`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${objs.length + 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
const meta = (school: string, subject: string) => JSON.stringify({ school: { text: school }, year: { text: `${year}학년도`, value: year }, grade: { text: "2학년", value: 2 },
  semester: { text: "1학기", value: 1 }, period: { text: "1학기 기말고사", value: "기말" }, subject: { text: subject, value: subject } });
const setPrompt = (key: string, content: string, ws = "weiz") =>
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('${ws}', 'exam_analysis', '${key}', (select coalesce(max(version), 0) + 1 from ai.prompts where workspace_id = '${ws}' and area = 'exam_analysis' and key = '${key}'), '${content.replace(/'/g, "''")}', 'owner@test.kr')`);

test("준비: 두 작업공간 영역 · 과목(수학 · 영어) · 가상 학교 · 선택 목록 · 저장된 시험(중복용) · AI 키 · 지시문(가짜 AI 표지)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id in ('weiz', 'yonsei') and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  const me = await call(request, "me");
  S.cid = (me.centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  S.ycid = (me.centers as J[]).filter((c) => c.workspace_id === "yonsei")[0].id;
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  await call(request, "naesinSubjectSave", { center_id: S.cid, name: "영어", layout: "english", sort: 20 });
  await call(request, "naesinSubjectSave", { center_id: S.ycid, name: "영어", layout: "english", sort: 10 }, "yonsei");
  await call(request, "naesinSubjectSave", { center_id: S.ycid, name: "수학", layout: "basic", sort: 20 }, "yonsei");
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상걷기중', '중'), ('weiz', ${S.cid}, '가상옆동중', '중'), ('yonsei', ${S.ycid}, '가상영어중', '중')`);
  const boot = await call(request, "naesinPick", { area: "analysis" });
  S.sc = (boot.schools as J[]).find((s) => s.name === "가상걷기중")!.id;
  S.sc2 = (boot.schools as J[]).find((s) => s.name === "가상옆동중")!.id;
  S.ysc = ((await call(request, "naesinPick", { area: "analysis" }, "yonsei")).schools as J[]).find((s) => s.name === "가상영어중")!.id;
  await call(request, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하", "특상"] });
  await call(request, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서답형"] });
  // 유형 선택 목록: 일반/교과 · 신경향만(융합 없음 — AI 범주가 목록에 있을 때만 유형 칸에, 총괄 결정 12-22)
  await call(request, "anaCodesSave", { kind: "qtype", subject: "수학", level: "중", names: ["일반/교과", "신경향"] });
  // 긴 단원 이름 하나(검수 표 단원 칸이 잘리지 않는지 — 항목 150 실제 AI 확인 12-22). 2026학년도 중2 = 22개정
  await call(request, "anaCodesSave", { kind: "unit", subject: "수학", level: "중", names: ["[중2] 다항식의 곱셈과 인수분해 연습 (22개정)"] });
  const q = { no: "1", form: "객관식", source: "", qtype: "", unit: "", difficulty: "중", variant: "", content: "가상 기존 문항", note: "" };
  await call(request, "anaSave", { school_id: S.sc, school_year: year, subject: "수학", grade: 2, semester: 1, period: "기말", comment: "", questions: [q] });
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  // ① 둘째 쪽 90°(선생님 확인에서 멈춤 — 다른 화면에 갔다 오기 시험) · ② 시험 정보(학교는 옆 학교 — 미스매칭) · ③ 처음에는 표지 없음(가짜 AI 400 → 실패) · ④ 총평
  for (const [k, c] of [["common", "가상 공통 지시문"], ["orient", `<<EX_ORIENT>>{"#2":90}<<END>>`], ["read", `<<EX_READ>>${meta("가상옆동중", "수학")}<<END>>`],
    ["analyze_basic", "가상 분석 지시문(표지 없음)"], ["summary", "<<EX_SUMMARY>>"]]) setPrompt(k, c);
  // 작업공간 B(영어): 시작 창까지만 보므로 지시문은 있기만
  for (const [k, c] of [["common", "가상 공통"], ["orient", "<<EX_ORIENT>>{}<<END>>"], ["read", `<<EX_READ>>${meta("가상영어중", "영어")}<<END>>`],
    ["analyze_english", "<<EX_ANALYZE>>"], ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]]) setPrompt(k, c, "yonsei");
});

test("걷기 1(작업공간 A): 위 메뉴 → 문항 입력 → 시작 창(학교 · 학년도 · 학년 · 학기 · 중간/기말 · 과목) · 영어는 대상 아님 · 30MB 넘는 파일 · 여러 쪽 PDF → 확인 → 중복 경고", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await homepageOn(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "내신", exact: true }).click();
  await page.locator("aside").getByRole("link", { name: "문항 입력", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("문항 입력");
  await shot(page, "w150_01_문항입력");
  // 조건 줄에서 센터 · 학교 · 학년 · 시험(1학기 기말) · 과목을 고르면 [시험지 사진·PDF 올려 분석] 단추가 나온다(고르기 전에는 "조건 줄에서 학교·학년·시험을 고르세요")
  const head = page.locator("main .head");
  if (await head.getByLabel("센터", { exact: true }).count()) await head.getByLabel("센터", { exact: true }).selectOption(String(S.cid));
  await head.getByLabel("학년도", { exact: true }).selectOption(String(year)); // 처음에는 성적 줄이 있는 해(없으면 오늘의 학년도)로 열린다
  await head.getByLabel("학교", { exact: true }).selectOption(String(S.sc));
  await head.getByLabel("학년", { exact: true }).selectOption("2");
  await head.getByRole("button", { name: "1학기 기말", exact: true }).click();
  await head.getByLabel("과목", { exact: true }).selectOption("수학");
  await expect(page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" })).toBeVisible({ timeout: 15_000 });
  await shot(page, "w150_01b_조건줄고름");
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  const dlg = page.locator("dialog[open]");
  for (const l of ["학교", "학년도", "학년", "학기", "시험", "과목"]) await expect(dlg.getByLabel(l, { exact: true })).toBeVisible();
  await dlg.getByLabel("학교", { exact: true }).selectOption(String(S.sc));
  await dlg.getByLabel("학년", { exact: true }).selectOption("2");
  await dlg.getByLabel("학기", { exact: true }).selectOption("1");
  await dlg.getByLabel("시험", { exact: true }).selectOption("기말");
  // 과목: 영어는 이 작업공간(A)의 AI 대상이 아님 — 까닭을 보이고 [다음]을 끔
  await dlg.getByLabel("과목", { exact: true }).selectOption("영어");
  await expect(dlg).toContainText("AI 분석 대상 과목은 수학·과학");
  await shot(page, "w150_02_영어는대상아님_A");
  await dlg.getByLabel("과목", { exact: true }).selectOption("수학");
  await expect(dlg).not.toContainText("AI 분석 대상 과목은");
  // 30MB 넘는 파일: 쪽을 더하지 않고 까닭
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "큰파일.png", mimeType: "image/png", buffer: Buffer.alloc(31 * 1024 * 1024, 1) });
  await expect(dlg.getByRole("alert")).toContainText("파일 한 개는 30MB 까지입니다");
  await expect(dlg.getByRole("list", { name: "올릴 쪽" })).toHaveCount(0);
  await shot(page, "w150_03_30MB넘음");
  // 여러 쪽 PDF(스캔처럼 그림뿐): 브라우저가 쪽마다 그림으로 → 세 쪽
  await dlg.getByLabel("시험지 그림 파일").setInputFiles({ name: "가상스캔.pdf", mimeType: "application/pdf", buffer: pdf3() });
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(3, { timeout: 30_000 });
  await expect(dlg.getByTestId("ai-render")).toHaveCount(0);
  await shot(page, "w150_04_PDF세쪽");
  await dlg.getByRole("button", { name: "다음" }).click();
  await expect(dlg.locator(".ai-sum")).toHaveText(`${year}학년도 가상걷기중 2학년 1학기 기말 수학, 시험지 3쪽 (PDF 1개 포함) — 맞습니까?`);
  await shot(page, "w150_05_맞습니까");
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  const dup = page.locator("dialog[open]").last();
  await expect(dup.getByRole("heading", { name: "이미 등록된 시험입니다" })).toBeVisible();
  await shot(page, "w150_06_중복경고");
  await dup.getByRole("button", { name: "그래도 새로 분석" }).click();
  // 쪽 방향 확인에서 멈춘 채로 다른 화면에 갔다 오기 · 새로 고침 → 같은 분석이 이어 보임
  const rot = page.getByRole("region", { name: "쪽 방향 확인" });
  await expect(rot).toBeVisible({ timeout: 60_000 });
  await page.locator("aside").getByRole("link", { name: "출제 통계", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("출제 통계");
  await page.locator("aside").getByRole("link", { name: "문항 입력", exact: true }).click();
  await expect(rot).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.getByRole("region", { name: "쪽 방향 확인" })).toBeVisible({ timeout: 30_000 });
  await shot(page, "w150_07_갔다와도이어보임");
  // 쪽 그림을 못 받으면 '불러오는 중'으로 남지 않고 알린 뒤 [다시 불러오기]로 받는다
  const isApi = (u: URL) => u.href === API;
  await page.route(isApi, async (r) => { if (r.request().postDataJSON()?.action === "anaAiImage") await r.abort(); else await r.continue(); });
  await page.reload();
  const rePic = rot.getByRole("button", { name: /쪽 그림 다시 불러오기$/ });
  await expect(rot).toBeVisible({ timeout: 30_000 });
  const n = await rot.getByTestId("ai-rot-page").count();
  await expect(rePic).toHaveCount(n);
  await expect(rot).not.toContainText("불러오는 중");
  await shot(page, "w150_07b_쪽그림못받음");
  await page.unroute(isApi);
  for (let i = n; i > 0; i--) { await rePic.first().click(); await expect(rePic).toHaveCount(i - 1); }
  await expect(rot.locator("img")).toHaveCount(n);
  await page.getByRole("region", { name: "쪽 방향 확인" }).getByRole("button", { name: "이 방향으로 읽기" }).click();
  // 미스매칭: 시험지의 학교가 다름 → 시험지 정보가 우선
  const mm = page.locator("dialog[open]").filter({ hasText: "시험지 정보가 우선입니다" });
  await expect(mm).toBeVisible({ timeout: 60_000 });
  await expect(mm.getByRole("table", { name: "시험 정보 대조" })).toContainText("가상옆동중");
  await shot(page, "w150_08_미스매칭");
  await mm.getByRole("button", { name: "시험지 정보로 바꾸기" }).click();
  // ③ 실패(지시문에 가짜 AI 표지 없음) → [다시 하기]
  const prog = page.getByRole("region", { name: "AI 분석 진행" });
  await expect(prog.getByRole("alert")).toBeVisible({ timeout: 90_000 });
  await shot(page, "w150_09_분석실패");
  setPrompt("analyze_basic", `<<EX_ANALYZE>>${JSON.stringify({ q1: { note: "가상 AI 비고: 그래프 그림 확인", unit: "[중2] 다항식의 곱셈과 인수분해 연습 (22개정)" }, q3: { note: "가상 AI 비고: 서술 기준 확인" } })}<<END>>`);
  await prog.getByRole("button", { name: /다시/ }).first().click();
  const ok = page.locator("dialog[open]").filter({ hasText: "다시" });
  if (await ok.count()) await ok.getByRole("button", { name: "다시 하기" }).click();
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 90_000 });
  await expect(rv.getByRole("table", { name: "AI 분석 초안" }).locator("tbody tr")).toHaveCount(3);
  // 수학(작업공간 A)은 검수 표에 범주 칸이 그대로(영어에서만 감춤 — 12-22) · AI 값이 처음 값
  await expect(rv.getByRole("table", { name: "AI 분석 초안" }).locator("thead th", { hasText: "범주" })).toHaveCount(1);
  await expect(rv.getByLabel("1번째 줄 범주")).toHaveValue("일반/교과");
  // 고른 글이 칸 끝에서 잘리지 않음('일반/교과'가 '일반/교고'로 보이던 것) — 검수 표의 고르기 칸 모두
  expect(await cut(rv.getByRole("table", { name: "AI 분석 초안" })), "고른 글이 잘린 칸").toEqual([]);
  // 확정 전 총평 작성자는 'AI 초안'
  await expect(rv.getByTestId("ai-author")).toHaveValue("AI 초안");
  // 단원 칸: 긴 이름이 잘리지 않을 만큼 넓고(300px 넘음), 칸에 올리면 이름 전체(title)
  const unit1 = rv.getByRole("table", { name: "AI 분석 초안" }).getByLabel("1번째 줄 단원");
  await expect(unit1).toHaveValue("[중2] 다항식의 곱셈과 인수분해 연습 (22개정)");
  await expect(unit1).toHaveAttribute("title", "[중2] 다항식의 곱셈과 인수분해 연습 (22개정)");
  expect((await unit1.boundingBox())!.width).toBeGreaterThan(300);
  // 고른 이름이 칸 안에 다 들어감: select 가 고른 값 길이만큼 넓어지고(field-sizing:content), 같은 글꼴 span 으로 잰 글 폭 + 좌우 여백이 select 폭 안(CI 의 넓은 글꼴에서도)
  const fit = await unit1.evaluate((e) => { const st = getComputedStyle(e); const sp = document.createElement("span"); sp.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${st.font}`; sp.textContent = (e as HTMLSelectElement).value; document.body.append(sp); const text = sp.getBoundingClientRect().width; sp.remove(); return { fs: st.getPropertyValue("field-sizing"), text: Math.round(text), pad: parseFloat(st.paddingLeft) + parseFloat(st.paddingRight), cw: e.clientWidth }; });
  expect(fit.fs, JSON.stringify(fit)).toBe("content");
  expect(fit.text + fit.pad, JSON.stringify(fit)).toBeLessThanOrEqual(fit.cw);
  await shot(page, "w150_10_검수");
  // ④ 총평이 한 번 실패하게(가짜 AI 표지 없음) — [총평 다시]가 성공하면 실패 알림이 접히는지
  setPrompt("summary", "가상 총평 지시문(표지 없음)");
  // 확정 전 확인 모두 → 확정 → 문항 입력 표 · 총평
  const box = rv.getByTestId("ai-todo");
  await expect(async () => {
    for (const c of await box.getByRole("checkbox").all()) if (!(await c.isChecked())) await c.check();
    await expect(rv.getByRole("button", { name: "확정 저장" })).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await rv.getByRole("button", { name: "확정 저장" }).click();
  const table = page.getByRole("table", { name: "문항 입력 표" });
  await expect(table.getByLabel("1번째 줄 세부 내용")).toHaveValue("가상 일차함수 그래프의 기울기를 구하는 문항입니다.", { timeout: 30_000 });
  const card = page.getByRole("region", { name: "AI 총평" });
  await expect(card.getByRole("button", { name: "총평 다시" })).toBeVisible({ timeout: 60_000 });
  const failToast = page.locator("#toasts .toast.bad").filter({ hasText: "총평을 쓰지 못했습니다" });
  // 카드가 같은 글을 보이고 있으면 오른쪽 아래에 또 띄우지 않는다(화면_기준 4-6) — 카드가 굴려서 안 보일 때만 알림
  await expect(card.getByRole("alert")).toContainText("총평을 쓰지 못했습니다");
  // 알림은 카드와 같은 순간 붙었다가 다음 그림에서, 보이기 전에 거둬진다(ui.ts toast) — 그 틈에 세지 않게 그림이 두 번 지난 뒤 한 번만 센다
  await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
  expect(await failToast.count()).toBeLessThanOrEqual((await card.getByRole("alert").evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })) ? 0 : 1);
  setPrompt("summary", "<<EX_SUMMARY>>");
  await card.getByRole("button", { name: "총평 다시" }).click();
  const again = page.locator("dialog[open]").filter({ hasText: "총평 다시" });
  if (await again.count()) await again.getByRole("button", { name: "다시 하기" }).click();
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue("가상 총평: 개념과 계산이 고르게 출제되었습니다.", { timeout: 60_000 });
  await expect(failToast).toHaveCount(0); // 성공하면 앞의 실패 알림은 접힘
  // 확정 때 받은 기출 시험 목록에는 총평이 없었다 → 새로 고치지 않고 목록으로 가도 '있음'(전에는 '-' 로 남음)
  const nav = page.getByRole("navigation", { name: "내신 화면" });
  await nav.getByRole("link", { name: "기출 시험 목록", exact: true }).click();
  const li = page.locator(".main table.t");
  await expect(li.locator("thead th").filter({ hasText: "총평" })).toBeVisible(); // 목록이 그려진 뒤에 칸 차례를 읽음(allTextContents 는 기다리지 않음)
  const col = (await li.locator("thead th").allTextContents()).findIndex((x) => x.trim().startsWith("총평"));
  await expect(li.locator("tbody tr").filter({ hasText: "2학년" }).filter({ hasText: "기말" }).locator("td").nth(col)).toHaveText("있음");
  await nav.getByRole("link", { name: "문항 입력", exact: true }).click();
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue("가상 총평: 개념과 계산이 고르게 출제되었습니다.");
  // 총평 글자 수: 600자 넘으면 눈에 띄게(자르지 않고 저장도 막지 않음)
  const cnt = page.getByTestId("sum-count");
  await expect(cnt).toHaveText(`${[..."가상 총평: 개념과 계산이 고르게 출제되었습니다."].length}자`);
  await expect(cnt).toHaveAttribute("data-over", "0");
  const long = "가상 긴 총평 ".repeat(90).trim();
  await page.getByLabel("문항 분석 총평").fill(long);
  await expect(cnt).toHaveText(`${[...long].length}자 · 권장 600자 넘음`);
  await expect(cnt).toHaveAttribute("data-over", "1");
  await page.getByLabel("문항 분석 총평").blur(); // 칸을 떠나면 저장(600자 넘어도 막지 않음)
  await expect.poll(async () => ((await call(page.request, "anaSheet", { school_id: S.sc2, school_year: year, subject: "수학", grade: 2, semester: 1, period: "기말" })).paper?.comment ?? ""), { timeout: 20_000 }).toBe(long);
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue(long);
  await shot(page, "w150_11b_총평글자수");
  // AI 가 채운 칸(총괄 결정 12-22): 유형 = 범주가 유형 목록에 있을 때만(1 · 2번 일반/교과, 3번 융합은 목록에 없어 빈칸) · AI 메모(note)는 표에 넣지 않음(12-29) · 총평 작성자 = 확정한 사람
  await expect(table.getByLabel("1번째 줄 유형")).toHaveValue("일반/교과");
  await expect(table.getByLabel("3번째 줄 유형")).toHaveValue("");
  await expect(table.getByLabel(/번째 줄 비고$/)).toHaveCount(0);
  await expect(table.getByLabel("1번째 줄 세부 내용")).not.toHaveValue(/가상 AI 비고/);
  await expect(page.getByLabel("총평 작성자", { exact: true })).not.toHaveValue("");
  expect(await cut(table), "문항 입력 표에서 고른 글이 잘린 칸").toEqual([]);
  S.headers = await table.locator("thead th").allTextContents();
  S.row1 = await table.locator("tbody tr").first().locator("input, select, textarea").evaluateAll((els) => els.map((e) => `${e.getAttribute("aria-label")}=${(e as HTMLInputElement).value}`));
  console.log("TABLE", JSON.stringify(S.headers), JSON.stringify(S.row1));
  await shot(page, "w150_11_확정뒤_표와총평");
  // 문항 리포트 → [홈페이지로 보내기] 단추(작업공간 A, 관리)
  await page.locator("aside").getByRole("link", { name: "문항 리포트", exact: true }).click();
  await expect(page.locator("main .head").getByRole("button", { name: "홈페이지로 보내기" })).toBeEnabled();
  await shot(page, "w150_12_리포트_홈페이지");
});

test("걷기 2(작업공간 B): 영어는 대상 · 수학은 대상 아님 · 홈페이지로 보내기는 작업공간 A 만", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/yonsei/naesin/qinput?c=${S.ycid}&y=${year}&s=${encodeURIComponent("영어")}&l=${encodeURIComponent("중")}&sc=${S.ysc}&g=2&e=${encodeURIComponent("1-기말")}`);
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("과목", { exact: true }).selectOption("영어");
  await expect(dlg).not.toContainText("AI 분석 대상 과목은");
  await dlg.getByLabel("과목", { exact: true }).selectOption("수학");
  await expect(dlg).toContainText("AI 분석 대상 과목은 영어");
  await shot(page, "w150_13_수학은대상아님_B");
});
