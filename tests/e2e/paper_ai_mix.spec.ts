// 시험지로 AI 분석: 올리기 · 시험 정보 고치기 · 원문 고치기 · 한글 내려받기의 답이 오기 전에 창을 닫거나 다른 시험으로 옮긴다. 두 시험의 쪽 · 글 · 학년도가 섞이지 않는지 서버 값과 보낸 것으로 본다.
//   멈춘 분석은 DB 에 바로 넣고, 올리기는 가짜 저장소로 보낸다. 자료는 모두 지어낸 것.
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { API, STORE } from "./urls";

const expect = base.configure({ timeout: 10_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {};
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}): Promise<J> => apiCall(S.rq, a, b, S.T, "weiz");
const keyOf = (e: string, y = year) => ({ school_id: S.sch, school_year: y, subject: "수학", grade: 1, semester: Number(e[0]), period: e.slice(2) });
const url = (e: string, y = year) => `/#/weiz/naesin/qinput?${new URLSearchParams({ c: String(S.cid), y: String(y), s: "수학", l: "중", sc: String(S.sch), g: "1", e })}`;
const go = (page: Page, e: string) => page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: new RegExp(e.replace("-", "학기 ")) }).click();
const card = (page: Page) => page.locator(".ai-card .ch h3");
const text = (t: string) => JSON.stringify({ questions: [{ number: "1", points: "4", blocks: [{ type: "text", text: t }] }] });

/** 이 동작의 첫 답을 붙잡아 둔다(서버 일은 이미 끝남). go() 뒤에 화면에 닿는다 */
async function hold(page: Page, action: string, when: (b: J) => boolean = () => true): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b?.action !== action || h.n || !when(b)) return r.fallback();
    const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }).catch(() => {});
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "답을 붙잡음").toBe(1);
/** 저장을 기다리는 창을 닫고(묻는 창에서 [닫기]) 다른 시험을 누른다 */
async function leaveTo(page: Page, name: string, e: string): Promise<void> {
  await page.keyboard.press("Escape"); await expect(page.getByText("닫아도 저장은 끝까지 됩니다.")).toBeVisible();
  await page.getByRole("dialog", { name: "닫을까요?" }).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(page.getByRole("dialog", { name })).toHaveCount(0);
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: new RegExp(e.replace("-", "학기 ")) }).click(); await expect(card(page).first()).toContainText(e.replace("-", "학기 "));
}
/** 멈춘 분석 하나 · 그 분석의 읽은 쪽 하나 */
const put = (e: string, status: string, meta: J | null = null) => sql(`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, meta_check) values ('weiz', ${S.sch}, ${year}, '수학', 1, ${e[0]}, '${e.slice(2)}', '{}'::jsonb, '${status}', ${meta ? `'${JSON.stringify(meta)}'::jsonb` : "null"})`);
const page1 = (e: string, transcript: string) => { const id = `(select id from exam_analysis.ai_runs where period = '${e.slice(2)}')`;
  sql(`with f as (insert into exam_analysis.ai_files (run_id, seq, kind, storage_bucket, storage_path) values (${id}, 1, 'png', 'ana', '가상/${e}.png') returning id)
    insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, status, transcript) select ${id}, f.id, 1, 'f1p1', '가상/t.jpg', '가상/i.jpg', 'read', '${transcript}'::jsonb from f`); };

