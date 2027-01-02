// 원장님 기준 끝까지 보기: "어떤 학생이든 1-2부터 3-1까지 선택해서 돌리고, 어떤 선택을 하든 학부모용·선생님용 점수와 산정 근거가 나와야" · "과학고만 한 학생도 결과표가 나와야"
//   · "영재학교는 2-2까지 · 과학고는 3-1까지를 기준으로 생기부 예상질문".
//   학생 다섯 종류(영재학교만 · 과학고만 · 둘 다 · 지원학교 미정 · 입시 등록이 없던 학생을 등록) × 반영 학기 넷 = 진단 20건(서버 작업 → 가짜 AI) → 결과표 2종 · 점수 근거 30카드 · 권한 셋
//   → 화면의 진단 이력 네 줄 · 점수 근거 '채점 결과 고르기' 네 학기 → 빠진 학기 알림(시작 전 · 시작 뒤) → 생기부 기반 예상질문의 기준 생기부.
// 자료는 모두 가상. AI 는 tests/local/fake_ai.ts.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SIGN } from "./urls";
import { DEFAULT_SCORING, gateByStage, missingTermsOf, scoreByStage, type Stage } from "../../supabase/functions/api/lib/admission_score";
import { mergeExtract } from "../../supabase/functions/api/lib/admission_termtag";
import { makeExtract, rng } from "../server/wadmission/gen";
import { HAND } from "../server/wadmission/stage_hand";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
const shot = shooter("record_matrix");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const js = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
const AI_CALLS = SIGN.replace(/\/sign$/, "/ai-calls");
const SLOW = 60_000;
/** 가짜 AI 가 내는 근거(같은 씨앗) */
const FULL = mergeExtract([makeExtract(rng(63), true)]); // 진단이 저장하는 꼴(봉사활동 학년별 칸을 채움)
const TERM: Record<Stage, string> = { A: "중1 2학기까지", B: "중2 1학기까지", C: "중2 2학기까지", ALL: "중3 1학기까지" };
const STAGES: Stage[] = ["A", "B", "C", "ALL"];
const WANT = Object.fromEntries(STAGES.map((s) => [s, scoreByStage(FULL, s, DEFAULT_SCORING).currentTotal])) as Record<Stage, number>;
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}", iq_record: "<<IQ>>" };
const OW = "owner@test.kr", ED = "mx-ed@test.kr", VW = "mx-vw@test.kr";
const KIDS: { k: string; name: string; sci: boolean; gifted: boolean; late?: boolean }[] = [
  { k: "영재학교만", name: "가상표하나", sci: false, gifted: true },
  { k: "과학고만", name: "가상표두울", sci: true, gifted: false },
  { k: "둘 다", name: "가상표세엣", sci: true, gifted: true },
  { k: "지원학교 미정", name: "가상표네엣", sci: false, gifted: false },
  { k: "나중에 입시 등록", name: "가상표다섯", sci: false, gifted: false, late: true },
];
const S: J = { tk: {}, sid: {}, tid: {}, did: {} };
const call = (rq: APIRequestContext, action: string, body: J = {}, who = OW) => apiCall(rq, action, body, S.tk[who], "weiz");
const hist = (page: Page) => page.getByLabel("진단 기록").locator("tbody tr:not(:has(td.empty))");
/** 지금 진단 이력 줄 수('이력이 없습니다' 줄은 세지 않음) */
const histN = async (page: Page) => {
  await expect(page.getByLabel("진단 기록")).toBeVisible({ timeout: SLOW });
  return await hist(page).count();
};
const rec = (sid: string) => `/#/weiz/record/${sid}`;

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${Object.entries(PROMPTS).map(([k, v]) => `('weiz', 'admission', '${k}', 1000, '${v}')`).join(", ")}`);
});

test("준비: 권한 셋(관리 · 편집 · 보기) · 학생 다섯 종류 — 입시 등록이 없던 학생은 화면에서 등록", async ({ page, request }) => {
  test.setTimeout(240_000);
  S.tk[OW] = await token(request, OW);
  for (const [e, role] of [[ED, "editor"], [VW, "viewer"]]) {
    await token(request, e);
    await call(request, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role, center_ids: null }, { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
    S.tk[e] = await token(request, e);
  }
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const x of KIDS) {
    S.sid[x.k] = (await call(request, "studentSave", { name: x.name, center_id: cid, school_name: "가상표중학교" })).id;
    if (!x.late) await call(request, "studentTrackSave", { student_id: S.sid[x.k], school_year: calYear + 1 });
  }
  const late = KIDS.find((x) => x.late)!;
  await openAs(page, OW, "/#/weiz/apply", SLOW);
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await reg.getByRole("tab", { name: "입시 명단에 넣기" }).click();
  await reg.getByLabel("학생 검색").fill(late.name);
  await reg.getByRole("radio", { name: new RegExp(late.name) }).check();
  await reg.locator("[data-act=reg-pick-save]").click();
  await expect(reg).toHaveCount(0, { timeout: SLOW });
  const regs = (await call(request, "admList")).rows as J[];
  for (const x of KIDS) {
    const t = regs.find((r) => r.student_id === S.sid[x.k])!;
    expect(t, `${x.k}: 입시 명단에 있음`).toBeTruthy();
    S.tid[x.k] = t.track_id;
    if (x.sci || x.gifted) await call(request, "admProfileSave", { track_id: t.track_id, ver: t.ver, ...(x.sci ? { target_school: "가상표과학고" } : {}), ...(x.gifted ? { gifted_school: "가상표영재학교" } : {}) });
  }
  // 학기마다 글이 다른 생기부 넷(예상질문이 어느 학기 생기부를 읽었는지 가리려고)
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text, parsed_at, uploaded_by, uploaded_at) values ${KIDS.flatMap((x) => STAGES.map((st, i) =>
    `('${S.sid[x.k]}', '${st}', '${S.sid[x.k]}/mx_${st}.pdf', '가상표 ${TERM[st]}.pdf', '가상글 ${TERM[st]} ${x.name} 가상표중', now(), '${OW}', now() - interval '${9 - i} hour')`)).join(", ")}`);
});

