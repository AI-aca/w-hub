// 내신 · 기출 분석 68동작의 '다른 센터' 칸을 재는 가상 자료와 요청 모양(항목 171 서버 권한 표 — tests/server/perm_table_test.ts 가 씀).
//   tests/server/naesin_access_test.ts 의 같은 부분(요청 모양 SPECS · 준비 자료 · 가상 AI 분석 · 섞임 표지 · DB 지문)을 그대로 옮겨 왔다(그 시험은 고치지 않음).
//   그 시험과 다른 점: 계정은 부르는 쪽(perm_table_test)이 만든다. 여기서는 원장 열쇠로 자료만 만든다.
//   DB 지문은 원본보다 넓다: 입시 · AI · 수업 · 일정 스키마(admission · ai · class · calendar)도 본다(묶음 2~4 의 다른 센터 칸, 검사를 좁히지 않고 넓힘).
// deno-lint-ignore-file no-explicit-any
import { deepStrictEqual } from "node:assert";
type J = Record<string, any>;
type R = { status: number; json: J };
export interface World { W: (who: string, action: string, b?: J, ws?: string) => Promise<R>; sql: any; C: Record<string, number>; store: { files: Map<string, Uint8Array> }; ws?: string; ows?: string }

// ws = 잴 작업공간(이 센터 C.A · 다른 센터 C.B 가 있는 곳), ows = 다른 작업공간(C.Y). 원본 시험은 작업공간 A 만 — 묶음 9(작업공간 B)에서 바꿔 부름
export function naesinWorld({ W, sql, C, store, ws = "weiz", ows = "yonsei" }: World) {
  const ok200 = (r: R, m = "") => { deepStrictEqual(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
  const Y = 2026;
  const MARK = ["접근소라중", "가상표가", "접근표메모", "접근표총평", "접근표문항", "접근표노트", "접근표코드"];
  const S: J = {}; // 만든 자료 번호
  const key = (o: J = {}) => ({ school_id: S.school, school_year: Y, subject: "수학", grade: 2, semester: 1, period: "중간", ...o });
  
  /** 동작 하나: 필요한 단계, 범위(center = 이 센터 자료 · ws = 작업공간 공통 선택 목록 · none = 센터 자료 없음), 요청 모양(부를 때 만듦) */
  interface Spec { name: string; need: "viewer" | "editor" | "admin"; scope: "center" | "ws" | "none"; body: () => J | Promise<J>; ctl?: string; retired?: boolean }
  const latest = async (action: string, id: number) => ((ok200(await W("owner", action, { id }))).rows as J[])[0].id as number;
  const SPECS: Spec[] = [
    { name: "naesinBoot", need: "viewer", scope: "none", body: () => ({ area: "scores_naesin" }) },
    { name: "naesinPick", need: "viewer", scope: "center", body: () => ({ area: "scores_naesin", center_id: C.A, school_year: Y, subject: "수학" }) },
    { name: "naesinExamList", need: "viewer", scope: "center", body: () => ({ center_id: C.A, school_year: Y }) },
    { name: "naesinExamGet", need: "viewer", scope: "center", body: () => ({ id: S.exam }) },
    { name: "naesinQuery", need: "viewer", scope: "center", body: () => ({ center_id: C.A, subject: "수학", school_year: Y }) },
    { name: "naesinRev", need: "viewer", scope: "center", body: () => ({ id: S.exam }) },
    { name: "naesinChanged", need: "viewer", scope: "center", body: () => ({ id: S.exam, since: new Date(Date.now() - 600000).toISOString() }) },
    { name: "naesinPing", need: "viewer", scope: "center", body: () => ({ id: S.exam }) },
    { name: "naesinLog", need: "viewer", scope: "center", body: () => ({ id: S.exam }) },
    { name: "naesinExamEnsure", need: "editor", scope: "center", body: () => ({ center_id: C.A, school_year: Y, semester: 2, period: "기말", subject: "수학" }) },
    { name: "naesinStudents", need: "editor", scope: "center", body: () => ({ id: S.exam, q: "가상" }) },
    { name: "naesinStudentAdd", need: "editor", scope: "center", body: () => ({ center_id: C.A, school_year: Y, school_id: S.school, grade_at: "중2", name: "가상표나" }) },
    { name: "naesinRowAdd", need: "editor", scope: "center", body: () => ({ id: S.exam, school_id: S.school, grade_at: "중2", student_id: S.student }) },
    { name: "naesinCell", need: "editor", scope: "center", body: async () => ({ id: S.exam, attempt_id: S.row, field: "memo", value: "통제메모", from: (await rowNow()).memo }) },
    { name: "naesinPaste", need: "editor", scope: "center", body: async () => ({ id: S.exam, cells: [{ attempt_id: S.row, field: "rank_grade", value: "2", from: (await rowNow()).rank_grade }] }) },
    { name: "naesinUndo", need: "editor", scope: "center", body: async () => ({ id: S.exam, log_id: await latest("naesinLog", S.exam) }) },
    { name: "naesinRowDelete", need: "editor", scope: "center", body: () => ({ id: S.exam, attempt_id: S.row }) },
    { name: "naesinRowRestore", need: "editor", scope: "center", body: () => ({ id: S.exam, attempt_id: S.row }) },
    { name: "naesinSubjectSave", need: "admin", scope: "center", body: () => ({ center_id: C.A, name: "접근표과목", layout: "basic" }) },
    { name: "naesinSubjectMove", need: "admin", scope: "center", body: () => ({ center_id: C.A, id: S.subject, dir: "down" }) },
    { name: "anaList", need: "viewer", scope: "center", body: () => ({ center_id: C.A, school_year: Y, subject: "수학" }) },
    { name: "anaGet", need: "viewer", scope: "center", body: () => key() },
    { name: "anaSheet", need: "viewer", scope: "center", body: () => key() },
    { name: "anaStamp", need: "viewer", scope: "center", body: () => key() },
    { name: "anaScores", need: "viewer", scope: "center", body: () => key() },
    { name: "anaLog", need: "viewer", scope: "center", body: () => ({ id: S.paper }) },
    { name: "anaStats", need: "viewer", scope: "center", body: () => ({ center_id: C.A, school_year: Y, subject: "수학", level: "중" }) },
    { name: "anaCodes", need: "viewer", scope: "ws", body: () => ({}) },
    { name: "anaEnsure", need: "editor", scope: "center", body: () => key({ semester: 2, period: "기말" }) },
    { name: "anaCell", need: "editor", scope: "center", body: async () => ({ id: S.paper, q_id: S.q, field: "note", value: "통제노트", from: (await qNow(S.q)).note }) },
    { name: "anaCells", need: "editor", scope: "center", body: async () => ({ id: S.paper, cells: [{ q_id: S.q, field: "qtype", value: "통제유형", from: (await qNow(S.q)).qtype }] }) },
    { name: "anaRowAdd", need: "editor", scope: "center", body: () => ({ id: S.paper, values: { no: "2", form: "객관식" } }) },
    { name: "anaRowMove", need: "editor", scope: "center", body: async () => ({ id: S.paper, q_id: S.q, dir: "down", over: (await sheetNow()).questions[1]?.id ?? S.q }) },
    { name: "anaRowDelete", need: "editor", scope: "center", body: async () => ({ id: S.paper, q_id: (await sheetNow()).questions.at(-1)?.id ?? S.q }) },
    { name: "anaUndo", need: "editor", scope: "center", body: async () => ({ id: S.paper, log_id: await latest("anaLog", S.paper) }) },
    { name: "anaUpload", need: "editor", scope: "center", body: async () => ({ id: S.paper, base: (await sheetNow()).paper.ver, comment: "통제 올린 총평" }) },
    { name: "anaSave", need: "editor", scope: "center", body: async () => ({ ...key(), base: (await sheetNow()).paper.ver, force: true, comment: "통제 저장", questions: [{ no: "1", form: "객관식", content: "통제 문항" }] }) },
    { name: "anaRestore", need: "editor", scope: "center", body: async () => ({ ...key(), base: (await sheetNow()).paper.ver }) },
    { name: "anaPushHomepage", need: "admin", scope: "center", body: () => key() },
    // 우수자 그림 보내기는 그만둔 유형(2026-12-14): 권한·센터 범위는 그대로 막고, 대조 계정은 200 대신 410 kind_retired(아무것도 보내지 않음)
    { name: "naesinPushHonors", need: "admin", scope: "center", retired: true, body: () => ({ center_id: C.A, school_year: Y, semester: 1, period: "중간", subject: "수학", school_name: "센터 전체", grade: "전체",
      caption: "", consent_checked: true, image: { mime: "image/png", data_base64: btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13)) } }) },
    { name: "naesinPushHonorsList", need: "admin", scope: "center", body: () => ({ center_id: C.A, school_year: Y, semester: 1, period: "기말", subject: "수학", cut: 90,
      groups: ["중1", "중2", "중3", "고등"], caption: "", consent_checked: true }) },
    { name: "anaSpell", need: "editor", scope: "none", body: () => ({ items: [{ id: "c", text: "가상 글 입니다" }] }) },
    { name: "anaCounts", need: "admin", scope: "center", body: () => ({ center_id: C.A }) },
    { name: "anaCenterSave", need: "admin", scope: "center", body: () => ({ center_id: C.A, display_name: "통제 표시 이름" }) },
    { name: "anaCodesSave", need: "admin", scope: "ws", body: () => ({ kind: "form", subject: "수학", level: "중", names: ["통제코드"] }), ctl: "owner" }, // 선택 목록은 작업공간 공통이라 센터 한정 관리자는 못 고침(검수 L-3) → 대조는 원장
    { name: "anaImport", need: "admin", scope: "center", body: () => ({ center_id: C.A, subject: "수학", groups: [{ school: "접근소라중", year: Y, grade: 2, semester: 2, term: "중간", questions: [{ no: "1", form: "객관식" }] }] }) },
    { name: "anaDelete", need: "admin", scope: "center", body: async () => ({ ...key(), base: (await sheetNow()).paper.ver }) },
    // 시험지로 AI 분석(항목 150): 상태마다 미리 만든 가상 분석(준비의 aiRun)으로 부른다
    { name: "anaAiReady", need: "viewer", scope: "none", body: () => ({}) },
    { name: "anaAiCheck", need: "editor", scope: "center", body: () => key({ grade: 3, semester: 2, period: "기말" }) },
    { name: "anaAiFigures", need: "viewer", scope: "center", body: () => key() },
    { name: "anaAiStart", need: "editor", scope: "center", body: () => ({ ...key({ grade: 3, semester: 2, period: "기말" }), files: [{ kind: "pdf", size: 10 }], pages: [{ file: 1 }], client_key: "access-start-0001" }) },
    { name: "anaAiUploaded", need: "editor", scope: "center", body: () => ({ run_id: S.runUp }) },
    { name: "anaAiGet", need: "viewer", scope: "center", body: () => ({ run_id: S.runReview }) },
    { name: "anaAiImage", need: "viewer", scope: "center", body: () => ({ run_id: S.runReview, page_key: "f1p1", which: "image" }) },
    { name: "anaAiRotate", need: "editor", scope: "center", body: () => ({ run_id: S.runRotate, step: "sign" }) },
    { name: "anaAiMeta", need: "editor", scope: "center", body: () => ({ run_id: S.runMeta, choice: "sheet" }) },
    { name: "anaAiRedo", need: "editor", scope: "center", body: () => ({ run_id: S.runRedo, what: "orient" }) },
    { name: "anaAiCancel", need: "editor", scope: "center", body: () => ({ run_id: S.runCancel }) },
    { name: "anaAiDraft", need: "editor", scope: "center", body: async () => ({ run_id: S.runReview, draft_ver: await draftVer(S.runReview), questions: [{ no: "1", content: "통제 초안" }], comment: "", author: "" }) },
    // 원문 고치기는 창을 연 때의 고친 때(base)를 보낸다(검수 Rv286 ③) — 지금 값
    { name: "anaAiPageEdit", need: "editor", scope: "center", body: async () => ({ run_id: S.runReview, page_key: "f1p1", transcript: { note: "통제 원문" },
      base: (await sql`select coalesce(edited_at::text, '') as ea from exam_analysis.ai_pages where run_id = ${S.runReview} and page_key = 'f1p1'`)[0].ea }) },
    { name: "anaAiPageEdits", need: "viewer", scope: "center", body: () => ({ run_id: S.runReview, page_key: "f1p1" }) },
    { name: "anaAiHwpx", need: "viewer", scope: "center", body: () => ({ run_id: S.runReview }) },
    // AI 대상 과목·단원 설명(0037)은 작업공간 공통이라 센터 한정 관리자는 못 고침 → 대조는 원장
    { name: "anaAiSubjectsSave", need: "admin", scope: "ws", body: () => ({ subjects: ["수학", "과학"] }), ctl: "owner" },
    { name: "anaUnitNotes", need: "viewer", scope: "none", body: () => ({ subject: "수학", level: "중" }) },
    // 단원은 두 작업공간 선택 목록에 준비에서 넣어 둠(다른 작업공간 관리자가 자기 작업공간에 저장하는 열린 호출도 같은 단원 이름)
    { name: "anaUnitNoteSave", need: "admin", scope: "ws", ctl: "owner", body: () => ({ subject: "수학", level: "중", name: "[중2] 통제 단원", note: "통제 설명" }) },
    { name: "anaAiConfirm", need: "editor", scope: "center", body: async () => ({ run_id: S.runConfirm, draft_ver: await draftVer(S.runConfirm) }) },
    { name: "anaAiPrompts", need: "admin", scope: "ws", body: () => ({}) },
    // 지시문은 작업공간 공통이라 센터 한정 관리자는 못 고침 → 대조는 원장. base 0 = 처음 넣는 지시문(작업공간 A 에는 이 키가 없음)
    { name: "anaAiPromptSave", need: "admin", scope: "ws", body: () => ({ key: "analyze_english", content: "통제 지시문", base: 0 }), ctl: "owner" },
  ];
  const draftVer = async (id: number) => (await sql`select draft_ver from exam_analysis.ai_runs where id = ${id}`)[0].draft_ver as number;
  const rowNow = async () => (ok200(await W("owner", "naesinExamGet", { id: S.exam })).rows as J[]).find((r) => r.id === S.row)!;
  const sheetNow = async () => ok200(await W("owner", "anaSheet", key()));
  const qNow = async (id: number) => ((await sheetNow()).questions as J[]).find((q) => q.id === id)!;
  const leaks = (r: R) => { const s = JSON.stringify(r.json); return MARK.filter((m) => s.includes(m)).concat(JSON.stringify(r.json.centers ?? []).includes(`"id":${C.A},`) ? ["이 센터 번호"] : []); };
  async function snapshot(): Promise<string> {
    const tabs = await sql`select table_schema as s, table_name as t from information_schema.tables
                           where table_type = 'BASE TABLE' and (table_schema in ('assess', 'exam_analysis', 'org', 'people', 'admission', 'ai', 'class', 'calendar') or (table_schema = 'core' and table_name not in ('sessions', 'users')))
                           order by 1, 2`;
    const out: string[] = [];
    for (const { s, t } of tabs) {
      const [{ h }] = await sql.unsafe(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from "${s}"."${t}" x`);
      out.push(`${s}.${t}=${h}`);
    }
    return out.join("\n");
  }
  /** 시험지로 AI 분석 대조용 가상 분석(상태마다 하나, 열쇠는 서로 다르게): 검수(초안·원문·쪽 그림)·확정·회전·미스매칭(학년도)·취소·다시(방향)·올림 확인 */
  async function aiRuns() {
    await sql`insert into core.settings (key, value) values ('gemini_key', '"access-test-key"'::jsonb), ('gemini_model', '"access-test-model"'::jsonb)
      on conflict (key) do update set value = excluded.value`;
    for (const k of ["common", "orient", "read", "analyze_basic", "summary"]) {
      await sql`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values (${ws}, 'exam_analysis', ${k}, 1, '가상 지시문', 'owner@test.kr')`;
    }
    const draft = { questions: [{ no: "1", form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: "통제 문항", note: "" }], comment: "", author: "" };
    const all = ["school", "year", "grade", "semester", "period", "subject"];
    const meta = { mismatch: true, blocked: false, unknown: [], fields: Object.fromEntries(all.map((f) => [f, f === "year" ? { state: "mismatch", cur: Y, sheet: Y + 1, text: "" } : { state: "match", cur: "", sheet: null, text: "" }])) };
    const mk = async (grade: number, semester: number, period: string, status: string, o: { draft?: boolean; meta?: boolean; page?: string } = {}) => {
      const [r] = await sql`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, draft, draft_ver, meta_check, created_by)
        values (${ws}, ${S.school}, ${Y}, '수학', ${grade}, ${semester}, ${period}, '{}'::jsonb, ${status}, ${o.draft ? sql.json(draft) : null}, ${o.draft ? 1 : 0},
                ${o.meta ? sql.json(meta) : null}, 'owner@test.kr') returning id::int as id`;
      const src = `${ws}/${r.id}/src/1.pdf`, th = `${ws}/${r.id}/page/1_t.jpg`, im = `${ws}/${r.id}/page/1.jpg`;
      const [f] = await sql`insert into exam_analysis.ai_files (run_id, seq, kind, storage_bucket, storage_path) values (${r.id}, 1, 'pdf', 'exam-papers', ${src}) returning id`;
      await sql`insert into exam_analysis.ai_pages (run_id, file_id, seq, page_key, thumb_path, image_path, status) values (${r.id}, ${f.id}, 1, 'f1p1', ${th}, ${im}, ${o.page ?? "pending"})`;
      store.files.set(`exam-papers/${src}`, new TextEncoder().encode("%PDF-1.4 가상"));
      for (const p of [th, im]) store.files.set(`exam-papers/${p}`, new Uint8Array([0xff, 0xd8, 0xff, 0x00]));
      return r.id as number;
    };
    S.runReview = await mk(1, 1, "중간", "review", { draft: true, page: "read" });
    S.runConfirm = await mk(1, 1, "기말", "review", { draft: true, page: "read" });
    S.runRotate = await mk(1, 2, "중간", "rotate", { page: "oriented" });
    S.runMeta = await mk(1, 2, "기말", "meta", { meta: true, page: "read" });
    S.runCancel = await mk(3, 1, "중간", "review", { draft: true, page: "read" });
    S.runRedo = await mk(3, 1, "기말", "orienting");
    S.runUp = await mk(3, 2, "중간", "uploading");
  }
  /** 이 센터(센터 1)의 가상 자료 — naesin_access_test.ts 준비의 자료 부분과 같음 */
  async function setup() {
    ok200(await W("owner", "naesinSubjectSave", { center_id: C.A, name: "수학", layout: "basic" }));
    ok200(await W("owner", "naesinSubjectSave", { center_id: C.B, name: "수학", layout: "basic" }));
    ok200(await W("owner", "naesinSubjectSave", { center_id: C.Y, name: "수학", layout: "basic" }, ows));
    for (const [w, c, n] of [[ws, C.A, "접근소라중"], [ws, C.B, "접근다래중"], [ows, C.Y, "접근별빛중"]] as [string, number, string][]) {
      const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values (${w}, ${c}, ${n}, '중', 1) returning id::int as id`;
      if (c === C.A) S.school = s.id;
    }
    S.subject = (ok200(await W("owner", "naesinBoot", {})).subjects as J[]).find((s) => s.center_id === C.A && s.name === "수학")!.id;
    S.student = ok200(await W("owner", "naesinStudentAdd", { center_id: C.A, school_year: Y, school_id: S.school, grade_at: "중2", name: "가상표가" })).student.id;
    S.exam = ok200(await W("owner", "naesinExamEnsure", { center_id: C.A, school_year: Y, semester: 1, period: "중간", subject: "수학" })).id;
    ok200(await W("owner", "naesinRowAdd", { id: S.exam, school_id: S.school, grade_at: "중2", student_id: S.student, score: "88" }));
    S.row = (ok200(await W("owner", "naesinExamGet", { id: S.exam })).rows as J[])[0].id;
    ok200(await W("owner", "naesinCell", { id: S.exam, attempt_id: S.row, field: "memo", value: "접근표메모", from: "" }));
    ok200(await W("owner", "anaSave", { ...key(), base: 0, comment: "접근표총평", questions: [{ no: "1", form: "객관식", content: "접근표문항" }] }));
    const sh = await sheetNow();
    S.paper = sh.paper.id; S.q = sh.questions[0].id;
    ok200(await W("owner", "anaCell", { id: S.paper, q_id: S.q, field: "note", value: "접근표노트", from: "" }));
    ok200(await W("owner", "anaCodesSave", { kind: "form", subject: "수학", level: "중", names: ["접근표코드"] }));
    for (const w of ["weiz", "yonsei"]) await sql`insert into exam_analysis.codes (workspace_id, kind, subject, level, name, sort) values (${w}, 'unit', '수학', '중', '[중2] 통제 단원', 99)`;
    Deno.env.set("WHUB_HOMEPAGE_CENTER_MAP", JSON.stringify({ [String(C.A)]: "songdo" }));
    // 우수자 명단 보내기 대조용: 1학기 기말에 90점 이상 한 줄(다른 동작이 쓰지 않는 시험)
    S.examHon = ok200(await W("owner", "naesinExamEnsure", { center_id: C.A, school_year: Y, semester: 1, period: "기말", subject: "수학" })).id;
    ok200(await W("owner", "naesinRowAdd", { id: S.examHon, school_id: S.school, grade_at: "중2", student_id: S.student, score: "95" }));
    await aiRuns();
  }
  return { SPECS, setup, leaks, snapshot, S };
}
