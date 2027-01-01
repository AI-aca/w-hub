// 6-5 화면 시험: 입시 › 생기부 진단 — 위쪽 탭(권한마다), 일괄 업로드(파일명으로 학생 연결·연결 못 함·확인 필요 → [맞음, 그대로 사용]),
// 일괄 진단(두 명 중 한 명 실패해도 다른 한 명은 완료·결과 열기, 실패한 것 다시 진단 단추), 설정(목표·구간 저장, AI 지시문 저장·되돌리기·옛 버전 보기), 사용 안내(권한마다).
// 자료는 모두 지어낸 가상 자료(가상 학생·가상 생기부 글·지어낸 짧은 지시문). 실제 AI·저장소는 부르지 않는다:
//   올리기 주소·저장소 PUT·등록·작업 진행·이름 확인·진단 시작은 page.route 로 가짜 응답(서버 쪽 흐름은 tests/server/admission_bulk_test.ts).
//   학생 목록(admList)·진단 대상(admPending)·설정(admSettings 등)은 시험 서버가 그대로 답한다.
// 입시 영역은 운영에서 꺼져 있고(ready=false) 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission_bulk/.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { addPromptsSql } from "./ai_prompts";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_bulk`;
const shot = async (page: Page, name: string, full = false) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
// 입시 화면 목록 = 왼쪽(화면 다시 만들기 1): 예전 머리 탭 자리
const tabs = (page: Page) => page.locator("nav[aria-label='입시 화면'] a");
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const job = (id: string, status: string, o: J = {}) => {
  const now = new Date().toISOString(), st = new Date(Date.now() - 65_000).toISOString();
  return { id, kind: o.kind ?? "record_parse", status, step: o.step ?? 0, steps: o.steps ?? 1, message: o.message ?? "", error: o.error ?? null, result: o.result ?? null,
    created_at: st, started_at: st, finished_at: status === "done" || status === "failed" ? now : null, now };
};

test("준비: 입시 영역 켜기(시험 DB 만)·가짜 AI 설정·계정(열람·입력·관리)·가상 학생·진단할 가상 생기부·지어낸 지시문", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values
       ('weiz', 'admission', 'pdf', 1, '가상 PDF 지시', 'owner@test.kr'), ('weiz', 'admission', 'common', 1, '가상 공통 지시', 'owner@test.kr'),
       ('weiz', 'admission', 'advice', 1, '가상 조언 지시 {{PLAN}}', 'owner@test.kr')`);
  sql(addPromptsSql("weiz", ["area1", "area2", "area3", "gate"])); // 진단 잠금을 푸는 나머지 지어낸 지시문(gate 는 설정 시험 앞에서 뺀다)
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  S.song = centers.find((c) => c.workspace_id === "weiz" && c.name === "송도").id;
  const m = (role: string) => ({ workspace_id: "weiz", area: "admission", role, center_ids: null });
  for (const [e, r, n] of [["bk-vw@test.kr", "viewer", "일괄열람"], ["bk-ed@test.kr", "editor", "일괄입력"], ["bk-ad@test.kr", "admin", "일괄관리"]]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: [m(r), { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
    await token(request, e, n);
  }
  // 가상가·가상나(올리기 대상) · 가상다·가상라(이미 읽어 둔 생기부 → 진단 대상)
  for (const [k, n, sc] of [["A", "가상가", "가상중학교"], ["B", "가상나", "나무중학교"], ["C", "가상다", "가상중학교"], ["D", "가상라", ""]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: S.song, school_name: sc })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at, via_bulk)
       values ('${S.C}', 'B', '${S.C}/1_B_cccc.pdf', '[생기부] 가상다 가상중 2학년 1학기까지.pdf', 812345, '가상 생기부 글자 가상다 가상중', now(), 'bk-ed@test.kr', now() - interval '2 hours', true),
              ('${S.D}', 'C', '${S.D}/2_C_dddd.pdf', '[생기부] 가상라 2학년 2학기까지.pdf', 912345, '가상 생기부 글자 가상라 가상중', now(), 'bk-ed@test.kr', now() - interval '1 hours', true)`);
  const p = (await call(request, "admPending")).items as J[];
  S.rfC = p.find((x) => x.student_id === S.C).record_file_id; S.rfD = p.find((x) => x.student_id === S.D).record_file_id;
});