test("학생 다섯 종류 × 반영 학기 넷 = 20칸: 진단 → 결과표 2종 → 점수 근거 30개(점수는 관리만), 관리 · 편집 · 보기 권한마다", async ({ request }) => {
  test.setTimeout(600_000);
  for (const x of KIDS) {
    const files = (await call(request, "admStudent", { student_id: S.sid[x.k] })).files as J[];
    S.did[x.k] = {};
    for (const st of STAGES) {
      const at = `${x.k} · ${TERM[st]}`;
      const jid = (await call(request, "admDiagStart", { record_file_id: files.find((f) => f.stage === st)!.id, check: true })).job_id;
      let job: J = {};
      await expect.poll(async () => { job = (await call(request, "admJobGet", { job_id: jid })).job; return job.status; }, { timeout: SLOW, message: at }).toMatch(/done|failed/);
      expect([job.status, job.result?.total], at).toEqual(["done", WANT[st]]);
      const did = S.did[x.k][st] = job.result.diagnosis_id;
      await Promise.all([OW, ED, VW].map(async (who) => {
        for (const mode of ["parent", "teacher"]) {
          const r = await call(request, "admReport", { diagnosis_id: did, mode }, who);
          expect([r.diagnosis.stage, r.report.scores.currentTotal], `${at} ${mode} ${who}`).toEqual([st, WANT[st]]);
          expect("no_terms" in r.diagnosis, `${at} ${mode}: 빠진 학기는 두 보기 모두에 보냄`).toBe(true);
        }
        const adm = await call(request, "admReport", { diagnosis_id: did, mode: "admin" }, who).then(() => "열림", (e: Error) => e.message);
        expect(adm, `${at} 관리자용은 없앰 ${who}`).toContain("관리자용 진단 결과표는 없앴습니다");
        const b = await call(request, "admSciBasis", { student_id: S.sid[x.k], diagnosis_id: did }, who).then((r) => [r.basis.stage, r.basis.total, r.basis.cards.length, (r.basis.cards as J[]).filter((c) => "score" in c).length]);
        expect(b, `${at} 점수 근거의 점수는 관리만 ${who}`).toEqual([st, WANT[st], 30, who === OW ? 30 : 0]);
      }));
    }
  }
});

