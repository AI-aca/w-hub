// 화면 점검 도구(tools/live-check/ui.mjs)의 순수 부분 시험(검수 K7 PR #79) — 요청 막기 규칙(decide·learn·decideRequest)·기록 합치기·학년도·
// 기록에 PC 경로 없음·직접 실행 판단. 브라우저 안 동작(가리기·fetch 감싸기·Node 경로 막기)은 tests/e2e/live_check_ui.spec.ts.
// live_check_test.ts 가 이 파일을 불러 CI 에서 함께 돈다. 자료는 모두 지어낸 것.
import { deepStrictEqual, ok, throws } from "node:assert";
import * as L from "../../tools/live-check/ui_lib.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const RUN = "T9", PFX = `${L.PREFIX}${RUN}-`, YEAR = 2099;
const cfg = (extra: Record<string, unknown> = {}) => ({ prefix: PFX, year: YEAR, read: L.READ, reuse: "", ...extra });
const MINE = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
const ownWith = () => { const o = L.emptyOwn([MINE]); o.tracks.push("7"); o.files.push("70"); o.diags.push("700"); o.jobs.push("job-mine"); o.uploads.push(`${MINE}/B_1.pdf`); o.puts.push("http://s.test/put?token=mine"); return o; };
const allowed = (a: string, b: Record<string, unknown>, own = ownWith(), c = cfg()) => L.decide(a, b, own, c) === "";