test("탭: 열람은 학생 목록·사용 안내만, 입력은 일괄 업로드 더, 관리는 설정까지", async ({ page }) => {
  await open(page, "bk-vw@test.kr", "/#/weiz/record");
  await expect(tabs(page)).toHaveText(["생기부 진단"]); // 위 띠 [생기부] 왼쪽(항목 117). 입시 사용 안내 줄은 없앰 — 위 띠·왼쪽 맨 아래 [사용 안내] 창으로(검수 Rv164 ④)
  // 6-A: 열람이 일괄 업로드 주소로 바로 들어오면 공용 '권한 없음' 안내(업로드 화면이 열리지 않음)
  await page.goto("/#/weiz/record/bulk");
  await expect(page.getByTestId("denied")).toHaveAttribute("data-kind", "perm");
  await expect(page.getByTestId("denied")).toContainText("입력 권한이 있는 선생님만");
  await expect(page.getByLabel("생기부 일괄 올리기", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("denied").getByRole("link", { name: "생기부 목록으로" })).toHaveAttribute("href", "#/weiz/record");
  await clean(page, "일괄 업로드(열람 — 권한 없음)");
  await page.goto("/#/weiz/record/settings");
  await expect(page.getByTestId("denied")).toContainText("‘생기부 설정’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다."); // 공용 권한 안내(6-C)
  await page.goto("/#/weiz/record/guide");
  await expect(page.locator(".gd-topic .note", { hasText: "선생님 사용 안내" }).first()).toBeVisible(); // 묶음 이름은 카드마다 오른쪽 위(고칠 것 17)
  await expect(page.locator(".gd-topic .note", { hasText: "관리 사용 안내" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "올리기 안내" })).toHaveCount(0);
  await clean(page, "사용 안내(열람)");
  await shot(page, "07_사용안내_열람");
});

test("일괄 업로드(입력): 파일명으로 학생 연결 → 두 명씩 업로드 → 확인 필요 → [맞음, 그대로 사용] (저장소·작업은 가짜 응답)", async ({ page }) => {
  const seen: string[] = [];
  await open(page, "bk-ed@test.kr", "/#/weiz/record/bulk");
  await expect(tabs(page)).toHaveText(["생기부 진단", "여러 명 한 번에", "지난 작업 보기"]); // 입력: 합격 사례(관리)는 없음, 올리기·진단 기록은 있음(항목 169)
  await expect(page.getByRole("heading", { name: "② 진단하기" }), "진단은 관리만").toHaveCount(0);
  await expect(page.locator(".content")).toContainText("진단은 관리 권한 선생님이 합니다.");
  await expect(page.getByRole("heading", { name: "① 올리기" })).toBeVisible();
  await expect(page.getByLabel("올리기 진행 로그"), "로그 줄이 없으면 로그 칸도 없음").toHaveCount(0);
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => { seen.push(`PUT ${r.request().url().split("/").pop()}`); return r.fulfill({ status: 200, body: "{}" }); });
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    const who = b.student_id === S.A ? "A" : b.student_id === S.B ? "B" : "?";
    if (b.action === "admUploadUrl") { seen.push(`url ${who} ${b.stage} ${b.diagnose}`); return r.fulfill({ json: { ok: true, path: `${b.student_id}/9_${b.stage}_x.pdf`, url: `${WEB}/__fake_store/${who}` } }); }
    if (b.action === "admRecordAdd") { seen.push(`add ${who} bulk=${b.bulk}`); return r.fulfill({ json: { ok: true, record_file_id: who === "A" ? 901 : 902, job_id: `00000000-0000-4000-8000-00000000090${who === "A" ? 1 : 2}` } }); }
    if (b.action === "admJobGet") return r.fulfill({ json: { ok: true, job: job(b.job_id, "done", { message: "PDF 읽기를 마쳤습니다." }) } });
    if (b.action === "admRecordCheck") {
      seen.push(`check ${b.record_file_id}`);
      return r.fulfill({ json: { ok: true, ready: true, name_ok: b.record_file_id === 901, school_ok: true, has_school: true, read_name: "가상너" } });
    }
    if (b.action === "admRecordOwnerOk") { seen.push(`own ${b.record_file_id}`); return r.fulfill({ json: { ok: true, already: false } }); }
    return r.continue();
  });
  const card = page.getByLabel("생기부 일괄 올리기", { exact: true });
  await expect(card).toContainText("학기가 같은 파일끼리만 한 번에 올립니다.");
  const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상 " + name) });
  const files = [pdf("[생기부] 가상가 가상중.pdf"), pdf("가상나_2학년.pdf"), pdf("모르는학생.pdf")];
  await card.getByLabel("생기부 PDF 여러 개").setInputFiles(files);
  await expect(card.getByRole("alert")).toHaveText("먼저 어느 학기까지인지 고르세요.");
  await card.getByLabel("반영 학기").selectOption("B");
  await card.getByLabel("생기부 PDF 여러 개").setInputFiles(files);
  await expect(card.getByLabel("1번째 파일의 학생")).toHaveValue(S.A);
  await expect(card.getByLabel("2번째 파일의 학생")).toHaveValue(S.B);
  await expect(card.getByLabel("3번째 파일의 학생")).toHaveValue("");
  await expect(card.locator("tbody tr").nth(2)).toContainText("파일명에서 학생 이름을 찾지 못했습니다");
  await expect(card.getByRole("status")).toHaveText("파일 3개 · 올리기 대상 2명");
  await clean(page, "일괄 업로드 준비");
  await shot(page, "01_일괄업로드_준비", true);
  await card.getByRole("button", { name: "올리기 시작" }).click();
  await expect(dlg(page, "일괄 올리기")).toContainText("중2 1학기까지 기준으로 2건을 올립니다. 시작할까요?");
  await dlg(page, "일괄 올리기").getByRole("button", { name: "확인" }).click();
  const end = dlg(page, "올리기 끝");
  await expect(end).toContainText("올리기가 끝났습니다. 끝남 1건 · 다시 해야 함 1건.", { timeout: 15_000 });
  expect(seen.filter((x) => x.startsWith("url")).sort()).toEqual(["url A B false", "url B B false"]);
  expect(seen.filter((x) => x.startsWith("add")).sort()).toEqual(["add A bulk=true", "add B bulk=true"]);
  expect(seen.filter((x) => x.startsWith("check")).sort()).toEqual(["check 901", "check 902"]);
  await end.getByRole("button", { name: "확인" }).click();
  await expect(card.getByRole("status"), "창과 같은 이름 · 같은 수").toContainText("끝남 1 · 다시 해야 함 1 ·");
  const rows = card.locator("tbody tr");
  await expect(rows.nth(0)).toContainText("끝남");
  await expect(rows.nth(1)).toContainText("다시 해야 함");
  await expect(rows.nth(1)).toContainText("생기부에서 읽은 이름 가상너 / 학생 이름 가상나");
  await expect(rows.nth(2)).toContainText("안 함");
  await expect(page.getByLabel("올리기 진행 로그")).toContainText("가상가 올리기·PDF 읽기 완료");
  await clean(page, "일괄 업로드 끝");
  await shot(page, "02_일괄업로드_확인필요", true);
  await rows.nth(1).getByRole("button", { name: "이 학생 것이 맞음" }).click();
  await dlg(page, "이 학생의 생기부가 맞나요?").getByRole("button", { name: "이 학생 것이 맞음" }).click();
  await expect(rows.nth(1)).toContainText("올림 → 아래 [② 진단하기]에서 고르기");
  expect(seen.at(-1), "화면에만 두지 않고 서버에 남김").toBe("own 902");
  await expect(card.getByRole("button", { name: "실패·중지된 것 다시 올리기" })).toBeDisabled();
});