for (const x of KIDS) {
  test(`화면 — ${x.k}: 진단 이력에 학기 넷이 따로 남고, 점수 근거 '채점 결과 고르기'에서 각각 골라 봄 · 결과표 2종`, async ({ page }) => {
    test.setTimeout(240_000);
    await openAs(page, OW, rec(S.sid[x.k]), SLOW);
    await expect(hist(page)).toHaveCount(4, { timeout: SLOW });
    for (const [i, st] of [...STAGES].reverse().entries()) {
      await expect(hist(page).nth(i)).toContainText(TERM[st]);
      await expect(hist(page).nth(i)).toContainText(`${WANT[st]}점`);
    }
    await shot(page, `${x.k}_이력`);
    await hist(page).first().getByRole("link", { name: "결과표 보기" }).click();
    const rep = page.getByRole("dialog", { name: "진단 결과표" });
    for (const m of ["학부모용", "선생님용"]) {
      await rep.getByRole("tab", { name: m }).click();
      await expect(rep.getByRole("tab", { name: m })).toHaveAttribute("aria-selected", "true");
      await expect(rep.locator(".dg-ring .c b").first(), m).toHaveText(String(WANT.ALL), { timeout: SLOW });
    }
    await rep.getByRole("tab", { name: "점수 근거" }).click();
    const basis = page.getByRole("dialog", { name: "점수 근거" }), pick = basis.getByLabel("채점 결과 고르기");
    await expect(pick.locator("option")).toHaveCount(4, { timeout: SLOW });
    for (const st of STAGES) {
      await pick.selectOption(String(S.did[x.k][st]));
      await expect(basis.getByLabel("진단 요약")).toContainText(`반영 학기 ${TERM[st]}`, { timeout: SLOW });
      await expect(basis.getByLabel("진단 요약")).toContainText(String(WANT[st]));
      await expect(basis.locator(".bs-card")).toHaveCount(30);
    }
    if (x.k === "과학고만") await shot(page, "점수근거_고르기");
  });
}

test("면접 › 생기부 기반: 영재학교용은 2-2까지 · 과학고용은 3-1까지 생기부로 만들어짐(지원학교가 미정이면 과학고용)", async ({ page, request }) => {
  test.setTimeout(300_000);
  await openAs(page, OW, "/#/weiz/interview", SLOW);
  for (const x of KIDS) {
    for (const [ko, st] of [["영재학교용", "C"], ["과학고용", "ALL"]] as [string, Stage][]) {
      if (ko === "영재학교용" ? !x.gifted : x.gifted && !x.sci) continue;
      await request.delete(AI_CALLS);
      await page.goto(`/#/weiz/interview/${S.sid[x.k]}/${S.tid[x.k]}`);
      await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /생기부로 만든/ }).click({ timeout: SLOW });
      const tab = page.getByRole("tablist", { name: "질문을 쓸 학교" }).getByRole("tab", { name: new RegExp(ko) });
      if (x.gifted && x.sci) await tab.click();
      await expect(tab, `${x.k}: 처음 고른 기준`).toHaveAttribute("aria-selected", "true", { timeout: SLOW });
      await page.getByRole("button", { name: "질문 만들기", exact: true }).click();
      await page.getByRole("dialog").getByRole("button", { name: "만들기" }).click();
      await expect(page.getByLabel("질문 목록").getByRole("button").first(), `${x.k} ${ko}`).toBeVisible({ timeout: SLOW });
      const iq = ((await (await request.get(AI_CALLS)).json()) as { kind: string; text: string }[]).filter((c) => c.kind === "IQ");
      expect(iq.length, `${x.k} ${ko}`).toBe(1);
      expect(iq[0].text, `${x.k} ${ko}: 읽은 생기부`).toContain(`가상글 ${TERM[st]}`);
    }
  }
});