Deno.test("화면 점검 요청 막기: 읽기는 보내고 모르는 동작·남의 대상은 막는다(검수 K7 높음 4)", async (t) => {
  await t.step("읽기 목록은 누구 것이든 보냄 · 목록 밖 동작은 이름이 '읽기'처럼 보여도 막음", () => {
    for (const a of ["me", "studentList", "admList", "admStudent", "admEssayGet", "admSciSettings", "naesinExamGet"]) ok(allowed(a, { student_id: OTHER }), a);
    for (const a of ["naesinPing", "anaStamp", "admExJobGet", "admRecordUrl", "admRecordText", "logout", "userSave", "admPromptSave", "admEssayLock", "admIqReset", "mockCreate", "없는동작"]) {
      ok(!allowed(a, { student_id: MINE, track_id: "7" }), `${a} 는 막아야 함`);
    }
    ok(!allowed("", {}), "이름 없음");
  });
  await t.step("끝나지 않은 남의 작업을 이어 가는 요청(작업 확인이 단계를 돌림)은 막고, 내 작업만 보냄", () => {
    ok(!allowed("admJobGet", { job_id: "job-other" }));
    ok(allowed("admJobGet", { job_id: "job-mine" }));
    ok(!allowed("admEssayAiJob", { track_id: "8", job_id: "job-mine" }), "남의 입시 등록");
    ok(!allowed("admIqAiJob", { track_id: "7", job_id: "job-other" }), "남의 작업");
    ok(allowed("admIqAiJob", { track_id: 7, job_id: "job-mine" }), "숫자 번호도 같은 것으로");
    ok(!allowed("admDiagStart", { record_file_id: 71 }));
    ok(allowed("admDiagStart", { record_file_id: 70 }));
  });
  await t.step("학생 만들기·고치기: 이름이 이번 점검 머리로 시작하는 새 학생, 내 학생 고치기만", () => {
    ok(allowed("studentSave", { name: `${PFX}1` }));
    ok(!allowed("studentSave", { name: "Kim Minsu" }), "영문 실제 이름");
    ok(!allowed("studentSave", { name: `${L.PREFIX}다른번호-1` }), "다른 점검 번호");
    ok(!allowed("studentSave", { name: PFX }), "머리만");
    ok(!allowed("studentSave", { id: OTHER, name: `${PFX}1` }), "남의 학생을 가상 이름으로 고치기");
    ok(allowed("studentSave", { id: MINE, name: `${PFX}1` }));
  });
  await t.step("여러 명 등록: 모든 줄이 가상 이름 · 이미 있는 남의 학생으로 붙이기 막음 · 입시 등록은 점검 학년도만", () => {
    ok(allowed("studentBulkSave", { rows: [{ name: `${PFX}b1` }, { name: `${PFX}b2` }], sci: true, school_year: YEAR }));
    ok(!allowed("studentBulkSave", { rows: [{ name: `${PFX}b1` }, { name: "홍길동" }] }), "한 줄이라도 실제 이름");
    ok(!allowed("studentBulkSave", { rows: [{ name: `${PFX}b1`, existing_id: OTHER }] }), "existing_id 가 남의 학생");
    ok(!allowed("studentBulkSave", { rows: [{ existing_id: OTHER }] }));
    ok(allowed("studentBulkSave", { rows: [{ existing_id: MINE }] }));
    ok(!allowed("studentBulkSave", { rows: [{ name: `${PFX}b1` }], sci: true, school_year: 2027 }), "실제 학년도 입시 등록");
    ok(!allowed("studentBulkSave", { rows: [] }));
    ok(!allowed("studentBulkSave", { rows: ["글자"] }));
  });
  await t.step("입시: 내 학생·내 입시 등록·내 진단·점검 학년도만", () => {
    ok(allowed("studentTrackSave", { student_id: MINE, school_year: YEAR }));
    ok(!allowed("studentTrackSave", { student_id: MINE, school_year: 2027 }));
    ok(!allowed("studentTrackSave", { student_id: OTHER, school_year: YEAR }));
    for (const a of ["admPassSave", "admEssaySave", "admEssayAi", "admIqAi", "admProfileSave"]) { ok(allowed(a, { track_id: "7" }), a); ok(!allowed(a, { track_id: "8" }), a); }
    ok(!allowed("admProfileSave", { track_id: "7", school_year: 2027 }), "입시 정보로 학년도 옮기기");
    ok(allowed("admUploadUrl", { student_id: MINE })); ok(!allowed("admUploadUrl", { student_id: OTHER }));
    ok(allowed("admRecordAdd", { student_id: MINE, path: `${MINE}/B_1.pdf` }));
    ok(!allowed("admRecordAdd", { student_id: MINE, path: `${MINE}/B_2.pdf` }), "받지 않은 위치");
    ok(allowed("admReport", { diagnosis_id: 700, mode: "admin" })); ok(!allowed("admReport", { diagnosis_id: 701 }), "남의 진단지(열람 기록이 남음)");
    ok(!allowed("admDiagGet", { diagnosis_id: 701 }));
    ok(allowed("admBackup", { school_year: YEAR })); ok(!allowed("admBackup", {}), "모든 학년도 백업"); ok(!allowed("admBackup", { school_year: 2027 }));
  });
  await t.step("요청 모양: 읽기 방법은 보냄 · PUT 은 받은 올리기 주소만 · 그 밖 방법·서버 동작이 아닌 보내기는 막음", () => {
    const own = ownWith(), c = cfg();
    eq(L.decideRequest("GET", "http://x/", null, own, c).why, "");
    eq(L.decideRequest("OPTIONS", "http://x/api", null, own, c).why, "");
    eq(L.decideRequest("PUT", "http://s.test/put?token=mine", null, own, c).why, "");
    ok(L.decideRequest("PUT", "http://s.test/put?token=other", null, own, c).why);
    ok(L.decideRequest("DELETE", "http://x/api", null, own, c).why);
    ok(L.decideRequest("PATCH", "http://x/api", "{}", own, c).why);
    ok(L.decideRequest("POST", "http://x/form", "a=1&b=2", own, c).why, "양식 보내기");
    ok(L.decideRequest("POST", "http://x/api", JSON.stringify({ action: "naesinPing", id: 1 }), own, c).why);
    eq(L.decideRequest("POST", "http://x/api", JSON.stringify({ action: "me" }), own, c), { a: "me", why: "", b: { action: "me" } });
  });
});

Deno.test("화면 점검 요청 막기: 내 것은 이 점검이 보낸 요청의 응답에서만 배운다", async (t) => {
  await t.step("새 학생·여러 명(saved 줄만)·내 학생 화면의 입시 등록·파일·진단·작업", () => {
    const own = L.emptyOwn(), c = cfg();
    L.learn("studentSave", { name: `${PFX}1` }, { ok: true, id: MINE }, own, c);
    L.learn("studentSave", { name: "남" }, { ok: true, id: OTHER }, own, c);
    L.learn("studentBulkSave", {}, { results: [{ result: "saved", id: "a" }, { result: "existing", id: "b" }, { result: "same", same: { id: "c" } }] }, own, c);
    eq(own.students, [MINE, "a"]);
    L.learn("admStudent", { student_id: OTHER }, { student: { id: OTHER }, regs: [{ id: 9 }], files: [{ id: 90 }], diagnoses: [{ id: 900 }], job_id: "j-other" }, own, c);
    eq([own.tracks, own.files, own.diags, own.jobs], [[], [], [], []], "남의 학생 화면에서는 배우지 않음");
    L.learn("admStudent", { student_id: MINE }, { student: { id: MINE }, regs: [{ id: 7 }], files: [{ id: 70 }], diagnoses: [{ id: 700 }], job_id: "j1" }, own, c);
    eq([own.tracks, own.files, own.diags, own.jobs], [["7"], ["70"], ["700"], ["j1"]]);
    L.learn("admUploadUrl", { student_id: MINE }, { ok: true, path: `${MINE}/B_1.pdf`, url: "http://s.test/p" }, own, c);
    L.learn("admRecordAdd", {}, { ok: true, record_file_id: 71, job_id: "j2" }, own, c);
    L.learn("admEssayAi", {}, { ok: true, job_id: "j3" }, own, c);
    eq([own.uploads, own.puts, own.files, own.jobs], [[`${MINE}/B_1.pdf`], ["http://s.test/p"], ["70", "71"], ["j1", "j2", "j3"]]);
  });
  await t.step("--reuse: 서버가 돌려준 이름이 이번 점검 이름일 때만 내 학생으로", () => {
    const own = L.emptyOwn();
    L.learn("studentGet", { id: OTHER }, { student: { id: OTHER, name: "Lee Real" } }, own, cfg({ reuse: OTHER }));
    eq(own.students, []);
    L.learn("studentGet", { id: MINE }, { student: { id: MINE, name: `${PFX}1` } }, own, cfg({ reuse: MINE }));
    eq(own.students, [MINE]);
  });
});

