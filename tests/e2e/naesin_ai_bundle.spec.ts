// 항목 150 화면 시험(총괄 결정 1·2·13): 가상 시험지 묶음 — 같은 시험을 PDF 한 개로, 또 같은 쪽을 그림 네 장으로 올려 한글 변환 전용으로 끝까지.
//   가상 PDF 네 쪽(양면 스캔처럼 짝수 쪽이 뒤집힘 — 빨간 네모가 홀수 쪽은 왼쪽 위, 짝수 쪽은 오른쪽 아래) · 3번 문항이 2쪽에서 3쪽으로 이어짐 · 2번은 그림 선지 · 4쪽은 정답지.
//   ① 브라우저가 PDF 를 쪽마다 그림으로(pdf.js, 진행 n/N) → 시작 요청은 PDF 원본 + 쪽 그림 넷(쪽 번호 no) → ① 가짜 AI 가 짝수 쪽 180° → 쪽 방향 확인 → 돌린 그림(빨강이 왼쪽 위)
//   → ② 글자 읽기 → 한글 변환 검수(확정 단추 없음) → [한글 내려받기](이어진 3번·그림 선지, 정답지 빠짐)
//   ② 같은 쪽을 그림 네 장(JPG)으로 → 같은 원문(anaAiHwpx 문항·본문이 쪽 열쇠만 빼고 같음) → [분석·총평 이어 하기] → 보통 검수(범주 칸).
//   가짜 AI(tests/local/fake_ai.ts)는 쪽 차례(#N)로 답한다 — 실제 AI 가 이 그림을 이렇게 읽는지는 이 시험의 범위 밖.
//   자료는 모두 가상(가상 학교 가상다중). 실제 AI·저장소는 부르지 않는다.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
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
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function noOverflow(page: Page) {
  const [sw, w] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(sw).toBeLessThanOrEqual(w + 1);
}

/** 가상 PDF 네 쪽(A4 595×842pt): 홀수 쪽 빨강 왼쪽 위 · 짝수 쪽은 뒤집힌 스캔이라 오른쪽 아래. xref 위치를 맞게 적는다 */
function bundlePdf(): Buffer {
  const up = "1 0 0 rg 40 742 60 60 re f 0 g 40 600 400 8 re f", down = "1 0 0 rg 495 40 60 60 re f 0 g 155 234 400 8 re f";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R 9 0 R] /Count 4 >>",
  ];
  for (let i = 0; i < 4; i++) {
    const body = i % 2 === 0 ? up : down;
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
/** 쪽 차례마다 가짜 AI 원문(fake_ai.ts <<EX_PAGES>>) */
const PAGES = {
  "#1": { questions: [
    { number: "1", blocks: [{ type: "text", text: "가상 1번 발문" }, { type: "choices", labels: ["①", "②", "③"], items: ["가상 보기 가", "가상 보기 나", "가상 보기 다"] }] },
    { number: "2", blocks: [{ type: "text", text: "가상 2번 발문: 알맞은 그림을 고르시오." }, { type: "figure", box: [600, 100, 800, 900] }] }] },
  "#2": { questions: [{ number: "3", blocks: [{ type: "text", text: "가상 3번 앞부분" }] }] },
  "#3": { questions: [{ number: "3", continued: true, blocks: [{ type: "text", text: "가상 3번 이어짐" }] }, { number: "4", blocks: [{ type: "text", text: "가상 4번 발문" }] }] },
  "#4": { kind: "정답해설", questions: [{ number: "1", blocks: [{ type: "text", text: "가상 정답 셋째" }] }] },
};
const qinput = () => `/#/weiz/naesin/qinput?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.da}&g=2&e=${encodeURIComponent("1-중간")}`;
const key = () => ({ school_id: S.da, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });
/** 문항·본문에서 쪽 열쇠(f1p2 · f2p1 등)를 지운 모양(PDF 와 그림 여러 장은 쪽 열쇠만 다름) */
const shape = (h: J) => JSON.stringify({ numbers: h.numbers, docs: h.docs }).replace(/f\d+p\d+/g, "P");

/** 돌린 쪽 그림(fixed)의 빨강 위치: 왼쪽 위·오른쪽 아래 구역의 빨간 점 비율 */
async function redAt(page: Page, url: string): Promise<{ tl: number; br: number; w: number; h: number }> {
  return await page.evaluate(async (u) => {
    const bmp = await createImageBitmap(await (await fetch(u)).blob());
    const cv = new OffscreenCanvas(bmp.width, bmp.height), g = cv.getContext("2d")!;
    g.drawImage(bmp, 0, 0);
    const part = (x0: number, y0: number) => {
      const d = g.getImageData(Math.round(x0 * bmp.width), Math.round(y0 * bmp.height), Math.round(bmp.width * 0.2), Math.round(bmp.height * 0.12)).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 90 && d[i + 2] < 90) n++;
      return Math.round((n / (d.length / 4)) * 100) / 100;
    };
    return { tl: part(0, 0), br: part(0.8, 0.88), w: bmp.width, h: bmp.height };
  }, url);
}