test("일괄 진단(관리): 두 명 진단 → 한 명 실패해도 다른 한 명은 완료 · 결과 열기 · 실패한 것 다시 진단 (작업은 가짜 응답)", async ({ page }) => {
  test.setTimeout(120_000); // 진단을 두 번(처음 · 다시 진단) 끝까지 기다리므로 기본 30초로는 모자람
  const started: number[] = [];
  let polls = 0, fixD = false; // fixD = 가상라 다시 진단 때는 완료(기능 지도 262)
  await open(page, "bk-ad@test.kr", "/#/weiz/record/bulk");
  await expect(tabs(page)).toHaveText(["생기부 진단", "여러 명 한 번에", "합격한 학생 목록", "지난 작업 보기", "생기부 설정"]); // 항목 169: 합격 사례 올리기 → 합격 사례(보기 전용) · 올리기·진단 기록
  const card = page.getByLabel("올린 생기부 진단");
  await expect(card.locator("tbody tr")).toHaveCount(2);
  // 최근 올린 것부터: 가상라(1시간 전) → 가상다(2시간 전)
  await expect(card.locator("tbody tr").nth(0)).toContainText("가상라");
  await expect(card.locator("tbody tr").nth(1)).toContainText("가상다");
  // 6-A: 주 단추는 화면에 하나 — 파일을 고르기 전에는 ② 진단, 파일을 골라 업로드 준비가 되면 ① 업로드 시작
  const pri = page.locator(".main .btn.pri");
  await expect(pri).toHaveCount(1);
  await expect(pri).toHaveText("고른 0명 진단");
  const up = page.getByLabel("생기부 일괄 올리기", { exact: true });
  await up.getByLabel("반영 학기").selectOption("B");
  await up.getByLabel("생기부 PDF 여러 개").setInputFiles([{ name: "[생기부] 가상가 가상중.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") }]);
  await expect(pri).toHaveCount(1);
  await expect(pri).toHaveText("올리기 시작");
  await clean(page, "일괄(관리) 업로드 준비 + 진단 목록");
  await shot(page, "10_일괄_주단추_하나", true);
  await page.reload(); // 고른 파일 비우기(화면 상태는 창 안에만 있음)
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(card.locator("tbody tr")).toHaveCount(2);
  // 위 1. 올리기 카드는 학생 목록(admList)을 받기 전까지 '불러오는 중…' 한 줄이라, 늦게 받으면 커지며 아래 2. 진단 카드를 밀어 내림 — 그 사이 누르면 빗나가므로 다 그려지기를 기다린다
  await expect(up.getByLabel("반영 학기")).toBeVisible();
  await expect(pri).toHaveText("고른 0명 진단");
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admDiagStart") { started.push(b.record_file_id); return r.fulfill({ json: { ok: true, job_id: `00000000-0000-4000-8000-${String(b.record_file_id).padStart(12, "0")}` } }); }
    if (b.action === "admJobGet") {
      polls++;
      const first = Number(b.job_id.slice(-12)) === S.rfC; // 가상다 = 완료, 가상라 = 실패
      if (polls <= 2) return r.fulfill({ json: { ok: true, job: job(b.job_id, "running", { kind: "record_diag", step: 0, steps: 2, result: { plan: ["extract", "advice"] }, message: "② 근거 추출·채점 중" }) } });
      return r.fulfill({ json: { ok: true, job: first || fixD
        ? job(b.job_id, "done", { kind: "record_diag", step: 2, steps: 2, result: { plan: ["extract", "advice"], diagnosis_id: 4321, total: 287.5, advice: "done" }, message: "진단을 마쳤습니다." })
        : job(b.job_id, "failed", { kind: "record_diag", step: 0, steps: 2, error: "가상 오류로 멈췄습니다.", message: "가상 오류로 멈췄습니다.", result: { plan: ["extract", "advice"] } }) } });
    }
    return r.continue();
  });
  await expect(card.getByRole("button", { name: "고른 0명 진단" })).toBeDisabled();
  await card.getByRole("checkbox", { name: "모두 고르기" }).check();
  // 모두 고르기를 다시 누르면 모두 풂(원본 [전체 해제] — 기능 지도 272): 0명 · 진단 단추 꺼짐
  await expect(card.getByRole("button", { name: "고른 2명 진단" })).toBeEnabled();
  // 누른 뒤 화면이 다시 그려지는 사이 체크 상태를 바로 읽지 않고(uncheck() 는 그 사이에 '바뀌지 않음'으로 실패할 수 있음) 단추 · 칸이 바뀌기를 기다린다
  await card.getByRole("checkbox", { name: "모두 고르기" }).click();
  await expect(card.getByRole("button", { name: "고른 0명 진단" })).toBeDisabled();
  await expect(card.locator("tbody input[type=checkbox]:checked")).toHaveCount(0);
  await expect(card.getByRole("checkbox", { name: "모두 고르기" })).not.toBeChecked();
  await card.getByRole("checkbox", { name: "모두 고르기" }).click();
  await expect(card.getByRole("button", { name: "고른 2명 진단" })).toBeEnabled();
  await clean(page, "일괄 진단 준비");
  await shot(page, "03_일괄진단_준비", true);
  await card.getByRole("button", { name: "고른 2명 진단" }).click();
  await dlg(page, "일괄 진단").getByRole("button", { name: "확인" }).click();
  await expect(card.locator("tbody tr").nth(0)).toContainText("하는 중");
  await expect(card.getByRole("status"), "표의 하는 중과 같은 수").toContainText("하는 중 2");
  const end = dlg(page, "진단 끝");
  await expect(end).toContainText("진단이 끝났습니다. 끝남 1명 · 다시 해야 함 1명.", { timeout: 20_000 });
  expect(started.sort()).toEqual([S.rfC, S.rfD].sort());
  await end.getByRole("button", { name: "확인" }).click();
  await expect(card.getByRole("status"), "창 · 표와 같은 이름, 같은 수").toHaveText("끝남 1 · 다시 해야 함 1 · 하는 중 0 · 안 함 0");
  await expect(card.locator("tbody tr").nth(1)).toContainText("끝남");
  await expect(card.locator("tbody tr").nth(1).getByRole("link", { name: "결과 열기" })).toHaveAttribute("href", `#/weiz/record/${S.C}/report/4321/parent`);
  await expect(card.locator("tbody tr").nth(0)).toContainText("다시 해야 함");
  await expect(card.locator("tbody tr").nth(0)).toContainText("가상 오류로 멈췄습니다.");
  await expect(page.getByLabel("진단 진행 로그")).toContainText("가상다 완료 (287.5점)");
  await expect(card.getByRole("button", { name: "실패·중지된 것 다시 진단" })).toBeEnabled();
  await clean(page, "일괄 진단 끝");
  await shot(page, "04_일괄진단_한명실패", true);
  // [실패·중지된 것 다시 진단](기능 지도 262): 실패한 가상라만 다시 보내고(가상다는 보내지 않음), 이번에는 완료
  fixD = true;
  await card.getByRole("button", { name: "실패·중지된 것 다시 진단" }).click();
  const end2 = dlg(page, "진단 끝");
  await expect(end2).toContainText("진단이 모두 끝났습니다. (끝남 2명) 확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다.", { timeout: 20_000 }); // 셈은 목록 전체(앞서 끝난 가상다 포함)
  expect(started.slice(2), "다시 진단은 실패한 것만").toEqual([S.rfD]);
  await end2.getByRole("button", { name: "확인" }).click();
  await expect(page.getByLabel("진단 진행 로그"), "다 끝나면 목록 · 로그를 비움").toHaveCount(0);
  await expect(card.getByRole("button", { name: "실패·중지된 것 다시 진단" })).toBeDisabled();
});

