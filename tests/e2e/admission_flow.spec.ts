// 항목 117 PR 4: 가상 학생으로 입시 세 줄기를 홈에서 처음부터 끝까지 화면으로 — 걸음마다 누른 수(clicks.json)와 1440 사진(첫·끝 화면은 1024·390 도).
//   생기부: 홈 → 위 띠 [생기부] → [+ 학생 등록] → [생기부 올리기](반영 학기) → 진단(가짜 AI) → 진단 결과표 큰 창(학부모용·선생님용) → 점수 근거 → 앞·뒤 학생 → 인쇄 미리 보기
//   자소서: 위 띠 [지원·합격] → [입시 정보]에서 지원학교(자소서 문항이 지원학교마다라 먼저) → 위 띠 [자소서] → [보기] 큰 창 → [첨삭] 화면 → [저장하기]
//   지원·합격: 위 띠 [지원·합격] → 합불 적기(1차 합) → [링크](배포용 링크 복사)
//   저장소·AI 작업은 가짜 응답이고, 진단 결과는 시험 DB 에 가상 값을 넣는다. 자료는 모두 가상(이름·학교). 입시 영역·AI 키 자리는 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { addPromptsSql, PROMPTS_A } from "./ai_prompts";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { makeExtract, rng } from "../server/wadmission/gen";

const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_flow`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb({ max: 1 });
const NAME = "가상흐름", PEER = "가상흐름둘", SCHOOL = "가상흐름과학고";
const ex = makeExtract(rng(117), true);
const sc = { ...scoreByStage(ex, "C", DEFAULT_SCORING), gate: gateByStage(ex, "C") };

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  sql(addPromptsSql("weiz", PROMPTS_A)); // AI 잠금(키 + 지시문)을 푸는 지어낸 지시문 — 다른 시험 파일에 기대지 않게
});
test.afterAll(async () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
  await db.end();
});

/** 진단 하나(파일 줄 + 진단 결과)를 시험 DB 에 가상 값으로 — 서버의 생기부 올리기·진단이 할 일 */
async function fakeDiag(sid: string, file: string): Promise<void> {
  const [f] = await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
    values (${sid}, 'C', ${`${sid}/1_C_${file}.pdf`}, ${`[생기부] ${file} 2학년 2학기까지.pdf`}, 512345, '가상 생기부 글자 ' || (select name || ' ' || school_name from people.students where id = ${sid}::uuid), now(), 'owner@test.kr', now()) returning id`;
  await db`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, extracted_json, scores_json, advice_json, model, created_by, created_by_role, created_at)
    values (${sid}, ${f.id}, 'C', ${sc.currentTotal}, ${sc.gate.status}, '{}'::jsonb, ${db.json(sc as never)}, ${db.json({ summary: "가상 종합 의견입니다." })}, 'test-model', 'owner@test.kr', 'admin', now())`;
}

test("준비: 앞·뒤 학생 넘기기를 보려고 진단 끝난 가상 학생 하나 더 · 가상 지원학교의 자소서 문항", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=${encodeURIComponent("원장")}`)).text();
  const token = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const call = async (action: string, body: Record<string, unknown>) => (await (await request.post(API, { headers: { origin: WEB }, data: { action, token, ws: "weiz", ...body } })).json());
  const cid = ((await call("me", {})).centers as { id: number; workspace_id: string }[]).find((c) => c.workspace_id === "weiz")!.id;
  const id = (await call("studentSave", { name: PEER, center_id: cid, school_name: "가상흐름중학교" })).id as string;
  await call("studentTrackSave", { student_id: id, school_year: 2028 });
  await fakeDiag(id, "peer");
  await call("admEssaySchoolSave", { school_name: SCHOOL, school_year: "", include_spaces: true, questions: [{ label: "지원 동기", content: "가상 문항: 지원 동기를 쓰세요.", limit_chars: 800, details: [] }] });
});

/** 일마다 누른 수(누름 = 단추·링크·탭·고르기 한 번, 글자 넣기는 따로 셈) */
const steps: { task: string; clicks: number; typed: number }[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { index: number }) => { clicks++; await l.selectOption(v); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (task: string) => { steps.push({ task, clicks, typed }); clicks = 0; typed = 0; };

let n = 0;
async function shot(page: Page, name: string, sizes: number[] = [1440]) {
  mkdirSync(OUT, { recursive: true });
  const vp = page.viewportSize()!;
  n++;
  for (const w of sizes) {
    await page.setViewportSize({ width: w, height: w === 390 ? 844 : w === 1024 ? 768 : 900 });
    await page.waitForTimeout(250);
    await page.mouse.move(1, 1);
    await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}_${w}.png` });
  }
  await page.setViewportSize(vp);
}
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
const row = (page: Page, who = NAME) => page.locator(".content table.t tbody tr").filter({ has: page.getByText(who, { exact: true }) });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });

test("세 줄기: 생기부(등록 → 올리기 → 진단 결과표·점수 근거·앞뒤·인쇄) · 자소서(보기 → 첨삭 저장) · 지원·합격(합불 → 링크)", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/home");
  await expect(page.locator(".home")).toBeVisible();
  // 위 띠 작업공간 단추의 이름은 시험 DB 가 가진 값이라 사진에는 가상 이름으로(원장님께 그대로 보여 드리는 사진, 화면 코드는 건드리지 않음)
  await page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
  // 링크 복사는 브라우저 클립보드 대신 적어 둔다(시험 브라우저 권한과 상관없이)
  await page.evaluate(() => { const w = window as unknown as { __copied: string[] }; w.__copied = []; navigator.clipboard.writeText = async (t: string) => { w.__copied.push(t); }; });

  // ── 생기부 ──
  await press(top(page, "생기부"));
  await idle(page);
  await expect(page.getByRole("heading", { name: "생기부 진단" })).toBeVisible();
  await clean(page, "첫 화면(생기부 진단 목록)");
  await shot(page, "첫화면_생기부목록", [1440, 1024, 390]);
  done("홈 → 생기부 목록");

  await press(page.locator(".head").getByRole("button", { name: "+ 학생 등록" }));
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg).toBeVisible();
  await type(reg.getByLabel("1번째 줄 이름"), NAME);
  await type(reg.getByLabel("1번째 줄 학교"), "가상흐름중학교");
  const ctr = reg.getByLabel("센터", { exact: true });
  // 작업공간 A 시험 자료는 센터가 여럿이라 센터 칸이 늘 있다(검수 L4 — 없으면 건너뛰지 않고 실패)
  await expect(ctr).toBeVisible();
  await pick(ctr, { index: 1 });
  // 구분: 생기부 메뉴에서 열면 '생기부 진단만'이 미리 골라진다 — 자소서·지원·합격까지 하려면 '입시 관리'로
  await pick(reg.getByLabel("입시 구분"), "manage");
  // 학년을 적지 않은 학생은 다음 학년도로 정해진다 — 보고 있는 명단에 넣으려고 그 학년도를 고른다
  await pick(reg.getByLabel("입시 학년도"), await page.locator(".head").getByRole("combobox", { name: "입시 학년도" }).inputValue());
  await shot(page, "학생등록_창");
  await press(reg.getByRole("button", { name: "등록", exact: true }));
  await expect(reg).toHaveCount(0);
  await expect(row(page)).toBeVisible();
  done("학생 등록");

  const [{ id: sid }] = await db`select id from people.students where name = ${NAME}`;
  let phase: "run" | "done" = "run";
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => r.fulfill({ status: 200, body: "{}" }));
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as Record<string, unknown>;
    if (b.action === "admUploadUrl") return r.fulfill({ json: { ok: true, path: `${sid}/1_C_flow.pdf`, url: `${WEB}/__fake_store/upload` } });
    if (b.action === "admRecordAdd") { await fakeDiag(sid, "flow"); phase = "done"; return r.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000117" } }); }
    if (b.action === "admJobGet") {
      const now = new Date().toISOString();
      return r.fulfill({ json: { ok: true, job: { id: b.job_id, kind: "record_diag", status: phase === "done" ? "done" : "running", step: 3, steps: 3, message: "진단을 마쳤습니다.", error: null, result: null, created_at: now, started_at: now, finished_at: now, now } } });
    }
    return r.continue();
  });
  // 줄의 [생기부 올리기] = 바로 PDF 고르기 → 고른 파일이 든 창(누름 수 줄이기 — docs/화면짜임/생기부_누름수.md · 총괄 msg_5cc91d41c578 2). 파일 고르기 창에서 고르는 것은 누름에 넣지 않는다
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), press(row(page).getByRole("button", { name: "생기부 올리기" }))]);
  await fc.setFiles({ name: "가상.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
  const up = page.getByRole("dialog", { name: `${NAME} 생기부 올리기` });
  await expect(up).toContainText("가상.pdf");
  await expect(up.getByRole("button", { name: "다른 파일 고르기" }), "창 안 파일 고르기는 남음(파일을 바꿀 때)").toBeVisible();
  await pick(up.getByLabel("반영 학기"), "C");
  await shot(page, "생기부올리기_창");
  await press(up.getByRole("button", { name: "올리고 진단하기" }));
  await expect(up).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page).getByRole("link", { name: "결과표 · 점수 근거" })).toBeVisible({ timeout: 15_000 });
  await expect(row(page)).toContainText(String(sc.currentTotal));
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await shot(page, "진단_끝난_목록");
  done("생기부 올리기 → 진단");

  await press(row(page).getByRole("link", { name: "결과표 · 점수 근거" }));
  const rep = page.getByRole("dialog", { name: "진단 결과표" });
  await expect(rep.locator(".bv-t")).toContainText(NAME);
  await idle(page);
  await shot(page, "진단결과표_학부모용");
  await press(rep.getByRole("tab", { name: "선생님용" }));
  await expect(rep.getByRole("tab", { name: "선생님용" })).toHaveAttribute("aria-selected", "true");
  await shot(page, "진단결과표_선생님용");
  await press(rep.getByRole("tab", { name: "점수 근거" }));
  const basis = page.getByRole("dialog", { name: "점수 근거" });
  await expect(basis.locator(".bv-t")).toContainText(NAME);
  await shot(page, "점수근거");
  done("진단 결과표(학부모용 → 선생님용) → 점수 근거");

  const move = basis.getByRole("link", { name: /앞 학생|다음 학생/ });
  await press(move.first());
  await expect(page.getByRole("dialog").locator(".bv-t")).toContainText(PEER);
  await shot(page, "앞뒤학생_넘김");
  await press(page.getByRole("dialog").getByRole("link", { name: /앞 학생|다음 학생/ }).first());
  await expect(page.getByRole("dialog").locator(".bv-t")).toContainText(NAME);
  done("앞·뒤 학생 넘기기(갔다 오기)");

  await press(page.getByRole("dialog").getByRole("tab", { name: "학부모용" }));
  await page.evaluate(() => { const w = window as unknown as { __printed: number }; w.__printed = 0; window.print = () => { w.__printed++; }; });
  await press(rep.getByRole("button", { name: "인쇄" }));
  await press(page.getByRole("dialog", { name: "인쇄" }).getByRole("button", { name: "인쇄" }));
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
  await page.emulateMedia({ media: "print" });
  await shot(page, "인쇄_미리보기");
  await page.emulateMedia({ media: "screen" });
  await press(rep.getByRole("button", { name: "닫기" }));
  await expect(rep).toHaveCount(0);
  done("학부모용 인쇄 → 닫기");

  // ── 자소서 ── (지원학교부터: 자소서 문항이 지원학교마다)
  await press(top(page, "지원·합격"));
  await idle(page);
  await press(page.getByRole("button", { name: `${NAME} 입시 정보` }));
  const info = page.getByRole("dialog", { name: "입시 정보" });
  await type(info.getByLabel("과학고 지원학교"), SCHOOL);
  await shot(page, "입시정보_지원학교_창");
  await press(info.getByRole("button", { name: "저장", exact: true }));
  await expect(info).toHaveCount(0);
  await expect(row(page)).toContainText(SCHOOL);
  done("지원학교 정하기(입시 정보)");

  await press(top(page, "자소서"));
  await idle(page);
  // 작성전 줄: [첨삭] · [자소서 보기] 칸은 '-'(볼 것 · 고칠 것이 없음, 총괄 msg_26c80c9147f9) — 선생님이 먼저 쓰는 길 = 줄을 누르면 편집창
  await expect(row(page).locator('[data-act="essay-view"]')).toHaveCount(0);
  await expect(row(page).locator('[data-act="essay-review"]')).toHaveCount(0);
  await press(row(page).locator("td").first());
  await idle(page);
  await expect(page.locator(".head")).toContainText(NAME);
  await type(page.locator("textarea.ps-ta").first(), "가상 학생이 쓴 첫 문단입니다. 선생님이 첨삭 화면에서 고쳐 저장합니다.");
  await press(page.getByRole("button", { name: "저장", exact: true }));
  await press(page.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장", exact: true })); // 저장 전 확인 창(원본 #btn-save-ps)
  await expect(page.locator(".head .savest"), "서버가 답한 뒤 머리 저장 표시").toHaveText("저장됨", { timeout: 15_000 });
  await expect(page.getByText("저장하지 않은 고친 글이 있습니다")).toHaveCount(0);
  await shot(page, "자소서_첨삭_저장");
  done("자소서 첨삭 → 저장"); // 보기는 따로 한 일(목록 → 보기 → 닫기 — 항목 170 목록 판에서 [보기]가 글이 생긴 줄에만 있어 한 걸음에 다 하면 7번)
  // 글이 생기면(작성중) 목록 끝 두 칸: [첨삭하기] 단추 · '보기' 링크(큰 창)
  await press(top(page, "자소서"));
  await idle(page);
  await expect(row(page).locator('[data-act="essay-review"]')).toBeVisible();
  await press(row(page).locator('[data-act="essay-view"]'));
  const ev = page.getByRole("dialog", { name: "자소서 보기" });
  await expect(ev.locator(".bv-t")).toContainText(NAME);
  await idle(page);
  await shot(page, "자소서보기_창");
  await press(ev.getByRole("button", { name: "닫기" }));
  done("자소서 보기(목록 → 큰 창)");

  // ── 지원·합격 ──
  await press(top(page, "지원·합격"));
  await idle(page);
  const pass = row(page).locator("select.pass").first();
  await pick(pass, "합");
  await expect(pass).toHaveValue("합");
  await expect(page.locator(".head")).toContainText("저장됨", { timeout: 15_000 });
  await press(row(page).getByRole("button", { name: `${NAME} 링크 복사` }));
  await expect(page.locator("#toasts")).toContainText("배포용 개별 링크가 복사되었습니다");
  expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.at(-1) ?? "")).toContain("?student=");
  done("합불 적기 → 링크 복사");
  await page.locator("#toasts").evaluate((el) => { el.innerHTML = ""; });
  await clean(page, "끝 화면(지원·합격 목록)");
  await shot(page, "끝화면_지원합격목록", [1440, 1024, 390]);

  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/clicks.json`, JSON.stringify(steps, null, 1));
  console.log(`[누른 수] ${steps.map((s) => `${s.task} ${s.clicks}번(글자 ${s.typed}칸)`).join(" · ")} · 모두 ${steps.reduce((a, s) => a + s.clicks, 0)}번`);
  // 걸음마다 상한(자주 하는 일은 적게) — 늘어나면 시험이 알린다
  expect(steps.map((s) => [s.task, s.clicks <= 6])).toEqual(steps.map((s) => [s.task, true]));
});