test("빠진 학기(진단 뒤): 3-1 성적이 없는 3-1까지 진단 → 이력 · 요약 · 점수 근거 · 선생님용 · 학부모용에 모두 알림", async ({ page }) => {
  test.setTimeout(240_000);
  const sid = S.sid["과학고만"];
  // 손으로 만든 자료(HAND)는 수학 · 과학이 한 과목씩 비어 있어(한 과목만 없어도 알림) 세 학기를 다 채운 것에서 3-1 만 뺀다
  const full = { ...(JSON.parse(JSON.stringify(HAND)) as J), mathGrades: ["2-1 수학 A", "2-2 수학 A", "3-1 수학 A"], sciGrades: ["2-1 과학 A", "2-2 과학 A", "3-1 과학 A"] };
  const no31 = { ...full } as J;
  for (const k of ["mathGrades", "sciGrades"]) no31[k] = (no31[k] as string[]).filter((t) => !t.includes("3-1"));
  no31.allGrades = ((no31.allGrades ?? []) as J[]).filter((g) => g.term !== "3-1");
  expect([missingTermsOf(full, "ALL"), missingTermsOf(no31, "ALL")]).toEqual([[], ["3-1"]]);
  const s = { ...scoreByStage(no31, "ALL", DEFAULT_SCORING), gate: gateByStage(no31, "ALL") };
  sql(`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, extracted_json, model, created_by, created_by_role)
       select '${sid}', max(id), 'ALL', ${s.currentTotal}, '${s.gate.status}', ${js(s)}, ${js(no31)}, 'test-model', '${OW}', 'owner' from admission.record_files where student_id = '${sid}' and stage = 'ALL'`);
  await openAs(page, OW, rec(sid), SLOW);
  await expect(hist(page).first()).toContainText("3-1 성적 없음", { timeout: SLOW });
  await expect(page.getByLabel("성적 누락 안내").first()).toContainText("3-1 수학·과학 성적이 생기부에 없어");
  await shot(page, "빠진학기_이력");
  await hist(page).first().getByRole("link", { name: "결과표 보기" }).click();
  const rep = page.getByRole("dialog", { name: "진단 결과표" });
  await expect(rep.locator(".dg-ring .c b").first()).toHaveText(String(s.currentTotal), { timeout: SLOW });
  await expect(rep.getByLabel("성적 누락 안내"), "학부모용 첫 쪽").toContainText("3-1 수학·과학 성적이 생기부에 없어 그 학기를 만점으로 셈한 점수입니다");
  for (const m of ["선생님용"]) {
    await rep.getByRole("tab", { name: m }).click();
    await expect(rep.getByLabel("성적 누락 안내"), m).toHaveText("3-1 수학·과학 성적이 생기부 파일에 없어 그 학기는 만점으로 셈했습니다", { timeout: SLOW });
  }
  await shot(page, "빠진학기_선생님용");
  await rep.getByRole("tab", { name: "점수 근거" }).click();
  await expect(page.getByRole("dialog", { name: "점수 근거" }).getByLabel("성적 누락 안내")).toContainText("3-1", { timeout: SLOW });
  await shot(page, "빠진학기_점수근거");
});

test("성적이 한 과목도 없는 진단: 결과 요약 · 결과표 두 가지 · 점수 근거 · 목록(칸 · 빠른 거름) · 학생 화면이 '성적 없음' — '지금 가능 · 전 과목 A' 아님", async ({ page }) => {
  test.setTimeout(240_000);
  const x = KIDS[3], sid = S.sid[x.k], none = { ...(JSON.parse(JSON.stringify(HAND)) as J), mathGrades: [], sciGrades: [], allGrades: [] };
  const s = { ...scoreByStage(none, "C", DEFAULT_SCORING), gate: gateByStage(none, "C") };
  expect([s.gate.status, s.gate.counted], "셈과 저장 값은 원본 그대로").toEqual(["pass", 0]);
  sql(`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, extracted_json, model, created_by, created_by_role)
       select '${sid}', max(id), 'C', ${s.currentTotal}, 'pass', ${js(s)}, ${js(none)}, 'test-model', '${OW}', 'owner' from admission.record_files where student_id = '${sid}'`);
  const no = /지금 가능|전 과목 A\)|안정적/;
  await openAs(page, OW, rec(sid), SLOW);
  await expect(hist(page).first(), "진단 이력").toContainText("성적 없음", { timeout: SLOW });
  const sum = page.locator("[aria-label='결과 요약']");
  await expect(sum).toContainText("내신으로 지원할 수 있는지 판단하지 않았습니다");
  await expect(sum).toContainText("반영 과목 0개");
  await expect(sum).not.toContainText(no);
  await shot(page, "성적없음_요약");
  await hist(page).first().getByRole("link", { name: "결과표 보기" }).click();
  const rep = page.getByRole("dialog", { name: "진단 결과표" });
  for (const m of ["학부모용", "선생님용"]) {
    await rep.getByRole("tab", { name: m }).click();
    await expect(rep.locator(".dg-gate b.t").first(), m).toHaveText("성적 없음", { timeout: SLOW });
    await expect(rep.locator(".dg-gate").first(), m).not.toContainText(no);
    if (m === "학부모용") await shot(page, "성적없음_결과표");
  }
  await rep.getByRole("tab", { name: "점수 근거" }).click();
  await expect(page.getByRole("dialog", { name: "점수 근거" })).toContainText("내신으로 지원할 수 있는지 판단하지 않았습니다", { timeout: SLOW });
  await page.goto("/#/weiz/record");
  const row = page.locator(".content tbody tr").filter({ hasText: x.name });
  await expect(row).toContainText("성적 없음", { timeout: SLOW });
  await page.getByRole("button", { name: /^성적 없음/ }).click();
  // 앞 시험의 한 명도 과목 성취도 표가 비어 있어(수학·과학 글만 있음) 같이 나온다
  await expect(page.locator(".content tbody tr").filter({ hasNotText: "성적 없음" })).toHaveCount(0);
  await expect(row).toHaveCount(1);
  await shot(page, "성적없음_목록");
  await page.goto(`/#/weiz/students/${sid}/record`);
  await expect(page.locator("main.main")).toContainText("성적 없음", { timeout: SLOW });
});