// 화면 밀림 막기(총괄 msg_97f03935f204 (1)): 위 1. 올리기 카드가 학생 목록(admList)을 늦게 받으면 커지며 아래 2. 진단 카드를 밀어 내린다.
//   그 전에는 진단 카드도 '불러오는 중…'(체크 칸 · 단추 없음) — 누르는 사이 밀려 빗나가지 않게. 학생 목록이 오면 그때 둘 다 그린다
test("일괄 진단(관리): 학생 목록을 받기 전에는 진단 카드도 불러오는 중(누를 것 없음 · 화면 밀림 막기)", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  await page.route(API, async (r: Route) => {
    if ((r.request().postDataJSON() as J).action === "admList") await held;
    return r.continue();
  });
  await open(page, "bk-ad@test.kr", "/#/weiz/record/bulk");
  await expect(page.getByText("불러오는 중…")).toHaveCount(2);
  await expect(page.getByRole("checkbox", { name: "모두 고르기" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /명 진단$/ })).toHaveCount(0);
  release();
  const card = page.getByLabel("올린 생기부 진단");
  await expect(page.getByLabel("생기부 일괄 올리기", { exact: true }).getByLabel("반영 학기")).toBeVisible();
  await expect(card.getByRole("checkbox", { name: "모두 고르기" })).toHaveCount(1); // 진단 목록은 앞 시험에서 다 진단해 비었을 수 있음 — 카드가 그려졌는지만
  await expect(page.getByText("불러오는 중…")).toHaveCount(0);
});