test("준비: 영역·과목·가상 학교·선택 목록·AI 키·지시문(쪽 차례 표지)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('analysis', 'scores_naesin')`);
  S.owner = await token(request, "owner@test.kr");
  S.cid = ((await call(request, S.owner, "me")).centers as J[]).filter((c) => c.workspace_id === "weiz")[0].id;
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상다중', '중')`);
  S.da = ((await call(request, S.owner, "naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상다중")!.id;
  await call(request, S.owner, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상", "중", "하"] });
  await call(request, S.owner, "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["객관식", "서답형"] });
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  const meta = JSON.stringify({ school: { text: "가상다중" }, year: { text: `${year}학년도`, value: year }, grade: { text: "2학년", value: 2 }, semester: { text: "1학기", value: 1 },
    period: { text: "1차 지필평가", value: null }, subject: { text: "수학", value: "수학" } });
  const P: [string, string][] = [["common", "가상 공통 지시문"], ["orient", `<<EX_ORIENT>>{"#2":180,"#4":180}<<END>>`], ["read", `<<EX_READ>>${meta}<<END>> <<EX_PAGES>>${JSON.stringify(PAGES)}<<END>>`],
    ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]];
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${P.map(([k, c]) => `('weiz', 'exam_analysis', '${k}', 1, '${c.replace(/'/g, "''")}', 'owner@test.kr')`).join(", ")}`);
});

/** 시작 창: 한글 변환만 → 파일 고르기 → 다음 → 올리기. 시작 요청 본문을 돌려줌 */
async function startHwpx(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[], shotName = ""): Promise<J> {
  await page.goto(qinput());
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByRole("radio", { name: "한글 변환만(글자 읽기까지)" }).check();
  await dlg.getByLabel("시험지 그림 파일").setInputFiles(files);
  await expect(dlg.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(4, { timeout: 30_000 });
  await expect(dlg.getByTestId("ai-render")).toHaveCount(0);
  if (shotName) { await noOverflow(page); await shot(page, shotName); }
  await dlg.getByRole("button", { name: "다음" }).click();
  await expect(dlg.locator(".ai-sum")).toContainText("시험지 4쪽");
  await expect(dlg).toContainText("한글 변환만");
  const start = page.waitForRequest((r) => r.url() === API && r.method() === "POST" && r.postDataJSON()?.action === "anaAiStart");
  await dlg.getByRole("button", { name: "맞습니다, 올리기" }).click();
  const sb = (await start).postDataJSON() as J;
  await expect(page.locator("#toasts").getByText("시험지를 올렸습니다. AI 분석이 진행됩니다.")).toBeVisible();
  return sb;
}
/** 쪽 방향 확인(짝수 쪽 180°) → 읽기 → 한글 변환 검수 카드 */
async function toHxReview(page: Page): Promise<void> {
  const rot = page.getByRole("region", { name: "쪽 방향 확인" });
  await expect(rot).toBeVisible({ timeout: 60_000 });
  await expect(rot.getByLabel("2쪽 돌릴 각도")).toHaveValue("180");
  await expect(rot.getByLabel("4쪽 돌릴 각도")).toHaveValue("180");
  await expect(rot.getByLabel("1쪽 돌릴 각도")).toHaveValue("0");
  await rot.getByRole("button", { name: "이 방향으로 읽기" }).click();
  await expect(page.getByRole("region", { name: "한글 변환 검수" })).toBeVisible({ timeout: 60_000 });
}

test("① PDF 한 개: 쪽 그림으로 바꿔 올림 → 짝수 쪽 돌림 → 한글 변환 검수 → 한글 파일(이어진 문항·그림 선지, 정답지 빠짐)", async ({ page, request }, info) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const pdf = bundlePdf();
  const sb = await startHwpx(page, [{ name: "가상묶음.pdf", mimeType: "application/pdf", buffer: pdf }], "ai_b1_PDF쪽그림_1440");
  expect(sb.mode).toBe("hwpx");
  expect(sb.files).toEqual([{ kind: "pdf", size: pdf.length }]);
  expect((sb.pages as J[]).map((p) => [p.file, p.no, Math.max(p.width, p.height)])).toEqual([[1, 1, 2400], [1, 2, 2400], [1, 3, 2400], [1, 4, 2400]]);
  await toHxReview(page);
  const run = (await call(request, S.owner, "anaAiCheck", key())).open_run.id as number;
  const g = await call(request, S.owner, "anaAiGet", { run_id: run });
  expect([g.run.mode, (g.pages as J[]).map((p) => p.page_key)]).toEqual(["hwpx", ["f1p1", "f1p2", "f1p3", "f1p4"]]);
  expect(g.run.meta_check.fields.period.state).toBe("match"); // 1차 지필 → 중간(총괄 결정 7)
  // 돌린 쪽 그림: 뒤집힌 2쪽이 바로 섬(빨강 왼쪽 위)
  for (const pk of ["f1p1", "f1p2"]) {
    const r = await redAt(page, (await call(request, S.owner, "anaAiImage", { run_id: run, page_key: pk, which: "fixed" })).url);
    expect([r.tl > 0.1, r.br, Math.max(r.w, r.h)], pk).toEqual([true, 0, 2400]);
  }
  const hv = page.getByRole("region", { name: "한글 변환 검수" });
  await expect(hv.getByRole("button", { name: "확정 저장" })).toHaveCount(0);
  await noOverflow(page);
  await shot(page, "ai_b2_한글변환검수_1440");
  const dl = page.waitForEvent("download");
  await hv.getByRole("button", { name: "한글 내려받기" }).click();
  const ask = page.getByRole("dialog", { name: "한글 파일 확인" });
  const first = await Promise.race([dl.then(() => "dl"), ask.waitFor().then(() => "ask")]);
  if (first === "ask") await ask.getByRole("button", { name: "그래도 내려받기" }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/가상다중 2학년 1학기 중간 수학\.hwpx$/);
  const path = info.outputPath("bundle_pdf.hwpx");
  await d.saveAs(path);
  const bytes = readFileSync(path);
  for (const t of ["가상 1번 발문", "가상 3번 앞부분", "가상 3번 이어짐", "가상 4번 발문"]) expect(bytes.includes(Buffer.from(t)), t).toBe(true);
  expect(bytes.includes(Buffer.from("가상 정답 셋째"))).toBe(false);
  expect([...bytes.toString("latin1").matchAll(/PK\x03\x04[\s\S]{26}(BinData\/[\w.]+)/g)].length).toBe(1); // 2번 그림 선지
  S.pdfShape = shape(await call(request, S.owner, "anaAiHwpx", { run_id: run }));
  await call(request, S.owner, "anaAiCancel", { run_id: run });
});

test("② 같은 쪽을 그림 네 장으로: 같은 원문 → [분석·총평 이어 하기] → 보통 검수(범주 칸)", async ({ page, request }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(qinput());
  // 같은 PDF 를 브라우저에서 쪽 그림(JPEG)으로 — 그림 네 장으로 올릴 파일
  const jpgs = await page.evaluate(async (b64) => {
    const m = await import(/* @vite-ignore */ "/src/areas/analysis/ai_pdfpage.ts");
    const out: string[] = [];
    await m.renderPdf(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer, () => {}, async (_no: number, img: { main: Blob; thumbUrl: string }) => {
      URL.revokeObjectURL(img.thumbUrl);
      const b = new Uint8Array(await img.main.arrayBuffer());
      let s = ""; for (const x of b) s += String.fromCharCode(x);
      out.push(btoa(s));
      return true;
    });
    return out;
  }, bundlePdf().toString("base64"));
  expect(jpgs.length).toBe(4);
  const sb = await startHwpx(page, jpgs.map((b, i) => ({ name: `쪽${i + 1}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from(b, "base64") })));
  expect((sb.files as J[]).map((f) => f.kind)).toEqual(["jpg", "jpg", "jpg", "jpg"]);
  expect((sb.pages as J[]).map((p) => [p.file, p.no ?? null])).toEqual([[1, null], [2, null], [3, null], [4, null]]);
  await toHxReview(page);
  const run = (await call(request, S.owner, "anaAiCheck", key())).open_run.id as number;
  expect(shape(await call(request, S.owner, "anaAiHwpx", { run_id: run }))).toBe(S.pdfShape);
  // 이어 하기 → ③④ → 보통 검수(범주 칸)
  const hv = page.getByRole("region", { name: "한글 변환 검수" });
  await hv.getByRole("button", { name: "분석·총평 이어 하기" }).click();
  await page.locator("dialog[open]").last().getByRole("button", { name: "이어 하기" }).click();
  const rv = page.getByRole("region", { name: "AI 분석 검수" });
  await expect(rv).toBeVisible({ timeout: 60_000 });
  await expect(rv.getByRole("table", { name: "AI 분석 초안" }).getByRole("columnheader", { name: "범주" })).toBeVisible();
  await expect(rv.getByRole("button", { name: "확정 저장" })).toBeVisible();
  expect((await call(request, S.owner, "anaAiGet", { run_id: run })).run.mode).toBe("full");
  await noOverflow(page);
  await shot(page, "ai_b3_이어하기검수_1440");
  await call(request, S.owner, "anaAiCancel", { run_id: run });
});