test("빠진 학기(시작 전): 고른 학기보다 PDF 의 학기가 모자라면 묻고 — 다시 고르기 · 그대로 진행 — 다시 올린 학기는 이력에 따로 남음", async ({ page, browser }) => {
  test.setTimeout(300_000);
  // 글자가 든 진짜 PDF(2학년까지)
  const mk = await browser.newPage();
  await mk.setContent("<p>[1학년] 가상 교과 글</p><p>[2학년] (1학기)수학: 가상 (2학기)수학: 가상</p>");
  const sid = S.sid["나중에 입시 등록"], name = KIDS[4].name;
  const buffer = Buffer.concat([await mk.pdf(), Buffer.from(`\n% ${name} 가상표중`)]); // 가짜 AI 는 PDF 의 글자를 그대로 돌려준다 → 이름 확인을 지나게 학생 이름을 끝에 붙임
  await mk.close();
  await openAs(page, OW, rec(sid), SLOW);
  const n = await histN(page);
  await page.getByRole("button", { name: "생기부 다시 올리기" }).click();
  const up = page.getByRole("dialog", { name: `${name} 생기부 다시 올리기` }), askBox = page.getByRole("dialog", { name: "반영 학기 확인" });
  await up.locator("input[type=file]").setInputFiles({ name: "가상표 다시.pdf", mimeType: "application/pdf", buffer });
  await up.getByLabel("반영 학기").selectOption("ALL");
  await up.getByRole("button", { name: "올리고 진단하기" }).click();
  await expect(askBox).toContainText("3-1 내용이 보이지 않습니다", { timeout: SLOW });
  await shot(page, "시작전_확인");
  await askBox.getByRole("button", { name: "반영 학기 다시 고르기" }).click();
  await expect(askBox).toHaveCount(0);
  await expect(up.getByLabel("반영 학기"), "올리기 창이 그대로 남아 학기만 바꾸면 됨").toBeEnabled();
  await up.getByLabel("반영 학기").selectOption("C");
  await up.getByRole("button", { name: "올리고 진단하기" }).click();
  await expect(up).toHaveCount(0, { timeout: SLOW });
  await expect(askBox, "2-2까지는 모자라지 않음").toHaveCount(0);
  await expect(hist(page), "다시 올린 진단이 따로 남음").toHaveCount(n + 1, { timeout: 90_000 });
  await expect(hist(page).first()).toContainText("중2 2학기까지");

  // 이미 올려 둔 파일: 서버가 읽은 글을 보고 알림 → 다시 고르기 = 다시 올리기 창 · 그대로 진행 = 진단
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text, parsed_at, uploaded_by) values ('${sid}', 'ALL', '${sid}/mx_short.pdf', '가상표 모자람.pdf', '[1학년] 가상 [2학년] 가상 ' || (select name || ' ' || school_name from people.students where id = '${sid}'), now(), '${OW}')`);
  await page.reload();
  const line = page.getByLabel("올린 생기부").locator("tbody tr").filter({ hasText: "가상표 모자람.pdf" });
  await line.getByRole("button", { name: "진단", exact: true }).click({ timeout: SLOW });
  await expect(askBox).toContainText("3-1 내용이 보이지 않습니다", { timeout: SLOW });
  await askBox.getByRole("button", { name: "반영 학기 다시 고르기" }).click();
  await expect(up).toBeVisible();
  await up.getByRole("button", { name: "닫기" }).click();
  await expect(hist(page)).toHaveCount(n + 1);
  await line.getByRole("button", { name: "진단", exact: true }).click();
  await askBox.getByRole("button", { name: "없는 학기는 만점으로 치고 진단하기" }).click();
  await expect(hist(page), "막지 않음").toHaveCount(n + 2, { timeout: 90_000 });
  await expect(hist(page).first()).toContainText("중3 1학기까지");
});
