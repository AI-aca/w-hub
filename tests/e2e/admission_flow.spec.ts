// 항목 117 PR 4: 가상 학생 한 명으로 입시 네 메뉴를 처음부터 끝까지 한 번에 — 일마다 누른 수를 세고(clicks.json), 사진을 찍는다(1440, 첫 화면·끝 화면은 1024·390 도).
//   등록 → 생기부 올리기(저장소·AI 작업은 가짜 응답, 진단 결과는 시험 DB 에 가상 값) → 진단 결과표 보기·인쇄 → 자소서 보기·첨삭 열기 → 예상질문 만들기 화면 → 지원학교 저장.
//   자료는 모두 가상(이름·학교·센터). 영역·AI 키 설정은 시험 DB 에서만 켠다.
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import postgres from "postgres";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, WEB } from "./urls";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";

const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_flow`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = postgres({ host: !process.env.PGHOST || process.env.PGHOST.startsWith("/") ? "localhost" : process.env.PGHOST, port: Number(process.env.PGPORT ?? 5433), user: "postgres", database: "postgres", max: 1, onnotice: () => {} });
const NAME = "가상흐름";

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
});
test.afterAll(async () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
  await db.end();
});

/** 일마다 누른 수(누름 = 단추·링크·탭·고르기 한 번, 글자 넣기는 따로 셈) */
const steps: { task: string; clicks: number; typed: number }[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { index: number }) => { clicks++; await l.selectOption(v); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (task: string) => { steps.push({ task, clicks, typed }); clicks = 0; typed = 0; };

async function shot(page: Page, name: string, sizes: number[] = [1440]) {
  mkdirSync(OUT, { recursive: true });
  const vp = page.viewportSize()!;
  for (const w of sizes) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : w === 1024 ? 768 : 900 });
    await page.waitForTimeout(200);
    await page.mouse.move(1, 1);
    await page.screenshot({ path: `${OUT}/${name}_${w}.png` });
  }
  await page.setViewportSize(vp);
}
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
const row = (page: Page) => page.locator(".content table.t tbody tr", { hasText: NAME });

test("한 학생 흐름: 등록 → 생기부 올리기 → 진단 결과표 인쇄 → 자소서 → 예상질문 → 지원학교", async ({ page }) => {
  test.setTimeout(240_000);
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record");
  await idle(page);
  await expect(page.getByRole("heading", { name: "생기부 진단" })).toBeVisible();
  await clean(page, "첫 화면(생기부 진단 목록)");
  await shot(page, "01_첫화면_생기부목록", [1440, 1024, 390]);

  // ① 학생 등록: 왼쪽 위 [+ 학생 등록] → 한 명 → 이름·학교 → 구분 '입시 관리' → [등록]
  await press(page.locator(".side").getByRole("button", { name: "+ 학생 등록" }));
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg).toBeVisible();
  await type(reg.getByLabel("1번째 줄 이름"), NAME);
  await type(reg.getByLabel("1번째 줄 학교"), "가상흐름중학교");
  const ctr = reg.getByLabel("1번째 줄 센터");
  if (await ctr.count()) await pick(ctr, { index: 1 });
  await pick(reg.getByLabel("입시 구분"), "manage");
  await shot(page, "02_학생등록_창");
  await press(reg.getByRole("button", { name: "등록", exact: true }));
  await expect(reg).toHaveCount(0);
  await expect(row(page)).toBeVisible();
  done("학생 등록");

  // ② 생기부 올리기: 줄의 [생기부 올리기] → 반영 학기(미리 골라짐) → PDF → [업로드하고 진단하기] → 끝나면 목록에 진단 결과
  const [{ id: sid }] = await db`select id from people.students where name = ${NAME}`;
  const ex = makeExtract(rng(117), true);
  const sc = { ...scoreByStage(ex, "C", DEFAULT_SCORING), gate: gateByStage(ex, "C") };
  let phase: "run" | "done" = "run";
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => r.fulfill({ status: 200, body: "{}" }));
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as Record<string, unknown>;
    if (b.action === "admUploadUrl") return r.fulfill({ json: { ok: true, path: `${sid}/1_C_flow.pdf`, url: `${WEB}/__fake_store/upload` } });
    if (b.action === "admRecordAdd") {
      // 서버가 할 일(파일 줄 + 진단 결과)을 시험 DB 에 가상 값으로 — 이 흐름은 화면만 본다
      const [f] = await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
        values (${sid}, 'C', ${`${sid}/1_C_flow.pdf`}, '[생기부] 가상흐름 2학년 2학기까지.pdf', 512345, '가상 생기부 글자', now(), 'owner@test.kr', now()) returning id`;
      await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, extracted_json, scores_json, advice_json, model, created_by, created_by_role, created_at)
        values (${sid}, ${f.id}, 'C', ${sc.currentTotal}, ${sc.gate.status}, '{}'::jsonb, ${db.json(sc as never)}, ${db.json({ summary: "가상 종합 의견입니다." })}, 'test-model', 'owner@test.kr', 'admin', now())`;
      phase = "done";
      return r.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000117" } });
    }
    if (b.action === "admJobGet") {
      const now = new Date().toISOString();
      return r.fulfill({ json: { ok: true, job: { id: b.job_id, kind: "record_diag", status: phase === "done" ? "done" : "running", step: 3, steps: 3, message: "진단을 마쳤습니다.", error: null, result: null, created_at: now, started_at: now, finished_at: now, now } } });
    }
    return r.continue();
  });
  await press(row(page).getByRole("button", { name: "생기부 올리기" }));
  const up = page.getByRole("dialog", { name: `${NAME} 생기부 올리기` });
  await expect(up.getByLabel("반영 학기")).not.toHaveValue("");
  await pick(up.getByLabel("반영 학기"), "C");
  clicks++; await up.getByLabel("생기부 PDF").setInputFiles({ name: "가상.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
  await shot(page, "03_생기부올리기_창");
  await press(up.getByRole("button", { name: "업로드하고 진단하기" }));
  await expect(up).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page).getByRole("link", { name: "학부모용" })).toBeVisible({ timeout: 15_000 });
  await expect(row(page)).toContainText(String(sc.currentTotal));
  await page.unrouteAll({ behavior: "ignoreErrors" });
  done("생기부 올리기(진단까지)");

  // ③ 진단 결과표 보기·인쇄: [학부모용] → 큰 창 → [인쇄] → 확인
  await page.evaluate(() => { (window as unknown as { __printed: number }).__printed = 0; window.print = () => { (window as unknown as { __printed: number }).__printed++; }; });
  await press(row(page).getByRole("link", { name: "학부모용" }));
  const rep = page.getByRole("dialog", { name: "진단 결과표" });
  await expect(rep).toBeVisible();
  await expect(rep.locator(".bv-t")).toContainText(NAME);
  await shot(page, "04_진단결과표_창");
  await press(rep.getByRole("button", { name: "인쇄" }));
  await press(page.getByRole("dialog", { name: "인쇄" }).getByRole("button", { name: "인쇄" }));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
  await press(rep.getByRole("button", { name: "닫기" }));
  await expect(rep).toHaveCount(0);
  done("진단 결과표 보기·인쇄");

  // ④ 자소서: 위 띠 [자소서] → 줄의 [보기](큰 창) → 닫기 → [첨삭]
  await press(page.locator(".top").getByRole("link", { name: "자소서", exact: true }));
  await idle(page);
  await press(row(page).getByRole("link", { name: "보기" }));
  const ev = page.getByRole("dialog", { name: "자소서 보기" });
  await expect(ev).toBeVisible();
  await expect(ev.locator(".bv-t")).toContainText(NAME);
  await shot(page, "05_자소서보기_창");
  await press(ev.getByRole("button", { name: "닫기" }));
  await press(row(page).getByRole("link", { name: "첨삭" }));
  await idle(page);
  await expect(page.locator(".head")).toContainText(NAME);
  await shot(page, "06_자소서_첨삭");
  done("자소서 보기 → 첨삭 열기");

  // ⑤ 예상질문: 위 띠 [면접] → 줄의 [만들기] → 그 학생 예상질문 화면
  await press(page.locator(".top").getByRole("link", { name: "면접", exact: true }));
  await idle(page);
  await press(row(page).getByRole("link", { name: "만들기" }));
  await idle(page);
  await expect(page.locator(".head")).toContainText(NAME);
  await shot(page, "07_예상질문_만들기");
  done("예상질문 만들기 화면 열기");

  // ⑥ 지원·합격: 위 띠 [지원·합격] → 줄의 [입시 정보] → 과학고 지원학교 → [저장]
  await press(page.locator(".top").getByRole("link", { name: "지원·합격", exact: true }));
  await idle(page);
  await press(page.getByRole("button", { name: `${NAME} 입시 정보` }));
  const info = page.getByRole("dialog", { name: "입시 정보" });
  await type(info.getByLabel("과학고 지원학교"), "가상흐름과학고");
  await press(info.getByRole("button", { name: "저장" }));
  await expect(page.locator("#toasts")).toContainText("저장했습니다.");
  await expect(row(page)).toContainText("가상흐름과학고");
  done("지원학교 저장");
  await clean(page, "끝 화면(지원·합격 목록)");
  await shot(page, "08_끝화면_지원합격목록", [1440, 1024, 390]);

  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/clicks.json`, JSON.stringify(steps, null, 1));
  console.log(`[누른 수] ${steps.map((s) => `${s.task} ${s.clicks}번(글자 ${s.typed}칸)`).join(" · ")} · 모두 ${steps.reduce((a, s) => a + s.clicks, 0)}번`);
  // 일마다 상한(뼈대: 자주 하는 일은 적게) — 늘어나면 시험이 알린다
  expect(steps.map((s) => [s.task, s.clicks <= 6])).toEqual(steps.map((s) => [s.task, true]));
});