/** 흰 그림 하나(PNG). 가로 · 세로로 어느 시험의 쪽인지 알아본다 */
function png(w: number, h: number): Buffer {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } const o = Buffer.alloc(4); o.writeUInt32BE(~c >>> 0); return o; };
  const part = (t: string, d: Buffer) => { const n = Buffer.alloc(4), b = Buffer.concat([Buffer.from(t), d]); n.writeUInt32BE(d.length); return Buffer.concat([n, b, crc(b)]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("IDAT", deflateSync(Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.alloc(1), Buffer.alloc(w, 255)]))))), part("IEND", Buffer.alloc(0))]);
}
/** JPEG 의 가로 · 세로(SOF 표지) → 누운 그림인가. JPEG 가 아니면 null */
function wide(b: Buffer): boolean | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i < b.length - 9;) { const m = b[i + 1]; if (m >= 0xc0 && m <= 0xc2) return b.readUInt16BE(i + 7) > b.readUInt16BE(i + 5); i += 2 + b.readUInt16BE(i + 2); }
  return null;
}
/** 저장소로 가는 올리기를 모두 적고 첫 것을 붙잡는다 */
async function store(page: Page): Promise<{ n: number; go: () => void; sent: Buffer[] }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free(), sent: [] as Buffer[] };
  await page.route((u) => u.href.startsWith(STORE), async (r) => {
    if (r.request().method() !== "PUT") return r.fallback();
    h.sent.push(r.request().postDataBuffer() ?? Buffer.alloc(0)); if (++h.n === 1) await gate;
    return r.continue();
  });
  return h;
}
const win = (page: Page) => page.getByRole("dialog", { name: "시험지 사진·PDF 올려 분석" });
async function pick(page: Page, e: string, files: Buffer[]): Promise<void> {
  await page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" }).click();
  await win(page).getByLabel("학년도", { exact: true }).selectOption(String(year)); await win(page).getByLabel("학기", { exact: true }).selectOption(e[0]); await win(page).getByLabel("시험", { exact: true }).selectOption(e.slice(2));
  await win(page).getByLabel("시험지 그림 파일").setInputFiles(files.map((buffer, i) => ({ name: `${e}-${i + 1}.png`, mimeType: "image/png", buffer })));
  await expect(win(page).getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(files.length);
}
/** [맞습니다, 올리기] 뒤 첫 파일이 가는 사이 창을 닫는다 */
async function sendAndClose(page: Page, h: { n: number }): Promise<void> {
  await win(page).getByRole("button", { name: "다음" }).click(); await win(page).getByRole("button", { name: "맞습니다, 올리기" }).click(); await held(h);
  await page.keyboard.press("Escape"); await expect(page.getByText("닫아도 저장은 끝까지 됩니다.")).toBeVisible();
  await page.getByRole("dialog", { name: "닫을까요?" }).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(win(page)).toHaveCount(0);
}
const openRun = async (e: string) => (await call("anaAiCheck", keyOf(e))).open_run as J | null;
const runState = async (e: string) => { const r = await openRun(e); return r ? (await call("anaAiGet", { run_id: r.id })).run.status as string : "없음"; };

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '가상갈중', '중')`);
  S.sch = ((await call("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상갈중")!.id;
  for (const y of [year, year - 1]) await call("anaSave", { ...keyOf("2-중간", y), base: 0, comment: "", questions: [{ no: "1", form: "객관식", difficulty: "중", content: `${y} 문항` }] });
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`); // 가짜 저장소는 DB 를 지워도 남아 있다 — 앞 시험의 파일과 이름이 겹치지 않게
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${[["common", "가상 공통"], ["orient", "<<EX_ORIENT>>{}<<END>>"], ["read", "<<EX_READ>>{}<<END>>"], ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]].map(([k, c]) => `('weiz', 'exam_analysis', '${k}', 1, '${c}', 'owner@test.kr')`).join(", ")}`);
});
test.beforeEach(() => sql("delete from exam_analysis.ai_runs"));
test.afterAll(() => S.rq?.dispose());

test("시험지를 올리는 사이 창을 닫아도 끝까지 올라가고 분석이 시작된다", async ({ page }) => {
  await openAs(page, OWNER, url("1-중간"), 30_000);
  const h = await store(page); await pick(page, "1-중간", [png(60, 40), png(60, 40)]);
  await sendAndClose(page, h); h.go();
  await expect.poll(() => h.n, "원본 둘 · 쪽 그림 넷").toBe(6);
  await expect.poll(() => runState("1-중간"), "올리는 중에 멈추지 않음").not.toBe("uploading"); await expect(page.locator("#toasts")).toContainText("시험지를 올렸습니다");
});

test("시험지를 올리는 사이 창을 닫고 다른 시험으로 다시 열어 파일을 골라도, 앞 분석에는 앞 시험의 쪽만 올라가고 새 창은 그대로다", async ({ page }) => {
  await openAs(page, OWNER, url("1-중간"), 30_000);
  const h = await store(page), a = png(60, 40), b = png(40, 60); await pick(page, "1-중간", [a, a]);
  await sendAndClose(page, h);
  await pick(page, "1-기말", [b, b]); h.go(); await expect.poll(() => h.n, { timeout: 15_000 }).toBeGreaterThanOrEqual(6); await page.waitForTimeout(800);
  expect(h.sent.filter((x) => x.equals(b)).length, "을의 원본").toBe(0); expect(h.sent.map(wide).filter((x) => x === false).length, "을의 쪽 그림(선 그림)").toBe(0); expect(h.n).toBe(6);
  await expect(win(page), "새로 연 창").toBeVisible(); await expect(win(page).getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(2); await expect(win(page).getByLabel("시험", { exact: true })).toHaveValue("기말");
  expect(await openRun("1-기말"), "을은 아직 올리지 않음").toBeNull();
});

test("시험 정보를 고쳐 다시 비교하는 답이 늦은 사이 다른 시험으로 옮겨 그 시험의 정보를 고치고 있어도, 앞 시험의 원문에는 앞에서 적은 값만 들어가고 옮긴 시험의 창은 열려 있다", async ({ page }) => {
  const meta = (s: string) => ({ blocked: false, fields: Object.fromEntries([["school", s], ["year", String(year)], ["grade", "1"], ["semester", "1"], ["period", "중간"], ["subject", "수학"]].map(([k, v]) => [k, { state: k === "school" ? "mismatch" : "match", cur: k === "school" ? "가상갈중" : v, sheet: v, text: v, reason: "" }])) });
  for (const [e, s] of [["1-중간", "가상갑중"], ["1-기말", "가상을중"]]) { put(e, "meta", meta(s)); page1(e, text(`${e} 원문`)); }
  const dlg = page.getByRole("dialog", { name: "시험 정보가 다릅니다" }), school = dlg.getByLabel("시험지의 학교"), edit = dlg.getByRole("button", { name: "시험지 정보 고치고 다시 비교" });
  await openAs(page, OWNER, url("1-중간"), 30_000); await edit.click(); await school.fill("가상갑중 고침");
  const h = await hold(page, "anaAiGet", (b) => b.with_text === true);
  await dlg.getByRole("button", { name: "고친 정보로 다시 비교" }).click(); await held(h);
  await leaveTo(page, "시험 정보가 다릅니다", "1-기말"); await edit.click(); await expect(school).toHaveValue("가상을중");
  const edited = async (e: string) => { const p = (await call("anaAiGet", { run_id: (await openRun(e))!.id, with_text: true })).pages[0]; return (p.transcript_edit?.detected_meta?.school?.text ?? "") as string; };
  h.go(); await expect.poll(() => edited("1-중간"), "앞 시험의 원문에 적힌 학교").toBe("가상갑중 고침"); await page.waitForTimeout(800);
  await expect(school, "옮긴 시험의 창과 적던 값").toHaveValue("가상을중"); expect(await edited("1-기말")).toBe("");
});

test("[한글 내려받기] 답이 늦은 사이 다른 학년도의 시험으로 옮겨도, 받은 파일의 학년도는 누른 시험의 것이다", async ({ page }) => {
  await openAs(page, OWNER, url("2-중간"), 30_000); await expect(page.getByLabel("1번째 줄 세부 내용")).toHaveValue(`${year} 문항`);
  const h = await hold(page, "anaAiFigures"), file = page.waitForEvent("download");
  await page.getByRole("button", { name: "한글 내려받기" }).click(); await held(h);
  await page.evaluate((x) => { location.hash = x; }, url("2-중간", year - 1).slice(1)); await expect(page.getByLabel("1번째 줄 세부 내용")).toHaveValue(`${year - 1} 문항`);
  h.go(); const name = (await file).suggestedFilename(); expect(name).toContain(String(year)); expect(name).not.toContain(String(year - 1));
});

test("원문 고치기: 다른 분이 먼저 고쳤다는 답이 늦은 사이 다른 시험으로 옮긴 뒤 [내 것으로 바꾸기]를 눌러도, 옮긴 시험의 원문은 그대로이고 처음 시험의 원문이 바뀐다", async ({ page }) => {
  for (const [e, t] of [["1-중간", "중간 원문"], ["1-기말", "기말 원문"]]) { put(e, "review"); page1(e, text(t)); }
  const shown = async (e: string) => { const r = (await call("anaAiCheck", { school_id: S.sch, school_year: year, subject: "수학", grade: 1, semester: 1, period: e.slice(2) })).open_run.id as number;
    const p = (await call("anaAiGet", { run_id: r, with_text: true })).pages[0]; return { r, ea: p.ea ?? "", t: (p.transcript_edit ?? p.transcript).questions[0].blocks[0].text as string }; };
  await openAs(page, OWNER, url("1-중간"), 30_000);
  await page.getByRole("button", { name: "원문 보기·고치기" }).click();
  const box = page.getByLabel("1번 문항 1번째 글"); await expect(box).toHaveValue("중간 원문");
  const a = await shown("1-중간"); await call("anaAiPageEdit", { run_id: a.r, page_key: "f1p1", transcript: JSON.parse(text("다른 분 글")), base: a.ea });
  await box.fill("내가 고친 중간");
  let free = () => {}; const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0 };
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== "anaAiPageEdit" || h.n) return r.fallback(); const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }); });
  await page.getByRole("button", { name: "이 쪽 원문 저장" }).click(); await held(h);
  await leaveTo(page, "시험지 원문 보기·고치기", "1-기말");
  free(); await page.getByRole("button", { name: "내 것으로 바꾸기" }).click(); await page.waitForTimeout(1000);
  expect((await shown("1-기말")).t, "옮긴 시험의 원문").toBe("기말 원문"); await expect.poll(async () => (await shown("1-중간")).t).toBe("내가 고친 중간");
});

for (const bad of [false, true]) test(`AI 지시문: 저장 답이 늦은 사이 창을 닫고 다른 지시문을 열어 글을 쓰면, ${bad ? "저장이 막혔다는 답이 와도 그 창은 그대로이고 막힌 것을 이름과 함께 알린다" : "앞 저장의 답이 와도 그 창과 쓰던 글이 그대로다"}`, async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings", 30_000);
  const edit = page.getByRole("table", { name: "AI 지시문 목록" }).getByRole("button", { name: /고치기$/ }), box = page.getByTestId("ai-prompt-text"), now = async () => ((await call("anaAiPrompts")).prompts as J[]).find((x) => x.key === "summary")!;
  const last = page.getByRole("table", { name: "AI 지시문 목록" }).getByRole("button", { name: "4. 총평 고치기" });
  await last.click(); await expect(box).toHaveValue(/EX_SUMMARY|총평/); const was = await now();
  await box.fill(`가상 총평 고친 글 ${bad}`); if (bad) await call("anaAiPromptSave", { key: "summary", content: "가상 총평 다른 분 글", base: was.version });
  const h = await hold(page, "anaAiPromptSave"); await page.getByTestId("ai-prompt-save").click(); await held(h);
  await page.keyboard.press("Escape"); await expect(page.getByText("닫아도 저장은 끝까지 됩니다.")).toBeVisible(); await page.getByRole("dialog", { name: "닫을까요?" }).locator(".df").getByRole("button", { name: "닫기", exact: true }).click(); await expect(box).toHaveCount(0);
  await edit.first().click(); await expect(box).toHaveValue(/공통/); await box.fill("쓰고 있는 공통 글");
  h.go(); await page.waitForTimeout(800);
  await expect(box, "지금 연 창").toBeVisible(); await expect(box).toHaveValue("쓰고 있는 공통 글"); await expect(page.getByTestId("ai-prompt-save")).toBeEnabled();
  await expect(page.locator("#toasts")).toContainText("[4. 총평]"); expect((await now()).content).toBe(bad ? "가상 총평 다른 분 글" : `가상 총평 고친 글 ${bad}`);
});

/** 원문까지 받는 부름(anaAiGet with_text)의 n 번째 답을 붙잡는다 */
async function holdText(page: Page, nth: number): Promise<{ n: number; go: () => void }> {
  let free = () => {}, i = 0; const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => { const b = r.request().postDataJSON() as J; if (b?.action !== "anaAiGet" || !b.with_text || ++i !== nth) return r.fallback(); const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }).catch(() => {}); });
  return h;
}
const textOf = async (e: string): Promise<string> => { const r = (await call("anaAiCheck", { school_id: S.sch, school_year: year, subject: "수학", grade: 1, semester: 1, period: e.slice(2) })).open_run.id as number;
  const p = (await call("anaAiGet", { run_id: r, with_text: true })).pages[0]; return (p.transcript_edit ?? p.transcript).questions[0].blocks[0].text as string; };
const TX = "시험지 원문 보기·고치기", txBox = (page: Page) => page.getByLabel("1번 문항 1번째 글");

test("원문 고치기: 원문을 받는 사이 다른 시험으로 옮기면, 앞 시험의 원문 창이 옮긴 시험 위에 뜨지 않는다", async ({ page }) => {
  for (const [e, t] of [["1-중간", "중간 원문"], ["1-기말", "기말 원문"]]) { put(e, "review"); page1(e, text(t)); }
  await openAs(page, OWNER, url("1-중간"), 30_000); const h = await holdText(page, 1), open = page.getByRole("button", { name: "원문 보기·고치기" });
  await open.click(); await held(h); await page.evaluate((x) => { location.hash = x; }, url("1-기말").slice(1)); await expect(page.getByLabel("1번째 줄 세부 내용")).toBeVisible(); await expect(open).toBeVisible();
  h.go(); await page.waitForTimeout(1000); await expect(page.getByRole("dialog", { name: TX })).toHaveCount(0);
  await open.click(); await expect(txBox(page)).toHaveValue("기말 원문");
});

test("원문 고치기: 저장한 뒤 다시 받는 사이 창을 닫고 옮긴 시험의 원문을 고쳐 저장해도, 두 시험의 원문이 섞이지 않는다", async ({ page }) => {
  for (const [e, t] of [["1-중간", "중간 원문"], ["1-기말", "기말 원문"]]) { put(e, "review"); page1(e, text(t)); }
  await openAs(page, OWNER, url("1-중간"), 30_000); const h = await holdText(page, 2), open = page.getByRole("button", { name: "원문 보기·고치기" });
  await open.click(); await expect(txBox(page)).toHaveValue("중간 원문"); await txBox(page).fill("고친 중간"); await page.getByRole("button", { name: "이 쪽 원문 저장" }).click(); await held(h);
  await leaveTo(page, TX, "1-기말"); await open.click(); await expect(txBox(page)).toHaveValue("기말 원문");
  h.go(); await page.waitForTimeout(1000); await expect(txBox(page), "옮긴 시험의 원문 그대로").toHaveValue("기말 원문");
  await txBox(page).fill("고친 기말"); await page.getByRole("button", { name: "이 쪽 원문 저장" }).click(); await expect.poll(() => textOf("1-기말")).toBe("고친 기말"); expect(await textOf("1-중간")).toBe("고친 중간");
});