Deno.test("화면 점검 기록: 합치기·학년도·PC 경로 없음·직접 실행 판단(검수 K7 높음 2·중간 6·7·낮음 12)", async (t) => {
  await t.step("같은 점검 번호로 다시 돌려도 앞 학생·파일을 지우지 않음 · 다른 번호 파일은 멈춤", () => {
    const first = L.mergeIds(null, RUN, ["s1", "s2", "s3", "s4"], ["f1"]);
    const again = L.mergeIds(first, RUN, ["s5"], []);
    eq(again, { run_id: RUN, students: ["s1", "s2", "s3", "s4", "s5"], files: ["f1"] });
    throws(() => L.mergeIds({ run_id: "다른", students: [] }, RUN, [], []), /덮어쓰지 않음/);
    throws(() => L.mergeIds("글자", RUN, [], []));
  });
  await t.step("학년도는 2090~2100 정수만(실제 학년도 오타 막기)", () => {
    eq([2099, 2090, 2100, 2027, 2089, 2101, 2099.5, NaN].map(L.yearOk), [true, true, true, false, false, false, false, false]);
  });
  await t.step("요약표·파일 이름에 PC 폴더 경로가 없음", () => {
    eq(L.fileLabel("C:\\Users\\someone\\out\\입시_백업.xlsx"), "입시_백업.xlsx");
    eq(L.fileLabel("/home/someone/out/a.xlsx"), "a.xlsx");
    const md = L.mdReport({ run_id: RUN, web: "x.test", year: YEAR, students: [], ai_unchecked: 0, summary: { 통과: 1, 실패: 0, 막음: 1, 건너뜀: 0 },
      steps: [{ no: 1, name: "탭", result: "막음", ms: 10, note: `파일 ${L.fileLabel("C:\\Users\\someone\\b.xlsx")}`, console: [], pageerror: [], api: [], toasts: [], shots: [], blocked: ["admJobGet: 남의 작업"] }] });
    ok(!/Users|someone|[A-Z]:\\/.test(md), md);
    ok(md.includes("막음 1") && md.includes("admJobGet: 남의 작업"));
  });
  await t.step("세션 글자 지우기 · 직접 실행 판단(같은 이름 다른 파일은 아님) · 실행마다 다른 이름 조각", () => {
    eq(L.scrub("a SECRET b SECRET", "SECRET"), "a *** b ***");
    const here = new URL("../../tools/live-check/ui.mjs", import.meta.url);
    ok(L.isMain(here.href, decodeURIComponent(here.pathname.replace(/^\/([A-Za-z]:)/, "$1"))));
    ok(!L.isMain(here.href, Deno.build.os === "windows" ? "C:\\other\\ui.mjs" : "/other/ui.mjs"));
    ok(!L.isMain(here.href, undefined));
    eq(L.stampOf(new Date(2026, 11, 10, 9, 5, 7)), "261210-090507");
  });
  await t.step("자소서 글: 이번 점검 머리 포함 · 제한의 90%(AI 하한 60% 위·한도 아래) · PDF 머리", () => {
    for (const lim of [100, 500, 1500]) { const s = L.essayText(PFX, lim); eq(s.length, Math.floor(lim * 0.9)); ok(s.startsWith(PFX)); }
    eq(L.essayText(PFX, 0).length, 300);
    eq(new TextDecoder().decode(L.fakePdf("a (b) c").subarray(0, 5)), "%PDF-");
  });
});