// 기능 지도 275 · 261: 올리는 중 [중지] → 진행 중인 건은 끝까지, 시작 전인 건은 '중지됨'으로 남음 → [실패·중지된 것 다시 올리기]는 실패 · 중지된 것만 다시 보냄.
//   가상 학생 넷(가상가 · 가상나 + 이 시험에서 만드는 가상마 · 가상바). 가상가는 첫 등록이 실패(400 — 다시 시도하지 않는 오류), 두 번째는 됨. 저장소 · 작업은 가짜 응답
test("일괄 올리기 중지 · 실패·중지된 것 다시 올리기(입력)", async ({ page, request }) => {
  test.setTimeout(120_000); // 가상 학생 둘 만들기 · 올리기 · 중지 · 다시 올리기를 끝까지 기다리므로 기본 30초로는 모자람
  for (const [k, n] of [["E", "가상마"], ["F", "가상바"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: S.song, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  const who = (id: string) => (({ [S.A]: "A", [S.B]: "B", [S.E]: "E", [S.F]: "F" }) as J)[id] ?? "?";
  const adds: string[] = [];
  let release = false, failA = true;
  await open(page, "bk-ed@test.kr", "/#/weiz/record/bulk");
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => r.fulfill({ status: 200, body: "{}" }));
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admUploadUrl") return r.fulfill({ json: { ok: true, path: `${b.student_id}/9_${b.stage}_x.pdf`, url: `${WEB}/__fake_store/${who(b.student_id)}` } });
    if (b.action === "admRecordAdd") {
      const w = who(b.student_id); adds.push(w);
      if (w === "A" && failA) { failA = false; return r.fulfill({ status: 400, json: { ok: false, error: "가상 등록 실패" } }); }
      const n = 910 + adds.length;
      return r.fulfill({ json: { ok: true, record_file_id: n, job_id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}` } });
    }
    if (b.action === "admJobGet") return r.fulfill({ json: { ok: true, job: release ? job(b.job_id, "done", { message: "PDF 읽기를 마쳤습니다." }) : job(b.job_id, "running", { message: "PDF 읽는 중" }) } });
    if (b.action === "admRecordCheck") return r.fulfill({ json: { ok: true, ready: true, name_ok: true, school_ok: true, has_school: true } });
    return r.continue();
  });
  const card = page.getByLabel("생기부 일괄 올리기", { exact: true });
  await card.getByLabel("반영 학기").selectOption("B");
  const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상 " + name) });
  await card.getByLabel("생기부 PDF 여러 개").setInputFiles([pdf("[생기부] 가상가.pdf"), pdf("[생기부] 가상나.pdf"), pdf("[생기부] 가상마.pdf"), pdf("[생기부] 가상바.pdf")]);
  await expect(card.getByRole("status")).toHaveText("파일 4개 · 올리기 대상 4명");
  await card.getByRole("button", { name: "올리기 시작" }).click();
  await dlg(page, "일괄 올리기").getByRole("button", { name: "확인" }).click();
  const rows = card.locator("tbody tr");
  await expect(rows.nth(0)).toContainText("실패");
  await expect(rows.nth(0)).toContainText("가상 등록 실패");
  await expect.poll(() => adds.slice().sort().join(","), { message: "가상가 실패 뒤 가상마가 시작(두 건씩)" }).toBe("A,B,E");
  await card.getByRole("button", { name: "중지", exact: true }).click();
  const ask = dlg(page, "중지");
  await expect(ask).toContainText("지금 진행 중: 2건");
  await expect(ask).toContainText("시작 전: 1건");
  await ask.getByRole("button", { name: "중지하기" }).click();
  await expect(card.getByRole("button", { name: "중지 중…" })).toBeDisabled();
  release = true; // 진행 중인 둘은 끝까지
  const stop = dlg(page, "올리기 중지");
  await expect(stop).toContainText("끝남 2건 · 다시 해야 함 1건 · 중지됨 1건", { timeout: 20_000 });
  await stop.getByRole("button", { name: "확인" }).click();
  await expect(rows.nth(3)).toContainText("중지됨 — 시작하지 않음");
  expect(adds.slice().sort(), "가상바는 시작하지 않음").toEqual(["A", "B", "E"]);
  await expect(page.getByLabel("올리기 진행 로그")).toContainText("중지 요청 접수");
  await shot(page, "11_일괄업로드_중지", true);
  await card.getByRole("button", { name: "실패·중지된 것 다시 올리기" }).click();
  const end = dlg(page, "올리기 끝");
  await expect(end).toContainText("올리기가 모두 끝났습니다. (끝남 4건) 확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다.", { timeout: 20_000 });
  expect(adds.slice(3).sort(), "다시 올리기는 실패한 가상가 · 중지된 가상바만").toEqual(["A", "F"]);
  await end.getByRole("button", { name: "확인" }).click();
  await expect(rows, "다 끝나면 목록을 비움").toHaveCount(0);
});

test("설정(관리): 목표·구간 저장 → 지시문 저장(새 버전) → 이전 버전으로 되돌리기 → 옛 버전 보기", async ({ page, request }) => {
  sql(`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key = 'gate'`); // 진단은 끝남 — 아래 '아직 없는 지시문' 안내를 보려고 뺀다
  await open(page, "bk-ad@test.kr", "/#/weiz/record/settings");
  const sc = page.getByLabel("목표 점수 · 몇 점이면 무엇이라고 적을지");
  await expect(sc.getByLabel("목표 점수")).toHaveValue("310");
  for (const [i, v] of [[1, "310"], [2, "290"], [3, "270"], [4, "250"]] as const) await expect(sc.getByLabel(`${i}번째 구간 점수`)).toHaveValue(v);
  await expect(sc.getByLabel("5번째 구간 점수")).toBeDisabled();
  await expect(sc).toContainText("지금은 처음 값");
  await expect(page.getByLabel("다른 곳에 있는 설정")).toContainText("센터·학교·선생님");
  await sc.getByLabel("목표 점수").fill("300");
  await sc.getByLabel("2번째 구간 점수").fill("310");
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("alert")).toHaveText("310점 구간이 두 줄입니다. 점수를 서로 다르게 넣으세요.");
  await sc.getByLabel("2번째 구간 점수").fill("295");
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 이후 진단부터 적용됩니다.");
  S.ad = await token(request, "bk-ad@test.kr", "일괄관리");
  const st = await call(request, "admSettings", {}, S.ad);
  expect([st.scoring.target, st.scoring.cutoffs.map((c: J) => c.min)]).toEqual([300, [310, 295, 270, 250, null]]);
  // 차례가 뒤섞이면 저장할 때 높은 점수부터 세우고, 바뀐 차례와 그 말이 바로 보인다(옛 생기부분석과 같음)
  await sc.getByLabel("2번째 구간 점수").fill("320");
  const [lab1, lab2] = [st.scoring.cutoffs[0].label, st.scoring.cutoffs[1].label];
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 점수가 높은 구간부터 차례를 바꿨습니다. 이후 진단부터 적용됩니다.");
  for (const [i, v, l] of [[1, "320", lab2], [2, "310", lab1], [3, "270", st.scoring.cutoffs[2].label]] as const) {
    await expect(sc.getByLabel(`${i}번째 구간 점수`)).toHaveValue(v);
    await expect(sc.getByLabel(`${i}번째 구간 문구`)).toHaveValue(l);
  }
  await shot(page, "05_점수구간_차례바뀜");
  // 처음 모양으로 되돌림(차례가 그대로면 그 말은 나오지 않음)
  for (const [i, v, l] of [[1, "310", lab1], [2, "295", lab2]] as const) { await sc.getByLabel(`${i}번째 구간 점수`).fill(v); await sc.getByLabel(`${i}번째 구간 문구`).fill(l); }
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 이후 진단부터 적용됩니다.");
  // [+ 1줄](원본 [+ 줄 추가] — 기능 지도 244): '나머지' 줄 앞에 빈 줄 → 채워 저장 → 서버에 한 줄 더 · 다시 [삭제]하고 저장하면 앞 모양
  await sc.getByRole("button", { name: "+ 1줄" }).click();
  await expect(sc.getByLabel("5번째 구간 점수")).toHaveValue("");
  await expect(sc.getByLabel("6번째 구간 점수"), "나머지 줄은 맨 아래 그대로").toBeDisabled();
  await sc.getByLabel("5번째 구간 점수").fill("230");
  await sc.getByLabel("5번째 구간 문구").fill("가상 새 구간");
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 이후 진단부터 적용됩니다.");
  const st2 = await call(request, "admSettings", {}, S.ad);
  expect(st2.scoring.cutoffs.map((c: J) => [c.min, c.label]).slice(3)).toEqual([[250, st.scoring.cutoffs[3].label], [230, "가상 새 구간"], [null, st.scoring.cutoffs[4].label]]);
  await sc.getByRole("button", { name: "5번째 구간 삭제" }).click();
  // 지우기는 먼저 묻는다(총괄 msg_2879cfc3efd7 (4)) — [취소]면 그대로, [삭제]면 줄이 빠짐(저장해야 서버에 반영)
  const dd = dlg(page, "구간 삭제");
  await expect(dd).toContainText("5번째 구간(230점 이상 · 가상 새 구간)을 삭제할까요? [저장]을 눌러야 반영됩니다.");
  await dd.getByRole("button", { name: "취소" }).click();
  await expect(sc.getByLabel("5번째 구간 문구")).toHaveValue("가상 새 구간");
  await sc.getByRole("button", { name: "5번째 구간 삭제" }).click();
  await dlg(page, "구간 삭제").getByRole("button", { name: "삭제" }).click();
  await expect(sc.getByLabel("5번째 구간 점수"), "지운 뒤 5번째는 나머지 줄").toBeDisabled();
  // 주된 단추는 머리에 두지 않음(칸마다 저장하는 설정 화면) — 화면의 파란 단추는 이 카드의 [저장] 하나, 제목 옆 '관리자 전용 설정'은 눌리는 알약이 아닌 글
  await expect(sc.getByRole("button", { name: "저장", exact: true })).toHaveClass(/pri/);
  await expect(page.locator(".main .btn.pri")).toHaveCount(1);
  await expect(page.locator(".head .hfacts", { hasText: "관리 권한" })).toBeVisible();
  await expect(page.locator(".head .chip", { hasText: "관리 권한" })).toHaveCount(0);
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 이후 진단부터 적용됩니다.");
  expect((await call(request, "admSettings", {}, S.ad)).scoring.cutoffs.map((c: J) => c.min)).toEqual([310, 295, 270, 250, null]);
  await clean(page, "설정");
  await shot(page, "05_설정_구간", true);
  // AI 지시문: 공통 지침 v1 → 고쳐 저장(v2) → 되돌리기(v3 = v1 글)
  // 표(지시문 · 지금 쓰는 글 · 고친 날 · 고친 사람 · 고치기) + [고치기]로 여는 창(내신 설정과 같은 꼴, 총괄 msg_a4987f725cdb)
  const card = page.getByLabel("AI 지시문", { exact: true });
  await expect(card.getByRole("table", { name: "AI 지시문 목록" }).locator("thead th")).toHaveText(["지시문", "지금 쓰는 글", "고친 날", "고친 사람", "고치기"]);
  await expect(card.getByRole("row").filter({ hasText: "공통 지침" })).toContainText("1번째");
  await card.getByRole("button", { name: "공통 지침 고치기" }).click();
  const pc = dlg(page, "AI 지시문 · 공통 지침").getByLabel("AI 지시문 고치기");
  const ta = pc.getByLabel("지시문 내용");
  await expect(ta).toHaveValue("가상 공통 지시");
  await expect(pc.getByRole("button", { name: "이전 버전으로 되돌리기" })).toBeDisabled();
  await ta.fill("가상 공통 지시 둘째");
  await pc.getByLabel("고친 까닭(선택)").fill("가상 메모");
  await pc.getByRole("button", { name: "저장", exact: true }).click();
  await dlg(page, "지시문 저장").getByRole("button", { name: "확인" }).click();
  await expect(pc.getByRole("status")).toHaveText("저장했습니다(2번째 버전).");
  await expect(card.getByRole("row").filter({ hasText: "공통 지침" })).toContainText("2번째");
  await expect(card.getByRole("row").filter({ hasText: "공통 지침" })).toContainText("일괄관리");
  await expect(pc.getByLabel("지시문 이전 버전").locator("tbody tr")).toHaveCount(2);
  await expect(pc.getByLabel("지시문 이전 버전").locator("tbody tr").nth(0)).toContainText("일괄관리");
  await pc.getByRole("button", { name: "이전 버전으로 되돌리기" }).click();
  await expect(dlg(page, "지시문 되돌리기")).toContainText("1번째 버전의 글로 되돌립니다(새 3번째 버전으로 저장되고, 지금 글은 이전 버전에 남습니다).");
  await dlg(page, "지시문 되돌리기").getByRole("button", { name: "되돌리기" }).click();
  await expect(pc.getByRole("status")).toHaveText("이전 버전으로 되돌렸습니다(1번째 → 3번째 버전).");
  await expect(ta).toHaveValue("가상 공통 지시");
  await shot(page, "06_설정_지시문_되돌리기", true);
  // 옛 버전 보기: 읽기만, [이 버전으로 되돌리기]
  await pc.getByLabel("지시문 이전 버전").locator("tbody tr").nth(1).getByRole("button", { name: "보기" }).click();
  await expect(ta).toHaveValue("가상 공통 지시 둘째");
  await expect(ta).toHaveAttribute("readonly", "");
  await expect(pc.getByRole("status")).toContainText("2번째 버전(이전 버전)을 보고 있습니다. 지금 쓰는 것은 3번째 버전입니다.");
  await expect(pc.getByRole("button", { name: "저장", exact: true })).toBeDisabled();
  await shot(page, "06b_설정_옛버전_보기", true);
  await pc.getByRole("button", { name: "지금 버전 보기" }).click();
  await expect(ta).toHaveValue("가상 공통 지시");
  // 아직 없는 지시문은 안내
  await dlg(page, "AI 지시문 · 공통 지침").getByRole("button", { name: "닫기" }).first().click();
  await expect(card.getByRole("row").filter({ hasText: "내신 관문 뽑기" })).toContainText("없음");
  await card.getByRole("button", { name: "내신 관문 뽑기 고치기" }).click();
  await expect(dlg(page, "AI 지시문 · 내신 관문 뽑기").getByLabel("AI 지시문 고치기").getByRole("status")).toContainText("아직 이 지시문이 없습니다. 없으면 생기부 올리기·진단을 시작할 수 없습니다.");
});

test("사용 안내(관리): 선생님 안내 + 관리 안내(일괄·설정)", async ({ page }) => {
  await open(page, "bk-ad@test.kr", "/#/weiz/record/guide");
  await expect(page.locator(".gd-topic .note", { hasText: "선생님 사용 안내" }).first()).toBeVisible(); // 묶음 이름은 카드마다 오른쪽 위(고칠 것 17)
  await expect(page.locator(".gd-topic .note", { hasText: "관리 사용 안내" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "2. 여러 명 한 번에" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "3. 합격한 학생 목록 (왼쪽 합격한 학생 목록 화면 — 최종 합격으로 자동 등록)" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "6. 설정 (메뉴마다 왼쪽 아래: 생기부 설정 · 자소서 설정 · 면접 설정 · 지원·합격 설정)" })).toBeVisible();
  // 자소서 안내(기능 지도 729): 글자수 기준(넘어도 저장) · 첨삭 · 선생님 잠금
  const c = page.locator(".content");
  await expect(c).toContainText("제한을 넘으면 빨간색이 되지만 저장은 됩니다.");
  await expect(c).toContainText("색·메모 달기");
  await expect(c).toContainText("학생은 읽기만 하고 저장·최종 제출을 못 합니다");
  await clean(page, "사용 안내(관리)");
  await shot(page, "08_사용안내_관리", true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/weiz/record/bulk");
  await expect(page.getByLabel("올린 생기부 진단")).toBeVisible();
  // 좁은 화면의 본문 폭(공용 옆 칸)은 셸 쪽 일(52번 4-5) — 여기서는 페이지가 가로로 넘치지 않는지만 본다(표는 칸 안에서 가로 스크롤)
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "좁은 화면에서 가로로 넘치지 않음").toBeLessThanOrEqual(0);
  // 화면 목록(왼쪽)은 좁은 화면에서 [화면 목록]으로 펼치면 밀지 않아도 모두 보임(PR #53 검수 낮음: '사용 안내'가 잘려 보였음)
  await page.getByRole("button", { name: "화면 목록" }).click();
  const tabs = page.locator("nav[aria-label='입시 화면'] a");
  await expect(tabs).toHaveCount(5); // 위 띠 [생기부] 왼쪽: 생기부 진단 · 합격 사례 · 일괄 · 올리기·진단 기록(항목 169) / 아래 칸 입시 설정(항목 117, 입시 사용 안내 줄은 없앰)
  for (const t of await tabs.all()) {
    const b = (await t.boundingBox())!;
    expect(b.x + b.width, `${await t.textContent()} 탭이 화면 안에 다 보임`).toBeLessThanOrEqual(390);
    expect(b.height, "누르는 곳 24px 이상").toBeGreaterThanOrEqual(24);
  }
  await shot(page, "09_좁은화면_일괄");
});

test("엑셀 백업(관리, 품질 1차): 설정 탭 단추 → 확인 창(연락처가 들어 있음·기록 남김) → .xlsx 시트 10개", async ({ page }) => {
  await open(page, "bk-ad@test.kr", "/#/weiz/apply/settings"); // 입시 전체 백업은 지원·합격 설정(항목 117)
  const btn = page.getByRole("button", { name: "엑셀로 내보내기" });
  await btn.click();
  const d = dlg(page, "엑셀로 내보내기");
  await expect(d).toContainText("연락처(학생 · 학부모)가 들어 있는 파일입니다");
  await expect(d).toContainText("기록");
  await clean(page, "백업 확인 창");
  await shot(page, "q6_10_백업_확인");
  const [dl] = await Promise.all([page.waitForEvent("download"), d.getByRole("button", { name: "내려받기" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^입시_백업_\d{8}\.xlsx$/);
  const sheets = await readXlsx(new Uint8Array(readFileSync(await dl.path())));
  expect(sheets.map((s) => s.name)).toEqual(["학생", "자소서", "피드백", "AI 결과", "첨삭", "예상질문", "예상질문 답", "예상질문 첨삭", "모의면접 일정", "생기부 파일", "진단", "자소서 문항 설정"]);
  expect(sheets[0].rows[0].slice(3, 5)).toEqual(["학생 연락처", "학부모 연락처"]);
  expect(sheets[0].rows.length, "학생 줄").toBeGreaterThan(1);
  // 칸 너비(공용 xlsx.ts): 가장 넓은 값에 맞춰 8 ~ 50. 압축하지 않는 zip 이라 첫 <cols> 가 첫 시트(학생) 것
  const raw = readFileSync(await dl.path()).toString("utf8");
  const cols = /<cols>(.*?)<\/cols>/.exec(raw)?.[1] ?? "";
  // 머리 줄(서버 head = 1): 굵게 + 틀 고정. 다시 읽기(readXlsx, 위)는 꾸밈과 상관없이 같은 칸
  expect(/<sheetView[^>]*><pane ySplit="1" topLeftCell="A2"[^>]*state="frozen"/.test(raw), "학생 시트 머리 줄 고정").toBe(true);
  const hs = /<c r="A1" s="(\d+)"/.exec(raw)?.[1], ds = /<c r="A2"( s="\d+")?/.exec(raw)?.[1] ?? "";
  const xf = [...(/<cellXfs[^>]*>(.*?)<\/cellXfs>/.exec(raw)?.[1] ?? "").matchAll(/<xf [^>]*>/g)].map((m) => m[0]);
  expect(xf[Number(hs)], "머리 칸 = 굵은 글꼴").toContain('fontId="1"');
  expect(ds, "첫 학생 줄은 꾸밈 없음").toBe("");
  expect(raw).toContain('<font><b/><sz val="11"/>');
  const w = new Map([...cols.matchAll(/<col min="(\d+)"[^>]*width="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]));
  expect(w.size, "학생 시트 칸마다 너비").toBe((sheets[0].rows[0] as unknown[]).length);
  expect(w.get(10), "'영재학교 지원학교' 머리 글자가 잘리지 않음(한글 2 · 빈칸 1 + 여유 2)").toBeGreaterThanOrEqual(19);
  expect(Math.min(...w.values())).toBeGreaterThanOrEqual(8);
  expect(Math.max(...w.values())).toBeLessThanOrEqual(50);
});

test("엑셀 백업 크기 한도(품질 2차): 크면 '학년도를 골라 나눠 내려받으세요' 카드 → 학년도·갈래 단추로 나눠 받음(넓은·390px 화면)", async ({ page }) => {
  await open(page, "bk-ad@test.kr", "/#/weiz/apply/settings");
  // 한도를 넘는 큰 자료는 서버 시험(admission_api_test '크기 한도')이 실제로 만든다. 화면 시험은 '전체' 요청에만 서버가 주는 모양 그대로 가짜로 답하고,
  // 학년도를 고른 요청은 시험 서버가 그대로 답한다.
  const sent: J[] = [];
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action !== "admBackup") return r.continue();
    sent.push({ school_year: b.school_year ?? null, part: b.part ?? null });
    if (b.school_year == null) {
      return r.fulfill({ json: { ok: true, too_big: true, size_mb: 36.4, limit_mb: 20, years: [
        { school_year: 2028, mb: 12.6, essay_mb: 0.1, record_mb: 12.5, fits: true, essay_fits: true, record_fits: true },
        { school_year: 2027, mb: 23.8, essay_mb: 11.9, record_mb: 11.9, fits: false, essay_fits: true, record_fits: true },
        { school_year: 2026, mb: 25, essay_mb: 1, record_mb: 24, fits: false, essay_fits: true, record_fits: false }] } });
    }
    return r.continue();
  });
  await page.getByRole("button", { name: "엑셀로 내보내기" }).click();
  const d = dlg(page, "엑셀로 내보내기");
  await expect(d).toContainText("숨긴 생기부·진단도 '숨김' 표시를 달아 함께 들어갑니다");
  await d.getByRole("button", { name: "내려받기" }).click();
  const card = page.getByLabel("학년도별로 내보내기");
  await expect(card).toContainText("자료가 많아(약 36.4MB) 한 번에 내려받을 수 없습니다. 한 번에 20MB까지 받을 수 있으니 학년도를 골라 나눠 내려받으세요.");
  await expect(card.getByRole("button")).toHaveText(["2028학년도 내려받기", "자소서 쪽 (약 11.9MB)", "생기부 쪽 (약 11.9MB)", "자소서 쪽 (약 1MB)", "닫기"]);
  await expect(card).toContainText("생기부 쪽은 약 24MB로, 한 번에 받을 수 있는 20MB보다 커서 여기서는 받을 수 없습니다. 다른 단추는 그대로 받으세요. 이 쪽은 사이트 관리 담당에게 \"2026학년도 생기부 쪽 백업이 커서 못 받는다\"고 알려 주세요.");
  await expect(card).not.toContainText("원장님께 알려");
  await clean(page, "나눠 내려받기 카드");
  await shot(page, "q7_01_백업_나눠받기");
  const [dl] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "2028학년도 내려받기" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^입시_백업_\d{8}_2028학년도\.xlsx$/);
  const sheets = await readXlsx(new Uint8Array(readFileSync(await dl.path())));
  expect(sheets.map((s) => s.name)).toContain("생기부 파일");
  const yearAt = (sheets[0].rows[0] as unknown[]).indexOf("입시 학년도");
  expect(sheets[0].rows.slice(1).every((r) => String(r[yearAt]) === "2028"), "그 학년도 학생만").toBe(true);
  const [dl2] = await Promise.all([page.waitForEvent("download"), card.getByRole("button", { name: "자소서 쪽 (약 11.9MB)" }).click()]);
  expect(dl2.suggestedFilename()).toMatch(/^입시_백업_\d{8}_2027학년도_자소서쪽\.xlsx$/);
  expect((await readXlsx(new Uint8Array(readFileSync(await dl2.path())))).map((s) => s.name)).not.toContain("생기부 파일");
  expect(sent).toEqual([{ school_year: null, part: null }, { school_year: 2028, part: null }, { school_year: 2027, part: "essay" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "390px 에서 옆으로 넘치지 않음").toBe(true);
  await shot(page, "q7_02_백업_나눠받기_390", true);
  await card.getByRole("button", { name: "닫기" }).click();
  await expect(card).toHaveCount(0);
});

test("엑셀 백업: 입력에게는 설정 탭도 단추도 없음", async ({ page }) => {
  await open(page, "bk-ed@test.kr", "/#/weiz/record");
  await expect(tabs(page)).not.toContainText(["생기부 설정"]);
  await expect(page.getByRole("button", { name: "엑셀로 내보내기" })).toHaveCount(0);
});

test("끝: 시험 DB 입시 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});
