// 사용 안내 그림의 단계(web/src/shell/guide/content.ts 의 clip 이름마다 한 동작): 가상 자료 화면을 실제로 누른다.
//   guide.spec.ts 가 늘(CI) 끝까지 눌러 보고 — 단계의 단추가 화면에서 없어지면 실패 — GUIDE_CLIPS=1 이면 단계마다 영상으로 찍는다(npm run guide:clips).
//   단계 글의 [ ] 이름은 여기 다시 적지 않고 ui(clip) 로 글에서 꺼낸다(글과 동작이 따로 고쳐지지 않게, 검수 Rv164 ⑤). 글의 이름을 하나라도 안 쓰면 시험이 실패한다.
//   자료는 모두 가상: 학생 이름·시험 이름·센터·작업공간 이름(시험 DB 에서만 가명으로 바꿈). 실서버에는 아무것도 보내지 않는다.
import { execFileSync } from "node:child_process";
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { loginAs } from "./fixtures";
import { LOAD, settled } from "./guide_look";
import { clipTasks, uiNames } from "../../web/src/shell/guide/content";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { adviceOf, advicePrep } from "../../supabase/functions/api/lib/admission_advice";
import { makeExtract, rng } from "../server/wadmission/gen";
import { addPromptsSql, PROMPTS_A, PROMPTS_B } from "./ai_prompts";
import { calYear, gradeYear } from "./naesin_year";

// deno-lint-ignore no-explicit-any
type J = any;
export const WS = "weiz";
export const OWNER = { email: "owner@test.kr", name: "가상 선생" };
export const C1 = "달빛(지역)", C2 = "물빛(지역)";
/** 응시자 4명 + 아직 안 넣은 2명(창·학생 넣기 단계에서 넣음) */
export const NAMES = ["한별", "새솔", "온유", "다온", "시우", "하람"];
export const S: { e1: number; e2: number; cA: number; cB: number; tA1: number; tA2: number; sess: number[]; wk: number[]; kl: number[]; nc: number; sc: Record<string, number>; hb: string } = { e1: 0, e2: 0, cA: 0, cB: 0, tA1: 0, tA2: 0, sess: [], wk: [], kl: [], nc: 0, sc: {}, hb: "" };
/** 학생 사용법(s-add)에서 새로 등록하는 가상 학생 */
export const NEW = "가람";
/** seed 가 만든 학생 번호(NAMES 차례)·원장 로그인 표 — 입시 그림 자료(seedAdm)를 시작 화면에서 넣을 때 씀 */
const IDS: string[] = [];
let TK = "";
/** 실전특강 가상 자료 이름: 과정 셋(갑 = 학기 둘·자료 있음, 을 = 학기 둘, 병 = 학기 없음), 갑 과정의 반 둘 */
export const K = { cA: "가상 과정 갑", cB: "가상 과정 을", cC: "가상 과정 병", k1: "가상 1반", k2: "가상 2반" } as const;
/** 내신 가상 자료: 학교 셋(중 둘·고 하나), 과목 수학 하나, 2025학년도 중심. 일일보고(작업공간 B)는 2026년 3월에 줄 몇 개(지난 달 — 오늘 날짜와 상관없게) */
export const NS = { m1: "가상중", m2: "가상여중", h1: "가상고", subject: "수학", year: 2025 } as const;
export const WSB = "yonsei", DAY0 = "2026-03-10";
export const DSTU = ["가상학생01", "가상학생02", "가상학생03", "가상학생09"] as const;
/** 권한마다 보이는 일을 보려는 가상 계정(모의고사 열람·입력 + 학생 열람 + 실전특강 수업 열람 · 평가 열람·입력 + 내신 성적·기출 분석 열람·입력 + 작업공간 B 일일보고 열람·입력) */
export const USERS = { viewer: "gd-vw@test.kr", editor: "gd-ed@test.kr" } as const;
/** 관리 사용법(a-users)에서 승인하는 가상 승인 대기 계정. 이름 = 이메일(영문) — 계정 표는 이름 차례라 한글 이름이면 DB 정렬 규칙(로컬·CI)에 따라 줄 차례가 달라 화면 뼈대가 어긋났다 */
export const PEND = { email: "gd-new@test.kr", name: "gd-new@test.kr" } as const;

const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = WS): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

/** 가상 자료: 작업공간·센터 이름을 가명으로(그림에 실제 기관 이름이 찍히지 않게), 모의고사 시험 2개(1·2차), 학생 6명 중 4명 응시·점수 */
export async function seed(rq: APIRequestContext): Promise<void> {
  sql(`update core.workspaces set name = case id when 'weiz' then '작업공간 A' else '작업공간 B' end`);
  sql(`update org.centers set name = '센터 ' || sort where name not in ('${C1}', '${C2}')`);
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area in ('students', 'scores_mock', 'class', 'scores_weekly', 'scores_naesin', 'analysis')`);
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WSB}' and area in ('scores_naesin', 'analysis', 'daily')`);
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(OWNER.email)}&name=${encodeURIComponent(OWNER.name)}`)).text();
  const tk = (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token as string;
  for (const [role, email] of Object.entries(USERS)) {
    const c = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
    await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: c } }); // 처음 로그인 = 계정 생김(승인 전)
    await call(rq, tk, "userSave", { email, status: "approved", memberships: [{ workspace_id: WS, area: "scores_mock", role }, { workspace_id: WS, area: "students", role },
      { workspace_id: WS, area: "class", role: "viewer" }, { workspace_id: WS, area: "scores_weekly", role },
      { workspace_id: WS, area: "scores_naesin", role }, { workspace_id: WS, area: "analysis", role }, { workspace_id: WSB, area: "daily", role }] });
  }
  const centers = (await call(rq, tk, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.name === n).id;
  const ids = IDS;
  ids.length = 0;
  TK = tk;
  for (const [i, n] of NAMES.entries()) ids.push((await call(rq, tk, "studentSave", { name: n, center_id: cid(i % 2 ? C2 : C1) })).id);
  for (const round of [1, 2]) {
    const id = (await call(rq, tk, "mockCreate", { school_year: 2028, round, title: `가상 ${round}차 모의고사` })).id as number;
    if (round === 1) S.e1 = id; else S.e2 = id;
    let g = await call(rq, tk, "mockGet", { id });
    const it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
    await call(rq, tk, "mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round, title: g.exam.title, date: `2027-0${round + 2}-14`, conv: { math: "120/40", sci: "80/30" }, memo: "",
      areas: g.exam.areas, in_mock_total: true, class_session_id: null,
      items: { math: it([["1", "대수", 10], ["2", "기하", 10], ["3", "조합", 10], ["4", "대수", 10]]), sci: it([["1", "물리", 10], ["2", "화학", 10], ["3", "물리", 10]]) },
      cutoffs: [{ name: "가상 과학고", math: 75, sci: 80, grp: null }] }); // 만점 40 · 30 을 120 · 80 눈금으로(환산 만점 200)
    g = await call(rq, tk, "mockTakerAdd", { id, student_ids: ids.slice(0, 4) });
    for (const [k, t] of g.takers.entries()) await call(rq, tk, "mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade: k % 2 ? "중1" : "중2" });
    const cells = g.takers.flatMap((t: J) => { const k = ids.indexOf(t.student_id); return [...g.items.math, ...g.items.sci].map((x: J, j: number) => ({ attempt_id: t.id, item_id: x.id, value: Math.min(10, Math.max(0, 9 - k - (j % 3) + round)), from: null })); });
    await call(rq, tk, "mockPaste", { id, cells });
  }
  await seedClass(rq, tk, ids.slice(0, 4));
  await seedNaesin(rq, tk, ids);
  await seedDaily(rq, tk);
  S.hb = ids[0];
  await seedAdmission(rq, tk, ids[0]);
}

/** 입시 가상 자료(그림 s-rep-*): 한별(NAMES[0])에 영재학교·과학고 입시 구분 + 가상 진단 하나(점수는 서버 채점 함수로 만든 가상 값, AI 부르지 않음).
 *  입시 영역은 넣을 때만 켰다가 끈다 — 다른 그림의 위 띠(입시 메뉴)가 바뀌지 않게. s-report 단계에서만 다시 켠다 */
async function seedAdmission(rq: APIRequestContext, tk: string, id: string): Promise<void> {
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area = 'admission'`);
  await call(rq, tk, "studentTrackSave", { student_id: id, school_year: 2028 });
  const ex = makeExtract(rng(117), true);
  const sc = { ...scoreByStage(ex, "B", DEFAULT_SCORING), gate: gateByStage(ex, "B") };
  const prep = advicePrep(sc, "B", ex, { clubs: ["가상탐구반"], sci_research: ["가상 빛 실험 탐구"] }, rng(7));
  const adv = adviceOf(prep, { summary: "가상 종합 의견입니다.", itemAdvice: prep.items.map((i) => ({ no: i.no, advice: "가상 보완 방법" })),
    plan: prep.plan.tasks.map((t) => ({ id: t.id, what: "", how: "가상 실행 방법" })), finalChecks: ["가상 점검"] });
  // 시각을 못 박음: 진단 시각이 단추 이름([진단 숨기기])에 들어가 그림 뼈대(prints.json)가 찍을 때마다 달라지지 않게
  const AT = "'2026-03-02 10:00:00+09'";
  const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
       values ('${id}', 'B', '${id}/2_B_guide.pdf', '[생기부] 가상 2학년 1학기까지.pdf', 1000, '가상 생기부 글자 ' || (select name || ' ' || regexp_replace(school_name, '중학교$', '중') from people.students where id = '${id}'), ${AT}, '${OWNER.email}', ${AT})`);
  sql(`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, advice_json, model, created_by, created_by_role, created_at)
       select '${id}', (select id from admission.record_files where student_id = '${id}' limit 1), 'B', ${sc.currentTotal}, '${sc.gate?.status ?? ""}', ${q(sc)},
              ${q(adv)}, 'test-model', '${OWNER.email}', 'admin', ${AT}`);
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area = 'admission'`);
}

/** 입시 네 메뉴 그림(r-*·e-*·i-*·p-*)의 가상 자료 — 입시 첫 일(r-up)의 시작 화면에서 한 번 넣는다(앞 그림들의 화면이 바뀌지 않게 seed 가 아니라 여기서).
 *  작업공간 A: 새솔(NAMES[1])을 입시 학생으로(진단 전 — [생기부 올리기] 줄) · 가상 과학고 자소서 문항 하나 · 한별 과학고 지원학교 + 학생이 쓴 자소서 글 + 자소서 기반 예상질문 둘·답 하나.
 *  작업공간 B: 시우(NAMES[4])를 입시 학생으로(모의면접 칸에 고를 학생). AI 잠금을 푸는 가짜 키·지어낸 지시문(시험 DB 만 — 실제 AI 는 부르지 않음, 단추는 가리키기만) */
export const AD = { sch: "가상과학고", gift: "가상영재학교", q: "지원 동기", tid: 0, year: 2028, fo: "", foSch: "가상외고" };
const IQ_T = (i: number) => `📝 Q${i}. [가상 대분류 - 가상 중분류 ${i}] 가상 소제목 ${i}`;
async function pcall(p: Page, action: string, body: J = {}, ws = WS): Promise<J> {
  const j = await (await p.request.post(API, { headers: { origin: WEB }, data: { action, token: TK, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
export async function seedAdm(p: Page): Promise<void> {
  sql(`update core.workspace_areas set ready = true where workspace_id in ('${WS}', '${WSB}') and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do nothing`);
  sql(addPromptsSql(WS, [...PROMPTS_A, "advice", "iq_ps", "iq_record"]));
  await pcall(p, "studentTrackSave", { student_id: IDS[1], school_year: AD.year });
  await pcall(p, "admEssaySchoolSave", { school_name: AD.sch, school_year: null, include_spaces: true, questions: [{ label: AD.q, content: "가상 문항: 지원 동기와 노력한 과정을 쓰세요.", limit_chars: 800, details: [] }] });
  AD.tid = ((await pcall(p, "admList")).rows as J[]).find((r) => r.student_id === S.hb).track_id;
  await pcall(p, "admProfileSave", { track_id: AD.tid, ver: 0, target_school: AD.sch });
  const essay = "저는 가상 실험 동아리에서 빛의 굴절을 탐구했습니다. 실험이 처음에는 잘 되지 않았지만 조건을 하나씩 바꾸며 다시 해 보았습니다. 이 경험으로 끝까지 파고드는 힘을 길렀습니다.";
  // 저장 시각을 못 박음: 학생 화면 탭 아래 한 줄('저장 3.2')이 그림 뼈대에 들어가 찍는 날마다 달라지지 않게
  sql(`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by, saved_at) values (${AD.tid}, '${AD.sch}', '${AD.q}', '${essay}', '학생', 'student-link', '2026-03-02 10:00:00+09')`);
  sql(`update admission.profiles set essay_status = '작성중' where track_id = ${AD.tid}`); // 저장한 글이 있으면 '작성중'(서버 essayStatus 와 같게) — '작성전'이면 [보기]·[첨삭하기] 칸이 '-'
  const qs = [1, 2].map((i) => ({ qNum: String(i), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i}`, subTitle: `가상 소제목 ${i}`,
    mainQuestion: `가상 면접 질문 ${i} 입니다?`, intention: `가상 출제 의도 ${i}`, tailQuestions: [`가상 꼬리 질문 ${i}`] }));
  sql(`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${AD.tid}, 'ps', '${JSON.stringify(qs)}'::jsonb, 'test-model', '${OWNER.email}')`);
  sql(`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${AD.tid}, 'ps', '${IQ_T(1)}', '가상 학생이 쓴 답입니다. 실험을 다시 설계한 까닭을 설명했습니다.')`);
  const EX_TXT = "가상 합격자 생기부 글자입니다. ".repeat(20); // 바꾼 글자가 200자보다 짧으면 추출할 수 없음
  // 합격 사례: 글자로 바꾼 가상 합격자 파일 둘(하나는 사례를 이미 뽑음 — ③에 보임, 하나는 ②에서 추출 기다림)
  sql(`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, file_size, parse_status, parsed_text, created_by, created_at) values
       ('${WS}', 'sci_final', '가상합격갑', '가상중', 'exemplars', '1700000000001_aaaaaaaaaaaa.pdf', 523456, 'done', '${EX_TXT}', '${OWNER.email}', '2026-03-02 10:00:00+09'),
       ('${WS}', 'sci_final', '가상합격을', '가상중', 'exemplars', '1700000000002_bbbbbbbbbbbb.pdf', 523456, 'done', '${EX_TXT}', '${OWNER.email}', '2026-03-02 10:00:00+09')`);
  sql(`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content, created_by)
       select '${WS}', id, 'sci_research', 'text', 'sci_final', '가상 탐구 문장으로 빛의 굴절을 실험함', '${OWNER.email}' from admission.exemplar_files where display_name = '가상합격갑'`);
  const cb = ((await pcall(p, "me")).centers as J[]).find((c) => c.workspace_id === WSB).id;
  AD.fo = (await pcall(p, "studentSave", { name: NAMES[4], center_id: cb }, WSB)).id as string;
  await pcall(p, "studentTrackSave", { student_id: AD.fo, school_year: AD.year }, WSB);
}
/** 작업공간 B 입시 그림(r-fo·e-fo·p-fo)의 가상 자료 — 첫 일(r-fo)의 시작 화면에서 한 번 넣는다(모의면접 그림 i-mock 의 고를 학생에도 보인다).
 *  시우: 지원학교 · 학생이 쓴 자소서 글 · 앞서 넣은 점수 하나(시각을 못 박음). 하람: 생기부만 올림([진단하기] 줄) · 지원학교 미정(지원 결과 그림에서 정함) */
async function seedFo(p: Page): Promise<void> {
  const AT = "'2026-03-02 10:00:00+09'";
  sql(addPromptsSql(WSB, PROMPTS_B));
  await pcall(p, "admEssaySchoolSave", { school_name: AD.foSch, school_year: null, include_spaces: true, questions: [{ label: AD.q, content: "가상 문항: 지원 동기와 노력한 과정을 쓰세요.", limit_chars: 800, details: [] }] }, WSB);
  const cb = ((await pcall(p, "me")).centers as J[]).find((c) => c.workspace_id === WSB).id;
  const up = (await pcall(p, "studentSave", { name: NAMES[5], center_id: cb }, WSB)).id as string;
  await pcall(p, "studentTrackSave", { student_id: up, school_year: AD.year }, WSB);
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
       values ('${up}', 'ALL', '${up}/guide.pdf', '[생기부] 가상 전 학기.pdf', 1000, '학교생활기록부 성명 ${NAMES[5]} ' || repeat('가상 탐구 문장. ', 40), ${AT}, '${OWNER.email}', ${AT})`);
  const tid = ((await pcall(p, "admList", {}, WSB)).rows as J[]).find((r) => r.student_id === AD.fo).track_id;
  await pcall(p, "admProfileSave", { track_id: tid, ver: 0, target_school: AD.foSch }, WSB);
  sql(`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by, saved_at) values (${tid}, '${AD.foSch}', '${AD.q}', '저는 가상 토론 동아리에서 다른 나라의 이야기를 찾아 읽었습니다. 처음에는 낱말이 어려웠지만 날마다 한 쪽씩 읽으며 뜻을 정리했습니다. 이 경험으로 끝까지 읽어 내는 힘을 길렀습니다.', '학생', 'student-link', ${AT})`);
  sql(`update admission.profiles set essay_status = '작성중' where track_id = ${tid}`); // 저장한 글이 있으면 '작성중'(서버 essayStatus 와 같게)
  await pcall(p, "admForeignSave", { student_id: AD.fo, basis: { englishGrades: { "2-1": "A", "2-2": "B" }, koreanGrades: { "2-1": "A", "2-2": "A" }, socialGrades: { "2-1": "B", "2-2": "A" }, attendance: {}, schoolViolence: "" }, report: "" }, WSB);
  sql(`update admission.diagnoses set created_at = ${AT} where student_id = '${AD.fo}'`);
}

/** 작업공간 B 의 공통 · 학생 그림(s-*-b · b-cond-b)의 가상 자료 — 첫 일(s-tabs-b)의 시작 화면에서 한 번 넣는다(앞 그림들의 화면이 바뀌지 않게 seed 가 아니라 여기서).
 *  온유 · 다온을 작업공간 B 학생으로(입시 명단에는 넣지 않음 — 뒤 입시 그림의 목록이 그대로이게) · 온유의 메모를 한 번 고침(바뀐 내역의 이전 · 바뀐 값) · 가상중 2학년 2025 1학기 중간 · 기말 수학 점수 */
const SB = { nc: 0, id: "", url: (screen: string) => `/#/${WSB}/naesin/${screen}?c=${SB.nc}&y=${NS.year}&s=${encodeURIComponent(NS.subject)}&e=${encodeURIComponent("1-기말")}` };
async function seedStuB(p: Page): Promise<void> {
  const c = SB.nc = (await pcall(p, "naesinBoot", { area: "scores_naesin" }, WSB)).centers[0].id as number, ids: string[] = [];
  for (const n of [NAMES[2], NAMES[3]]) ids.push((await pcall(p, "studentSave", { name: n, center_id: c, school_name: NS.m1 }, WSB)).id as string);
  const s = (await pcall(p, "studentGet", { id: SB.id = ids[0] }, WSB)).student as J;
  await pcall(p, "studentSave", { ...s, memo: "가상 메모: 오후에 전화" }, WSB);
  await pcall(p, "naesinSubjectSave", { center_id: c, name: NS.subject, layout: "basic" }, WSB);
  sql(`insert into org.schools (workspace_id, center_id, name, level, sort) values ('${WSB}', ${c}, '${NS.m1}', '중', 1)`);
  for (const [period, sc] of [["중간", [88, 93]], ["기말", [94, 85]]] as const) {
    const id = (await pcall(p, "naesinExamEnsure", { center_id: c, school_year: NS.year, semester: 1, period, subject: NS.subject }, WSB)).id as number;
    sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by) select ${id}, x.id::uuid, ${c}, (select id from org.schools where workspace_id = '${WSB}' and center_id = ${c} and name = '${NS.m1}'), '중2', x.score, '정상', '가상 담당', '${OWNER.email}' from (values ${ids.map((x, i) => `('${x}', ${sc[i]})`).join(", ")}) x(id, score)`);
  }
}
/** 작업공간 B 의 입시 · 온라인 진단 메뉴를 그 그림들에서만 켠다(끝에서 끔 — 앞뒤 그림의 위 띠가 그대로이게) */
const menusB = (on: boolean): void => sql(`update core.workspace_areas set ready = ${on} where workspace_id = '${WSB}' and area in ('admission', 'scores_diag')`);

/** 내신 가상 자료(그림 n-*): 첫 센터에 학교 셋 · 2024학년도 2학기 기말 + 2025학년도 1학기 중간·기말·2학기 중간 성적(응시자 넷 + 하람).
 *  시우(NAMES[4])는 넣지 않는다 — 성적 입력 단계에서 2025 1학기 기말에 새 줄로 넣는다. 기출 분석은 가상중 2학년 2025 1학기 중간 두 문항 */
async function seedNaesin(rq: APIRequestContext, tk: string, ids: string[]): Promise<void> {
  const b0 = await call(rq, tk, "naesinBoot", { area: "scores_naesin" });
  const c = S.nc = b0.centers[0].id as number;
  await call(rq, tk, "naesinSubjectSave", { center_id: c, name: NS.subject, layout: "basic" });
  // 학교 차례는 sort 로 못 박는다(서버는 level·sort·name 순 — name 차례는 DB 정렬 규칙에 따라 로컬과 CI 가 달라 그림의 화면 뼈대가 어긋남)
  sql(`insert into org.schools (workspace_id, center_id, name, level, sort) values ('${WS}', ${c}, '${NS.m1}', '중', 2), ('${WS}', ${c}, '${NS.m2}', '중', 1), ('${WS}', ${c}, '${NS.h1}', '고', 0)`);
  const b = await call(rq, tk, "naesinBoot", { area: "analysis" });
  for (const n of [NS.m1, NS.m2, NS.h1]) S.sc[n] = (b.schools as J[]).find((s) => s.name === n).id;
  // 학생(NAMES 차례) → 학교 · 2025학년도 학년(2024 는 한 학년 아래, 중1 아래면 없음)
  const who: [number, string, number][] = [[0, NS.m1, 2], [1, NS.m1, 2], [2, NS.m2, 1], [3, NS.h1, 1], [5, NS.m1, 3]];
  const exams: [number, number, string, number[]][] = [[2024, 2, "기말", [78, 84, 0, 88, 81]], [NS.year, 1, "중간", [92, 86, 95, 79, 90]],
    [NS.year, 1, "기말", [100, 88, 91, 94, 73]], [NS.year, 2, "중간", [96, 90, 85, 99, 83]]];
  const rows: string[] = [];
  for (const [y, sem, per, sc] of exams) {
    const id = (await call(rq, tk, "naesinExamEnsure", { center_id: c, school_year: y, semester: sem, period: per, subject: NS.subject })).id as number;
    for (const [k, [i, school, g]] of who.entries()) {
      const lv = school === NS.h1 ? "고" : "중", gr = g - (NS.year - y);
      if (gr < 1 || !sc[k]) continue;
      rows.push(`(${id}, '${ids[i]}', ${c}, ${S.sc[school]}, '${lv}${gr}', ${sc[k]}, '정상', '가상 담당', '${OWNER.email}')`);
    }
  }
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by) values ${rows.join(", ")}`);
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["qtype", ["계산", "추론"]], ["difficulty", ["상", "중", "하"]], ["unit", ["[중2] 수와 식 (22개정)"]]] as [string, string[]][]) {
    await call(rq, tk, "anaCodesSave", { kind, subject: NS.subject, level: "중", names });
  }
  const key = { school_id: S.sc[NS.m1], school_year: NS.year, subject: NS.subject, grade: 2, semester: 1, period: "중간" };
  const st = await call(rq, tk, "anaStamp", key);
  await call(rq, tk, "anaSave", { ...key, base: st.ver, author: "가상 선생", comment: "", questions: [
    { no: "1", form: "객관식", qtype: "계산", unit: "[중2] 수와 식 (22개정)", difficulty: "중", content: "가상 문항 1" },
    { no: "2", form: "서술형", qtype: "추론", unit: "[중2] 수와 식 (22개정)", difficulty: "상", content: "가상 문항 2" }] });
}

/** 일일보고 가상 자료(작업공간 B, 그림 d-*): 시작 기준값(2026-03-01) + 3월 두 주에 줄 몇 개. 오늘 날의 줄은 단계에서 넣는다 */
async function seedDaily(rq: APIRequestContext, tk: string): Promise<void> {
  await call(rq, tk, "dailyBaselineSave", { day: "2026-03-01", regular: 100, special: 10, separate: 5, memo: "가상 시작" }, WSB);
  const put = (day: string, values: J) => call(rq, tk, "dailyEntrySave", { day, values }, WSB);
  await put("2026-03-03", { type: "new", course: "regular", student_name: DSTU[0], amount: 300000 });
  await put(DAY0, { type: "new", course: "special", student_name: DSTU[1], amount: 150000 });
  await put(DAY0, { type: "diag", student_name: DSTU[2] });
  await put("2026-03-12", { type: "quit", course: "regular", student_name: DSTU[0], amount: 300000 });
}

/** 실전특강 가상 자료(그림 c-*·b-cond): 날짜는 모두 지난 해 — 기본 학기·기본 회차가 오늘 날짜에 따라 바뀌지 않게(갑 과정 [2차]·마지막 회차).
 *  수강생은 모의고사 응시자 넷만(학생 넣기 창의 기본 목록이 바뀌지 않게): 1반 둘·2반 둘. 회차 셋 × 수학·과학, 반 둘이 같은 회차 */
async function seedClass(rq: APIRequestContext, tk: string, stu: string[]): Promise<void> {
  const setup = (kind: string, body: J) => call(rq, tk, "classSetup", { kind, ...body });
  for (const n of [K.cA, K.cB, K.cC]) await setup("course", { name: n });
  let m = await call(rq, tk, "classMeta");
  const course = (n: string) => m.courses.find((c: J) => c.name === n).id as number;
  S.cA = course(K.cA); S.cB = course(K.cB);
  for (const c of [S.cA, S.cB]) {
    const nm = c === S.cA ? "갑" : "을";
    await setup("term", { course_id: c, name: `[1차] 가상 ${nm}`, starts_on: "2025-03-01", ends_on: "2025-06-30" });
    await setup("term", { course_id: c, name: `[2차] 가상 ${nm}`, starts_on: "2025-08-01", ends_on: "2025-12-20" });
  }
  await setup("subject", { course_id: S.cA, name: "대수", category: "수학" });
  await setup("subject", { course_id: S.cA, name: "물리", category: "과학" });
  for (const n of [K.k1, K.k2]) await setup("class", { course_id: S.cA, name: n });
  m = await call(rq, tk, "classMeta");
  S.tA1 = m.terms.find((t: J) => t.course_id === S.cA && t.name.startsWith("[1차]")).id;
  S.tA2 = m.terms.find((t: J) => t.course_id === S.cA && t.name.startsWith("[2차]")).id;
  const sub = (n: string) => m.subjects.find((x: J) => x.course_id === S.cA && x.name === n).id as number;
  const kls = [K.k1, K.k2].map((n) => m.classes.find((x: J) => x.course_id === S.cA && x.name === n).id as number);
  const math = sub("대수"), sci = sub("물리");
  await call(rq, tk, "rulesSave", { course_id: S.cA, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
    note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: { [math]: 40, [sci]: 30 } });
  for (const [i, id] of stu.entries()) {
    await call(rq, tk, "rosterAdd", { course_id: S.cA, student_ids: [id] });
    const r = (await call(rq, tk, "rosterList", { course_id: S.cA })).rows.find((x: J) => x.student_id === id);
    await call(rq, tk, "rosterSave", { course_id: S.cA, student_id: id, ver: r.ver, class_id: kls[i < 2 ? 0 : 1] });
  }
  S.sess = []; S.wk = []; S.kl = kls;
  for (const [w, d] of ["2025-08-02", "2025-08-09", "2025-08-16"].entries()) {
    for (const [subject_id, day] of [[math, d], [sci, d.replace(/\d\d$/, (x) => String(Number(x) + 1).padStart(2, "0"))]] as const) {
      const r = await call(rq, tk, "sessionSave", { term_id: S.tA2, on_date: day, start_t: "10:00", end_t: "12:00", week_label: `${w + 1}주`, mock: true,
        cells: kls.map((class_id) => ({ class_id, subject_id, staff_id: null })) });
      const sid = r.sessions.find((x: J) => x.on_date === day).id as number;
      S.sess.push(sid);
      const max = subject_id === math ? 40 : 30;
      for (const [k, class_id] of kls.entries()) {
        const mine = stu.filter((_, i) => (i < 2 ? 0 : 1) === k);
        const paste = (field: string, f: (i: number) => unknown) => call(rq, tk, "recordsPaste", { session_id: sid, class_id, field, rows: mine.map((student_id, i) => ({ student_id, value: f(i + 2 * k) })) });
        await paste("mock", (i) => max - 4 * i - w);
        await paste("test", (i) => 92 - 7 * i + 2 * w);
        await paste("hw", (i) => "ABCD"[i]);
      }
    }
    // 학기 주차(진도 수학 줄 — 주간 기록은 이 주차로 본다, 짜임 8-2): 같은 이름의 수업이 이 주차에 붙는다
    S.wk.push((await call(rq, tk, "weekSave", { term_id: S.tA2, category: "수학", label: `${w + 1}주` })).weeks.find((x: J) => x.category === "수학" && x.label === `${w + 1}주`).id as number);
    // 같은 모의 점수를 학기 모의고사로도(평가·리포트·커트라인은 학기에 이은 모의고사를 읽는다 — 실전특강 시험 = 모의고사, 총괄 결정 12-19). 회 날 = 수학 수업 날
    await seedTermMock((a, b) => call(rq, tk, a, b), { term_id: S.tA2, school_year: 2096, round: w + 1, date: d, mathMax: 100, sciMax: 120,
      rows: stu.map((student_id, g) => ({ student_id, m: (40 - 4 * g - w) * 2.5, s: (30 - 4 * g - w) * 4 })) });
  }
  await seedReport((a, b) => call(rq, tk, a, b), S.tA2);
}

/** 보이는 마우스(영상에 찍히게): 화살표가 마우스를 따라다니고 누르면 동그라미가 퍼진다. 창(맨 위 층)이 열려도 그 위에 보이게 popover 로 다시 올린다 */
export const CURSOR = `(() => {
  const put = () => {
    if (document.getElementById("gd-cursor")) return;
    const c = document.createElement("div");
    c.id = "gd-cursor"; c.setAttribute("popover", "manual"); c.setAttribute("aria-hidden", "true");
    c.style.cssText = "position:fixed;inset:auto;left:0;top:0;margin:0;padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;width:26px;height:26px;transform:translate(-100px,-100px)";
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 26 26"><path d="M3 2l17 10-7.5 1.6L9 21z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><i style="position:absolute;left:-13px;top:-13px;width:26px;height:26px;border-radius:50%;border:3px solid #f2b632;opacity:0"></i>';
    document.body.appendChild(c);
    // 찍을 때만: 자료를 새로 받는 동안 앞 화면이 옅어지는 것을 끔(중간에 옅은 장면이 그림에 남지 않게) · 시험용 주소 대신 사이트 주소 꼴
    const st = document.createElement("style"); st.textContent = "main.main[data-net=load]>*{opacity:1!important}"; document.head.appendChild(st);
    const addr = () => { for (const e of document.querySelectorAll("[data-testid=diag-exam-url], dialog[open] .note")) for (const n of e.childNodes) if (n.nodeType === 3 && n.nodeValue.includes(location.origin)) n.nodeValue = n.nodeValue.replaceAll(location.origin, "https://w-hub.example"); };
    new MutationObserver(addr).observe(document.body, { childList: true, subtree: true, characterData: true });
    // 찍을 때만: AI 분석 상태를 묻는 간격(3초)을 줄임 — PC 가 느려 한 번을 놓치면 기다리는 장면이 3초 늘어 크기 한도 를 넘었다
    const st0 = window.setTimeout; window.setTimeout = (f, ms, ...a) => st0(f, ms === 3000 ? 500 : ms, ...a);
    const raise = () => { try { if (c.matches(":popover-open")) c.hidePopover(); c.showPopover(); } catch {} };
    raise();
    new MutationObserver(raise).observe(document.body, { childList: true });
    addEventListener("mousemove", (e) => { c.style.transform = "translate(" + e.clientX + "px," + e.clientY + "px)"; }, true);
    addEventListener("mousedown", () => { c.querySelector("i").animate([{ opacity: 1, transform: "scale(.4)" }, { opacity: 0, transform: "scale(1.6)" }], { duration: 450 }); }, true);
  };
  if (document.body) put(); else addEventListener("DOMContentLoaded", put);
})();`;

const TEXT = new Map(clipTasks().flatMap((t) => t.steps.flatMap((s) => (s.clip ? [[s.clip, s.text] as const] : []))));
/** 그 단계 글의 n 번째 [ ] 이름('N' 은 수 자리 → num). 쓴 것을 적어 두어 안 쓴 이름이 있으면 시험이 잡는다 */
const used = new Map<string, Set<number>>();
/** 위 띠 로고 칸의 올리기 전 그림 주소(a-set-2 가 적고 a-set-3 이 견줌 — 작업공간 A 는 로고가 없으면 기본 그림, 항목 117) */
let topMark = "";
export function ui(clip: string, n = 0, num?: number): string {
  const name = uiNames(TEXT.get(clip) ?? "")[n];
  if (!name) throw new Error(`${clip}: 글에 ${n + 1}번째 [ ] 이름이 없음`);
  used.set(clip, (used.get(clip) ?? new Set()).add(n));
  return num === undefined ? name : name.replace(/\bN\b|N(?=명)/, String(num));
}
/** 글의 [ ] 이름 가운데 동작이 쓰지 않은 것(단계별) */
export const unusedUi = (): string[] => [...TEXT].flatMap(([clip, text]) => uiNames(text).flatMap((nm, i) => (used.get(clip)?.has(i) ? [] : [`${clip}: [${nm}]`])));

let pace = 1; // 찍을 때 1(사람 눈에 보이는 빠르기), 시험만 돌릴 때 0(기다리지 않음)
export const setPace = (p: number) => { pace = p; };
const rest = (page: Page, ms: number) => (pace ? page.waitForTimeout(ms) : Promise.resolve());
const at: { x: number; y: number } = { x: 640, y: 400 };
/** 마우스를 그 칸 가운데로 천천히 옮긴다(없으면 실패 — 단계의 단추가 화면에서 사라짐) */
async function point(page: Page, el: Locator): Promise<void> {
  await expect(el, "사용 안내 단계의 화면 요소").toBeVisible(LOAD);
  // 찾은 뒤 화면이 그 단추를 새로 그리면(조건 줄 자리 맞춤 등) 붙잡은 요소가 떨어진다 — 같은 이름으로 다시 찾아 잰다(CI d-view-2)
  //   재기 직전에 떨어져도(boundingBox 가 null — 로컬 d-view-2) 같은 이름으로 다시 찾아 잰다. 세 번 모두 없으면 실패
  let b: { x: number; y: number; width: number; height: number } | null = null;
  for (let i = 0; ; i++) {
    try { await el.scrollIntoViewIfNeeded({ timeout: 5_000 }); b = await el.boundingBox(); if (b) break; } catch (e) { if (!String(e).includes("not attached")) throw e; }
    if (i >= 2) throw new Error("사용 안내 단계의 화면 요소가 그리는 중에 계속 바뀜(잴 수 없음)");
    await expect(el).toBeVisible(LOAD);
  }
  const x = b.x + Math.min(b.width / 2, 40), y = b.y + b.height / 2;
  await page.mouse.move(x, y, { steps: pace ? 18 : 1 });
  at.x = x; at.y = y;
  await rest(page, 250);
}
async function click(page: Page, el: Locator): Promise<void> { await point(page, el); await el.click(); await rest(page, 700); }
async function type(page: Page, el: Locator, text: string): Promise<void> { await click(page, el); await el.pressSequentially(text, { delay: pace ? 130 : 0 }); await rest(page, 500); }
async function choose(page: Page, el: Locator, value: string): Promise<void> { await point(page, el); await el.selectOption(value); await rest(page, 900); }

const top = (page: Page, name: string) => page.locator("header.top nav.menu").getByRole("link", { name, exact: true });
const side = (page: Page, name: string) => page.locator("aside.side").getByRole("link", { name, exact: true });
const dlg = (page: Page) => page.locator("dialog[open]").last();
/** 창 안 칸(label.fld = 이름 span + 칸): 고르기 칸은 이름에 보기 글이 섞여 getByLabel 로 못 찾는다 */
const fld = (page: Page, name: string) => dlg(page).locator("label.fld").filter({ has: page.getByText(name, { exact: true }) }).locator("select, input, textarea").first();
/** 본문(.main)의 이름표 칸 — 고르기 칸을 감싼 이름표는 접근 이름에 고른 값이 붙어("학년 중2") getByLabel exact 로 못 찾는다 */
const mfld = (page: Page, name: string) => page.locator(".main label").filter({ has: page.getByText(name, { exact: true }) }).locator("select, input").first();
/** 서버에서 다 받을 때까지(본문 aria-busy — 받는 동안 위 조건 줄이 다시 그려져 누르려던 단추가 바뀜, CI 에서 d-view-2 가 걸림) */
const idle = (page: Page) => expect(page.locator("main.main[aria-busy=true]")).toHaveCount(0, { timeout: 15_000 });
/** 실전특강 왼쪽 위 칸(과정·학기) */
const mtop = (page: Page) => page.locator("aside.side .s1.mtop");
/** 학생 넣기 창: 기본 목록(영재학교·과학고·실전특강)에 없는 가상 학생은 이름으로 찾아 고른다 */
async function findPick(p: Page, name: string, clip?: string): Promise<void> {
  await type(p, dlg(p).getByLabel(clip ? ui(clip, 0) : "이름 검색", { exact: true }), name);
  await click(p, dlg(p).getByRole("button", { name: clip ? ui(clip, 1) : "검색", exact: true }));
  await click(p, dlg(p).locator("label.item", { hasText: name }).locator("input"));
}
const mockUrl = (id: number, screen: string, q = "") => `/#/${WS}/mock/${id}/${screen}${q}`;
/** 화면 머리의 조건 줄 */
const hcond = (page: Page) => page.locator(".head .cond");
/** 학생 화면 위 탭(이름 아래 지금 상태 한 줄이 붙어 이름이 길다 — 앞 글자로) */
const stuTab = (page: Page, name: string) => page.locator(".head .tabs a").filter({ hasText: new RegExp(`^\\s*${name}`) });
/** 내신 한 화면을 가상 자료 조건(첫 센터 · 2025학년도 · 수학 · 시험)으로 */
const naesinUrl = (screen: string, e: string) => `/#/${WS}/naesin/${screen}?c=${S.nc}&y=${NS.year}&s=${encodeURIComponent(NS.subject)}&e=${encodeURIComponent(e)}`;

/** 입시 목록 표에서 그 학생 줄 */
const stuRow = (page: Page, name: string) => page.locator(".content table tbody tr").filter({ has: page.getByText(name, { exact: true }) });
/** 표 위 빠른 거름 칩(이름 뒤에 학생 수가 붙음) */
const chip = (page: Page, name: string) => page.locator("main.main").getByRole("button", { name: new RegExp(`^${name}\\s*\\d+$`) }).first();
/** 예상질문 종류 탭(자소서 기반 2개 · 생기부 기반 미생성 — 이름 뒤에 개수가 붙음) */
const kindBtn = (page: Page, name: string) => page.locator("main.main").getByRole("tab", { name: new RegExp(`^${name}`) }).first();
/** 파일 고르기 단추 → 고르는 창 대신 가상 PDF(글자 몇 개, 실제 생기부 아님)를 넣는다 */
async function pickPdf(page: Page, btn: Locator, name: string): Promise<void> {
  await point(page, btn);
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), btn.click()]);
  await fc.setFiles({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 가상 ${NAMES.join(" ")} ${NS.m1} ${NS.m2} ${NS.h1}`) }); // 학생 이름 · 학교가 없으면 서버가 확인 필요로 멈춤
  await rest(page, 900);
}
/** 글 칸에서 문장을 끌어 고른 것처럼(고른 범위 + select 알림 — 화면이 [색·메모 달기]를 띄움) */
async function selectIn(page: Page, ta: Locator, quote: string): Promise<void> {
  await point(page, ta);
  await ta.evaluate((el: HTMLTextAreaElement, q: string) => {
    const i = el.value.indexOf(q);
    el.focus(); el.setSelectionRange(i, i + q.length);
    el.dispatchEvent(new Event("select", { bubbles: true }));
  }, quote);
  await rest(page, 900);
}
/** 날짜·시각 칸(글자를 하나씩 치면 칸마다 자리가 달라 fill 로) */
async function fillIn(page: Page, el: Locator, v: string): Promise<void> { await click(page, el); await el.fill(v); await rest(page, 600); }
/** 복사 단추: 브라우저 클립보드 대신 적어 둔다(시험 브라우저 권한과 상관없이 — 적은 링크는 e-lk-2 가 연다) */
const noClipboard = (page: Page) => page.evaluate(() => { navigator.clipboard.writeText = async (t: string) => { (window as unknown as { __copied: string }).__copied = t; }; });

/** 다시 로그인(다른 계정으로): 로그인 표를 지우고 로그인 화면에서 그 계정으로 */
async function relog(p: Page, who: { email: string; name: string }, url: string): Promise<void> {
  await p.evaluate(() => localStorage.clear());
  await p.goto("/"); await p.reload();
  await loginAs(p, who.email, who.name);
  await go(p, url);
}
/** 관리 설정 로고: 작업공간 A 의 위 띠 자리 */
const logoSlot = (p: Page) => p.locator(`.brand-ws[data-ws="${WS}"] .brand-slot[data-slot="top"]`);
/** 뜻 없는 모양 PNG(가로 5:1 줄무늬, 실제 로고 아님) */
const LOGO = (() => {
  const w = 400, h = 80;
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set((x >> 5) % 2 ? [40, 120, 200, 255] : [230, 180, 40, 255], y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
})();

/** 온라인 진단 가상 자료(작업공간 B, 진단 첫 일 d-paper 의 시작 화면에서 — 앞 일의 위 띠가 바뀌지 않게 여기서 영역을 켠다).
 *  시험지 '가상 진단 A'(문항 넷: 객관형 · 정답 둘 · 주관형 · 서술형) + 제출한 응시 둘(로그인 없는 응시 동작 — 서술형 빈 점수가 남음).
 *  AI 키는 지운다: 서술형을 AI 가 매기지 않아 채점 그림이 찍을 때마다 같게(입시 그림 r-up 이 넣은 키 — 뒤 일 b-cond 는 AI 를 쓰지 않음) */
export const DG = { pid: 0, q: [] as number[], code: "", taker: "가상응시생" };
let dgKey = 0;
const dgCk = () => `guide${Date.now()}k${dgKey++}abc`;
async function dgSeed(p: Page): Promise<void> {
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WSB}' and area in ('bank', 'scores_diag')`);
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model')`);
  DG.pid = (await pcall(p, "bankPaperSave", { client_key: dgCk(), values: { name: "가상 진단 A", classification: "A", target_grade: "중2", time_limit_min: 40 } }, WSB)).id;
  DG.q = [];
  for (const v of [
    { section: "Listening", qtype: "객관형", difficulty: "중", score: 2, title_html: "가상 듣기 질문", choices: ["가상 하나", "가상 둘", "가상 셋"], answer: "2" },
    { section: "Grammar", qtype: "객관형", difficulty: "하", score: 1, title_html: "가상 문법 질문", choices: ["가상 가", "가상 나", "가상 다", "가상 라"], answer: "1,3" },
    { section: "Reading", qtype: "주관형", difficulty: "상", score: 3, title_html: "가상 독해 질문", answer: "apple, (red) car", model_answer: "가상 모범답안" },
    { section: "Writing", qtype: "주관형", difficulty: "최상", score: 4, title_html: "가상 작문 질문", answer: "", model_answer: "가상 작문 모범" },
  ]) {
    const r = await pcall(p, "bankQuestionSave", { paper_id: DG.pid, client_key: dgCk(), values: v }, WSB);
    DG.q.push((r.questions as J[]).find((x) => !DG.q.includes(x.id)).id);
  }
  const q = DG.q;
  for (const [name, cls, ans] of [["가상학생가", "가상A반", { [q[0]]: "2", [q[1]]: "1,3", [q[2]]: "apple", [q[3]]: "가상 작문 답" }], ["가상학생나", "가상B반", { [q[0]]: "1", [q[2]]: "red car" }]] as const) {
    const c = await pcall(p, "diagSessionIssue", { client_key: dgCk(), paper_id: DG.pid, taker_name: name, grade: "중2", class_name: cls }, WSB);
    const ex = async (action: string, body: J) => (await (await p.request.post(API, { headers: { origin: WEB }, data: { action, ...body } })).json()) as J;
    const s = await ex("diagStart", { code: c.code, name });
    if (!s.session) throw new Error(`diagStart: ${JSON.stringify(s)}`);
    const r = await ex("diagSubmit", { session: s.session, answers: ans });
    if (r.ok === false) throw new Error(`diagSubmit: ${r.error}`);
  }
}
const dgUrl = (scr: string) => `/#/${WSB}/diag/${scr}?p=${DG.pid}`;
/** 고르는 칸을 보기 글자로 고른다(값이 서버 번호·해마다 다른 칸) */
async function chooseLabel(page: Page, el: Locator, label: string): Promise<void> { await point(page, el); await el.selectOption({ label }); await rest(page, 900); }

/** 뜻 없는 가상 스캔 시험지 PDF 두 쪽(A4): 위 굵은 띠 + 회색 글 줄(실제 시험지 아님). 둘째 쪽은 양면 스캔처럼 거꾸로 — 가짜 AI 가 180° 돌리자고 한다 */
const EXAM_PDF = (() => {
  const lines: string[] = ["0.25 g 40 772 515 34 re f", "0.55 g"];
  for (let i = 0, y = 730; y > 90; i++, y -= 18) if (i % 7 !== 6) lines.push(`${i % 7 === 0 ? 40 : 58} ${y} ${300 + ((i * 53) % 190)} 7 re f`);
  const up = lines.join(" "), down = `-1 0 0 -1 595 842 cm ${up}`;
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>"];
  for (const body of [up, down]) objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${objs.length + 2} 0 R >>`, `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
})();
/** 시험지 사진·PDF 올려 분석 준비(n-ai, 시험 DB 만): 가짜 키·가짜 AI 표지 지시문(작업공간 A 시험지 분석 — tests/local/fake_ai.ts) · 난이도·형태 선택 목록은 seedNaesin 의 것
 *  (가짜 AI 셋째 문항 난이도 '특상'만 목록 밖). 시험지 정보는 가상여중 2025 2학년 1학기 중간 수학 · 둘째 쪽 180° · 쪽마다 가상 원문.
 *  가짜 저장소는 시험 서버가 켜진 동안 파일을 기억한다(DB 를 되돌려도) — 분석 번호를 띄워 앞 실행의 파일 위치와 겹치지 않게(naesin_ai.spec 과 같음) */
function aiPrep(): void {
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do nothing`);
  sql(`select setval(pg_get_serial_sequence('exam_analysis.ai_runs', 'id'), ${1000 + Math.floor(Math.random() * 1_000_000)})`);
  const meta = JSON.stringify({ school: { text: NS.m2 }, year: { text: `${NS.year}학년도`, value: NS.year }, grade: { text: "2학년", value: 2 }, semester: { text: "1학기", value: 1 },
    period: { text: "1학기 중간고사", value: "중간" }, subject: { text: NS.subject, value: NS.subject } });
  const pages = { "#1": { questions: [
    { number: "1", blocks: [{ type: "text", text: "가상 일차함수 그래프에 대한 설명으로 옳지 않은 것은?" }, { type: "choices", labels: ["①", "②", "③"], items: ["가상 1", "가상 2", "가상 3"] }] },
    { number: "2", blocks: [{ type: "text", text: "가상 풀이 과정을 차례대로 늘어놓은 것은?" }, { type: "choices", labels: ["①", "②", "③"], items: ["㉠-㉡-㉢", "㉡-㉠-㉢", "㉢-㉡-㉠"] }] }] },
  "#2": { questions: [{ number: "서답형 1", blocks: [{ type: "text", text: "가상 확률을 구하는 과정을 서술하시오." }] }] } };
  const P: [string, string][] = [["common", "가상 공통 지시문"], ["orient", `<<EX_ORIENT>>{"#2":180}<<END>>`], ["read", `<<EX_READ>>${meta}<<END>> <<EX_PAGES>>${JSON.stringify(pages)}<<END>>`],
    ["analyze_basic", "<<EX_ANALYZE>>"], ["summary", "<<EX_SUMMARY>>"]];
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ${P.map(([k, c]) => `('${WS}', 'exam_analysis', '${k}', 1, '${c.replace(/'/g, "''")}', '${OWNER.email}')`).join(", ")}`);
}
/** 창의 [시험지 그림 고르기] → 고르는 창 대신 가상 스캔 PDF → 작은 그림 두 장이 다 그려질 때까지 */
async function pickExam(p: Page, name: string): Promise<void> {
  const d = dlg(p), btn = d.getByRole("button", { name, exact: true });
  await point(p, btn);
  const [fc] = await Promise.all([p.waitForEvent("filechooser"), btn.click()]);
  await fc.setFiles({ name: "가상 시험지.pdf", mimeType: "application/pdf", buffer: EXAM_PDF });
  await expect(d.getByRole("list", { name: "올릴 쪽" }).locator("li")).toHaveCount(2, LOAD);
  await expect(d.getByTestId("ai-render")).toHaveCount(0, LOAD);
  await rest(p, 900);
}
/** 쪽 방향 확인 카드: 둘째 쪽은 180°(가짜 AI) → [이 방향으로 읽기] */
async function rotRead(p: Page, name: string): Promise<void> {
  const rot = p.getByRole("region", { name: "쪽 방향 확인" });
  await expect(rot).toBeVisible({ timeout: Math.max(60_000, LOAD.timeout) });
  await expect(rot.getByLabel("2쪽 돌릴 각도")).toHaveValue("180", LOAD);
  await expect(rot.getByRole("img", { name: "2쪽" })).toBeVisible(LOAD);
  await click(p, rot.getByRole("button", { name, exact: true }));
}
/** 원문 보기·고치기 창을 열어 첫 쪽 원문을 보고 닫는다 */
async function peekText(p: Page, root: Locator, name: string): Promise<void> {
  await click(p, root.getByRole("button", { name, exact: true }));
  const tx = p.getByRole("dialog", { name: "시험지 원문 보기·고치기" });
  await expect(tx.getByRole("img", { name: "1쪽 그림" })).toBeVisible(LOAD);
  await point(p, tx.getByLabel("1번 문항 1번째 글", { exact: true })); await rest(p, 900);
  await click(p, tx.getByRole("button", { name: "닫기" }).first());
  await expect(tx).toHaveCount(0);
}

/** 내신 AI 일 뒷정리(다음 일의 시작에서 — 그림·화면 뼈대 밖): 한글 변환 분석은 취소 · AI 키는 내신 AI 일에서만 — 뒤 일(일일보고·홈·관리·학생)의 화면이 키 없을 때 찍은 그대로이게(입시 첫 일 r-up 이 다시 넣음) */
async function aiDone(p: Page): Promise<void> {
  const c = await pcall(p, "anaAiCheck", { school_id: S.sc[NS.m2], school_year: NS.year, subject: NS.subject, grade: 2, semester: 1, period: "중간", mode: "hwpx" });
  if (c.open_run) await pcall(p, "anaAiCancel", { run_id: c.open_run.id });
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model')`);
}

/** 오늘 일별 보고 첫 줄을 다른 분이 고친 것처럼 서버로 바로 저장(지금 보이는 화면은 아직 옛 값) */
async function otherSaves(p: Page, values: J): Promise<void> {
  const day = await p.locator(".head .cond").getByLabel("날짜", { exact: true }).inputValue();
  const r = (await pcall(p, "dailyDay", { day }, WSB)).rows[0] as J;
  await pcall(p, "dailyEntrySave", { id: r.id, ver: r.ver, values }, WSB);
}
/** 같은 학생 확인(a-merge) 가상 기록: 같은 시험에 성적이 따로인 두 이름(네 건) · 학교를 옮긴 한 이름. 앞 그림(홈 할 일·내신 표)이 그대로이게 이 일의 시작에서 넣고, 끝나면 mergeDone 이 치운다 */
const MG = "guide-merge";
function mergeSeed(): void {
  const c = S.nc, y = gradeYear - 3; // 세 해 전 시험: 해를 박아 두면 3월에 학년이 하나씩 올라 [고3]이 [졸업]으로 바뀐다(2027-03 시계로 확인)
  sql(`insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
         values ('${WS}', 'naesin', ${y}, ${c}, 1, '중간', '${NS.subject}', '${MG}:1'), ('${WS}', 'naesin', ${y}, ${c}, 2, '중간', '${NS.subject}', '${MG}:2');
       insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
         select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', '${MG}:' || v.i
           from (values (1, '가온', 1, '중1', '${NS.m1}'), (2, '가온', 1, '중2', '${NS.m1}'), (3, '나래', 1, '중1', '${NS.m2}'), (4, '나래', 1, '중3', '${NS.m2}'),
                        (5, '카이', 1, '중1', '${NS.m1}'), (6, '카이', 2, '중1', '${NS.m2}')) v(i, n, e, g, sc)
           join assess.assessments a on a.legacy_ref = '${MG}:' || v.e join org.schools s on s.workspace_id = '${WS}' and s.name = v.sc;
       insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
         select '${WS}', 'naesin', 'grp:${WS}|${c}|' || v.n || '|0|' || v.g, jsonb_build_object('kind', v.k, 'rows', 1), '{}', '${MG}'
           from (values ('가온', ${y}, 'q_multi'), ('가온', ${y - 1}, 'q_multi'), ('나래', ${y}, 'q_multi'), ('나래', ${y - 2}, 'q_multi'), ('카이', ${y}, 'q_a1')) v(n, g, k)`);
}
/** a-merge 가 넣은 것만 치운다(되돌린 뒤라 기록은 학생과 이어져 있지 않다) */
const mergeDone = () => sql(`delete from assess.attempts where legacy_ref like '${MG}:%'; delete from assess.assessments where legacy_ref like '${MG}:%'; delete from people.merge_queue where reason = '${MG}'`);

/** pre = 그 단계를 찍기 시작하기 전에 할 일(쪽을 새로 여는 것처럼 화면이 비는 동안) */
/** done = 그 일의 마지막 화면까지 잰 뒤에 할 정리. 영역을 닫는 것은 걸음 안이 아니라 여기서 — 재기 전에 닫으면 화면이 권한을 다시 읽다가 홈으로 나간 모습을 잰다(CI p-fo-3) */
export interface Task { id: string; prep: (page: Page) => Promise<void>; pre?: Record<string, (page: Page) => Promise<void>>; steps: Record<string, (page: Page) => Promise<void>>; done?: (page: Page) => Promise<void> }
/** 일마다 시작 화면(prep, 찍지 않음) + 단계(clip 이름 → 동작). 차례대로 돈다(앞 일이 넣은 응시자·바뀐 내역을 뒤 일이 씀) */
export const TASKS: Task[] = [
  { id: "g-menu", prep: (p) => go(p, `/#/${WS}/home`), steps: {
    "g-menu-1": (p) => click(p, top(p, ui("g-menu-1"))),
    "g-menu-2": (p) => click(p, side(p, ui("g-menu-2"))),
    "g-menu-3": async (p) => { await click(p, p.getByRole("button", { name: ui("g-menu-3") })); await click(p, p.getByRole("button", { name: "화면 목록 펼치기", exact: true })); },
  } },
  { id: "g-cond", prep: (p) => go(p, mockUrl(S.e2, "total")), steps: {
    "g-cond-1": (p) => choose(p, p.getByLabel(ui("g-cond-1"), { exact: true }), String(S.e1)),
    "g-cond-2": (p) => choose(p, p.getByLabel(ui("g-cond-2"), { exact: true }), C1),
    "g-cond-3": (p) => click(p, side(p, ui("g-cond-3"))),
  } },
  { id: "g-student", prep: async (p) => { await go(p, mockUrl(S.e2, "input")); await p.getByLabel("센터", { exact: true }).selectOption(""); }, steps: {
    "g-stu-1": (p) => click(p, top(p, ui("g-stu-1"))),
    "g-stu-2": (p) => type(p, p.getByLabel(ui("g-stu-2"), { exact: true }), NAMES[1]),
    "g-stu-3": (p) => click(p, p.locator(".main table tbody tr", { hasText: NAMES[1] }).first()),
  } },
  { id: "g-dialog", prep: (p) => go(p, mockUrl(S.e2, "input")), steps: {
    "g-dlg-1": (p) => click(p, p.getByRole("button", { name: ui("g-dlg-1") })),
    "g-dlg-2": (p) => findPick(p, NAMES[4], "g-dlg-2"),
    "g-dlg-3": async (p) => {
      await point(p, dlg(p).getByRole("button", { name: "닫기", exact: true }).last()); await p.keyboard.press("Escape"); await rest(p, 900);
      await click(p, dlg(p).getByRole("button", { name: ui("g-dlg-3"), exact: true }));
      await expect(dlg(p).getByRole("button", { name: "1명 넣기" })).toBeVisible();
    },
    "g-dlg-4": async (p) => { await click(p, dlg(p).getByRole("button", { name: ui("g-dlg-4", 0, 1) })); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); },
  } },
  { id: "m-open", prep: (p) => go(p, `/#/${WS}/home`), steps: {
    "m-open-1": (p) => click(p, top(p, ui("m-open-1"))),
    "m-open-2": (p) => choose(p, p.getByLabel(ui("m-open-2"), { exact: true }), String(S.e1)),
    "m-open-3": async (p) => { await click(p, side(p, ui("m-open-3", 0))); await click(p, p.locator(".main table tbody tr", { hasText: "가상 2차" }).getByRole("link", { name: ui("m-open-3", 1) })); }, // [열기]는 링크(a.btn — 24002468)
  } },
  { id: "m-score", prep: (p) => go(p, mockUrl(S.e2, "input")), steps: {
    "m-score-1": (p) => click(p, p.getByRole("button", { name: ui("m-score-1") })),
    "m-score-2": async (p) => { await findPick(p, NAMES[5]); await click(p, dlg(p).getByRole("button", { name: ui("m-score-2", 0, 1) })); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); },
    "m-score-3": async (p) => {
      for (const [n, v] of [["1", "8"], ["2", "7"], ["3", "10"]]) { await type(p, p.getByLabel(`${NAMES[5]} 수학 ${n}번`, { exact: true }), v); await p.keyboard.press("Tab"); await rest(p, 300); }
      await expect(p.locator(".hsave")).toContainText("저장");
    },
    "m-score-4": async (p) => {
      const cell = p.getByLabel(`${NAMES[5]} 수학 4번`, { exact: true });
      await type(p, cell, "12");
      await expect(cell.locator("xpath=..")).toHaveClass(/over/);
      await rest(p, 700);
      await cell.fill(""); await cell.pressSequentially("0", { delay: pace ? 130 : 0 }); await p.keyboard.press("Tab"); await rest(p, 900);
    },
  } },
  { id: "m-undo", prep: (p) => go(p, mockUrl(S.e2, "input")), steps: {
    "m-undo-1": (p) => click(p, p.getByRole("button", { name: ui("m-undo-1") })),
    "m-undo-2": async (p) => { const rows = dlg(p).locator("table tbody tr"); await expect(rows.first()).toBeVisible(); await point(p, rows.nth(0)); await point(p, rows.nth(1)); await rest(p, 600); },
    "m-undo-3": async (p) => { await click(p, dlg(p).locator("table tbody tr").first().getByRole("button", { name: ui("m-undo-3") })); await click(p, dlg(p).getByRole("button", { name: ui("m-undo-3"), exact: true })); },
  } },
  // 모의고사 보기 화면(종합성적·순위·성적표·추이)과 설정. 앞 일(m-undo)의 바뀐 내역 옆 창이 남지 않게 새로 불러 시작한다. 설정의 시행일·문항은 뒤 그림(학생 화면)보다 앞에서 바뀌어도 화면 뼈대(단추·칸 이름)는 같다
  { id: "m-view", prep: (p) => go(p, mockUrl(S.e2, "input"), true), steps: {
    "m-view-1": async (p) => { await click(p, side(p, ui("m-view-1"))); await expect(p.getByRole("heading", { level: 1, name: "종합성적" })).toBeVisible(LOAD); },
    "m-view-2": async (p) => { await click(p, p.getByRole("button", { name: ui("m-view-2", 0), exact: true })); await click(p, p.getByRole("button", { name: ui("m-view-2", 1), exact: true })); },
    "m-view-3": async (p) => { await click(p, side(p, ui("m-view-3", 0))); await choose(p, p.getByLabel(ui("m-view-3", 1), { exact: true }), "conv"); },
    "m-view-4": (p) => point(p, p.getByRole("button", { name: ui("m-view-4"), exact: true })),
  } },
  { id: "m-report", prep: (p) => go(p, mockUrl(S.e2, "total")), steps: {
    "m-rep-1": async (p) => { await click(p, side(p, ui("m-rep-1", 0))); const d = p.getByLabel(ui("m-rep-1", 1), { exact: true }); await click(p, d); await click(p, d); await expect(d).toBeChecked(); },
    "m-rep-2": async (p) => {
      await click(p, p.locator(".main").getByRole("button", { name: new RegExp(` 성적표 ${ui("m-rep-2", 0)}$`) }).first());
      const next = dlg(p).getByRole("button", { name: ui("m-rep-2", 1), exact: true });
      await expect(next).toBeEnabled(LOAD); await click(p, next);
    },
    "m-rep-3": async (p) => {
      await point(p, dlg(p).getByRole("button", { name: ui("m-rep-3", 0), exact: true })); await point(p, dlg(p).getByRole("button", { name: ui("m-rep-3", 1), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("m-rep-3", 2), exact: true })); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 500);
    },
    "m-rep-4": async (p) => {
      await click(p, p.locator(".main tbody input[type=checkbox]").first());
      await point(p, p.getByRole("button", { name: ui("m-rep-4", 0) })); // 고른 수가 붙음: 고른 학생 인쇄 (1명)
      await point(p, p.getByRole("button", { name: ui("m-rep-4", 1), exact: true }));
    },
  } },
  { id: "m-trend", prep: (p) => go(p, mockUrl(S.e2, "total")), steps: {
    "m-trend-1": async (p) => {
      await click(p, side(p, ui("m-trend-1", 0)));
      const sel = p.locator(".main").getByLabel(ui("m-trend-1", 1), { exact: true });
      const opt = sel.locator("option", { hasText: NAMES[0] }).first();
      await expect(opt).toBeAttached(LOAD);
      await choose(p, sel, (await opt.getAttribute("value"))!);
    },
    "m-trend-2": async (p) => { await click(p, p.getByRole("button", { name: ui("m-trend-2", 0), exact: true })); await click(p, p.getByRole("button", { name: ui("m-trend-2", 1), exact: true })); },
    "m-trend-3": (p) => point(p, hcond(p).getByLabel(ui("m-trend-3"), { exact: true })),
  } },
  { id: "m-set", prep: (p) => go(p, mockUrl(S.e2, "total")), steps: {
    "m-set-1": async (p) => { await click(p, side(p, ui("m-set-1"))); await expect(p.getByLabel("시험 이름", { exact: true })).toBeVisible(LOAD); },
    "m-set-2": async (p) => {
      const d = p.getByLabel(ui("m-set-2"), { exact: true });
      await point(p, d); await d.fill("2027-04-21"); await p.keyboard.press("Tab"); await rest(p, 900);
      await expect(p.locator(".hsave")).toContainText("저장", LOAD);
    },
    "m-set-3": async (p) => {
      await click(p, p.getByRole("button", { name: ui("m-set-3"), exact: true }).first());
      const b = p.getByLabel("수학 5번 배점", { exact: true });
      await type(p, b, "5"); await p.keyboard.press("Tab"); await rest(p, 900);
    },
    "m-set-4": async (p) => { await click(p, side(p, ui("m-set-4", 0))); await point(p, p.getByRole("button", { name: ui("m-set-4", 1), exact: true })); },
  } },
  // 실전특강(가상 과정 갑·을·병). 넓은 폭(1280)에서 과정·학기는 왼쪽 위 칸, 1024 에서는 조건 줄 맨 앞(#183)
  { id: "c-pick", prep: (p) => go(p, `/#/${WS}/home`), steps: {
    "c-pick-1": async (p) => { await click(p, top(p, ui("c-pick-1"))); await expect(mtop(p).getByLabel("과정", { exact: true })).toBeVisible(LOAD); },
    "c-pick-2": async (p) => { await choose(p, mtop(p).getByLabel(ui("c-pick-2"), { exact: true }), String(S.cB)); await expect(mtop(p).getByLabel("학기", { exact: true }).locator("option:checked")).toHaveText(/^\[2차\]/, LOAD); },
    "c-pick-3": async (p) => {
      const t = mtop(p).getByLabel(ui("c-pick-3", 0), { exact: true });
      await point(p, t); await t.selectOption({ index: 0 }); await rest(p, 900);
      await click(p, side(p, ui("c-pick-3", 1)));
      await expect(mtop(p).getByLabel("학기", { exact: true }).locator("option:checked")).toHaveText(/^\[1차\]/, LOAD);
    },
    // 영상 크기가 정해져 있어 창 폭을 바꾸지 않고 접기 단추로 보인다(좁은 폭과 같은 자리 — #183 시험이 1024·768·390 을 봄)
    "c-pick-4": async (p) => {
      await click(p, p.getByRole("button", { name: ui("c-pick-4") }));
      const c = p.locator(".head .cond");
      await point(p, c.getByLabel("과정", { exact: true })); await point(p, c.getByLabel("학기", { exact: true })); await rest(p, 500);
      await click(p, p.getByRole("button", { name: "화면 목록 펼치기", exact: true }));
      await expect(mtop(p).getByLabel("과정", { exact: true })).toBeVisible();
    },
  } },
  { id: "c-input", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/summary`), steps: {
    "c-input-1": async (p) => { await click(p, side(p, ui("c-input-1"))); await expect(p.getByLabel(`${NAMES[0]} 출결`, { exact: true })).toBeVisible(LOAD); },
    "c-input-2": async (p) => {
      const c = p.locator(".head .cond");
      await choose(p, c.getByLabel(ui("c-input-2", 0), { exact: true }), String(S.wk[1]));
      await choose(p, c.getByLabel(ui("c-input-2", 1), { exact: true }), String(S.kl[1]));
      await point(p, c.getByLabel(ui("c-input-2", 2), { exact: true })); await rest(p, 600);
      await expect(p.getByLabel(`${NAMES[3]} 출결`, { exact: true })).toBeVisible(LOAD);
    },
    "c-input-3": async (p) => {
      await choose(p, p.getByLabel(`${NAMES[3]} 출결`, { exact: true }), "지각");
      await choose(p, p.getByLabel(`${NAMES[3]} 과제`, { exact: true }), "B");
      const t = p.getByLabel(`${NAMES[3]} 노트 미흡`, { exact: true });
      await click(p, t); await t.fill(""); await t.pressSequentially("2", { delay: pace ? 130 : 0 }); await p.keyboard.press("Enter"); await rest(p, 900);
      await expect(p.locator(".head .savest")).toHaveText("저장됨", { timeout: 15_000 }); // 서버가 답한 뒤에만 저장됨(보내는 동안은 저장 중…)
    },
    "c-input-4": async (p) => {
      await click(p, p.getByRole("button", { name: ui("c-input-4"), exact: true }));
      await point(p, dlg(p).getByLabel("붙여넣을 내용", { exact: true })); await rest(p, 600);
      await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 500);
    },
  } },
  { id: "c-dash", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/summary`), steps: {
    "c-dash-1": async (p) => {
      await click(p, p.locator("aside.side").getByRole("link", { name: new RegExp(`^${ui("c-dash-1", 0)}`) })); // 이름 뒤에 처리할 수가 붙음
      await point(p, hcond(p).getByRole("tab", { name: ui("c-dash-1", 1), exact: true }));
      await chooseLabel(p, hcond(p).getByLabel(ui("c-dash-1", 2), { exact: true }), K.k2);
      await expect(p.locator(".main table.ev tbody tr")).toHaveCount(2, LOAD);
    },
    "c-dash-2": async (p) => { const th = p.locator(".main table.ev th", { hasText: new RegExp(`^${ui("c-dash-2")}`) }); await click(p, th); await click(p, th); },
    "c-dash-3": async (p) => {
      await click(p, p.locator(".main table.ev tbody tr").first().getByRole("link", { name: ui("c-dash-3", 0) }));
      const sh = p.locator("dialog.ev-sheet"); // 옆 창은 학생을 넘길 때마다 창 전체가 바뀌어 그림이 커진다(크기 한도) — 가리키며 멈추지 않고 한 번만 넘긴다
      await click(p, sh.getByRole("button", { name: ui("c-dash-3", 1) }));
    },
  } },
  // 실전특강 나머지 화면. 시간표는 갑 과정 [1차](회차 없음 — [2차] 성적·리포트가 바뀌지 않게), 나머지는 [2차]. 수강생 넣기는 시우(NAMES[4])를 가상 1반에
  { id: "c-time", prep: (p) => go(p, `/#/${WS}/class/${S.tA1}/overview`), steps: {
    "c-time-1": async (p) => {
      await click(p, side(p, ui("c-time-1", 0)));
      const b = p.getByRole("button", { name: ui("c-time-1", 1), exact: true });
      await expect(b).toBeDisabled(LOAD); await point(p, b); await point(p, p.getByTestId("batch-why"));
    },
    "c-time-2": async (p) => {
      await click(p, p.getByRole("button", { name: ui("c-time-2", 0), exact: true }));
      await choose(p, fld(p, ui("c-time-2", 1)), "6");
      for (const [n, v] of [[2, "10:00"], [3, "12:00"]] as const) { const t = fld(p, ui("c-time-2", n)); await point(p, t); await t.fill(v); await rest(p, 400); }
      await click(p, dlg(p).getByRole("button", { name: ui("c-time-2", 4), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "c-time-3": async (p) => {
      const b = p.getByRole("button", { name: ui("c-time-3", 0), exact: true });
      await expect(b).toBeEnabled(LOAD); await click(p, b);
      const d = dlg(p).locator("input[type=date]").first(); await point(p, d); await d.fill("2025-03-08"); await rest(p, 400);
      await click(p, dlg(p).getByRole("button", { name: ui("c-time-3", 1), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await point(p, p.locator(".head").getByText(ui("c-time-3", 2), { exact: true }));
      await expect(p.locator(".main table tbody tr").first()).toBeVisible(LOAD);
    },
    "c-time-4": async (p) => { await click(p, side(p, ui("c-time-4"))); await expect(p.getByRole("heading", { level: 1, name: ui("c-time-4") })).toBeVisible(LOAD); },
  } },
  { id: "c-plan", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/overview`), steps: {
    "c-plan-1": async (p) => {
      await click(p, side(p, ui("c-plan-1", 0)));
      await point(p, hcond(p).getByRole("tab", { name: ui("c-plan-1", 1), exact: true }));
      const v = hcond(p).getByLabel("보기", { exact: true }).and(p.locator("select"));
      for (const n of [3, 2]) await chooseLabel(p, v, ui("c-plan-1", n));
    },
    "c-plan-2": async (p) => {
      await click(p, p.getByRole("button", { name: ui("c-plan-2", 0), exact: true }));
      await point(p, fld(p, ui("c-plan-2", 1))); // 비워 두면 1주차(그림이 크기 한도 를 넘지 않게 글자는 치지 않음)
      await click(p, dlg(p).getByRole("button", { name: ui("c-plan-2", 2), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "c-plan-3": async (p) => {
      const t = p.locator(".main table textarea").first();
      await type(p, t, "가상 진도 1단원"); await p.keyboard.press("Tab"); await rest(p, 900);
      await expect(p.locator(".head .savest")).toHaveText("저장됨", LOAD);
    },
  } },
  { id: "c-roster", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/overview`), steps: {
    "c-ros-1": async (p) => { await click(p, side(p, ui("c-ros-1"))); await expect(p.getByLabel(`${NAMES[0]} 반`, { exact: true })).toBeVisible(LOAD); },
    "c-ros-2": async (p) => {
      await click(p, p.getByRole("button", { name: ui("c-ros-2", 0), exact: true }));
      await type(p, dlg(p).getByLabel(ui("c-ros-2", 1), { exact: true }), NAMES[4]);
      await click(p, dlg(p).getByRole("button", { name: ui("c-ros-2", 2), exact: true }));
      await expect(dlg(p).locator("label.item", { hasText: NAMES[4] })).toBeVisible(LOAD);
    },
    "c-ros-3": async (p) => {
      await click(p, dlg(p).locator("label.item", { hasText: NAMES[4] }).locator("input"));
      await click(p, dlg(p).getByRole("button", { name: ui("c-ros-3"), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "c-ros-4": async (p) => { const s = p.getByLabel(`${NAMES[4]} 반`, { exact: true }); await expect(s).toBeVisible(LOAD); await choose(p, s, K.k1); },
  } },
  { id: "c-status", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/overview`), steps: {
    "c-stat-1": async (p) => {
      await click(p, side(p, ui("c-stat-1", 0)));
      await click(p, p.locator(".head .cond").getByRole("tab", { name: ui("c-stat-1", 1), exact: true }));
      await expect(p.getByRole("link", { name: new RegExp(`^1주 ${K.k1} `) }).first()).toBeVisible(LOAD);
    },
    "c-stat-2": async (p) => {
      await click(p, p.getByRole("link", { name: new RegExp(`^2주 ${K.k2} `) }).first());
      await expect(p.locator(".head .cond").getByRole("tab", { name: ui("c-stat-2"), exact: true })).toHaveAttribute("aria-selected", "true", LOAD);
    },
    "c-stat-3": async (p) => {
      await click(p, p.locator(".head .cond").getByRole("tab", { name: ui("c-stat-3"), exact: true })); await idle(p);
      await expect(p.locator("table.wk")).toBeVisible(LOAD);
    },
  } },
  { id: "c-sheet", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/overview`), steps: {
    "c-sht-1": async (p) => {
      await click(p, top(p, ui("c-sht-1", 0)));
      await click(p, side(p, ui("c-sht-1", 1)));
      await expect(p.getByRole("table", { name: "종합성적", exact: true })).toBeVisible(LOAD);
    },
    "c-sht-2": async (p) => {
      await point(p, hcond(p).getByLabel(ui("c-sht-2"), { exact: true }));
      await chooseLabel(p, hcond(p).getByLabel("반(지금 반 기준)", { exact: true }), K.k1); await idle(p);
    },
    "c-sht-3": async (p) => {
      await click(p, side(p, ui("c-sht-3", 0)));
      await click(p, p.locator(".main tr[data-stu]").first().getByText(ui("c-sht-3", 1), { exact: true }));
      await point(p, dlg(p).getByRole("button", { name: ui("c-sht-3", 2), exact: true }));
      await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 500);
    },
  } },

  { id: "c-report", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/overview`), steps: {
    "c-rep-1": async (p) => {
      await click(p, side(p, ui("c-rep-1", 0)));
      const made = p.getByRole("table", { name: "만든 리포트 목록" }).getByRole("link").first();
      await expect(made).toBeVisible(LOAD);
      await point(p, p.locator(".head").getByRole("button", { name: ui("c-rep-1", 1), exact: true }));
      await click(p, made);
      await expect(p.locator(".main button.pv-open").first()).toBeVisible(LOAD); // 계산이 끝난 뒤(계산 중에는 머리가 다시 그려짐)
      await chooseLabel(p, hcond(p).getByLabel("반", { exact: true }), K.k1); await idle(p);
    },
    "c-rep-2": async (p) => {
      await click(p, p.locator(".main button.pv-open").filter({ hasText: ui("c-rep-2", 0) }).first());
      const next = dlg(p).getByRole("button", { name: ui("c-rep-2", 1), exact: true });
      await expect(next).toBeEnabled(LOAD); await click(p, next);
    },
    "c-rep-3": async (p) => {
      await point(p, dlg(p).getByRole("button", { name: ui("c-rep-3", 0), exact: true })); await point(p, dlg(p).getByRole("button", { name: ui("c-rep-3", 1), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("c-rep-3", 2), exact: true })); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 500);
    },
    "c-rep-4": async (p) => {
      await click(p, p.locator(".main table.rp-list").getByRole("button", { name: ui("c-rep-4") }).first()); // 단추 글이 두 토막(좁으면 두 줄)이라 글이 아니라 이름으로 찾는다
      await expect(dlg(p)).toBeVisible(LOAD); await rest(p, 900);
      await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 500);
    },
    "c-rep-5": async (p) => {
      await click(p, p.locator(".main tbody input[type=checkbox]").first());
      await point(p, p.getByRole("button", { name: ui("c-rep-5", 0) })); await point(p, p.getByRole("button", { name: ui("c-rep-5", 1) }));
    },
  } },
  { id: "c-focus", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/overview`), steps: {
    "c-foc-1": async (p) => {
      await click(p, p.locator("aside.side").getByRole("link", { name: new RegExp(`^${ui("c-foc-1", 0)}`) })); // 이름 뒤에 처리할 수가 붙음
      await click(p, hcond(p).getByRole("tab", { name: ui("c-foc-1", 1), exact: true }));
      await expect(p.getByRole("button", { name: "조치 기록 쓰기", exact: true }).first()).toBeVisible(LOAD);
    },
    "c-foc-2": async (p) => {
      await click(p, p.getByRole("button", { name: ui("c-foc-2"), exact: true }).first());
      await expect(fld(p, "내용")).toBeVisible(LOAD);
    },
    "c-foc-3": async (p) => {
      const body = fld(p, ui("c-foc-3", 0)); await point(p, body); await body.fill("가상 보충"); await rest(p, 500); // 한 글자씩 치면 그림이 크기 한도 를 넘음
      await click(p, dlg(p).getByRole("button", { name: ui("c-foc-3", 1), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "c-foc-4": async (p) => {
      await chooseLabel(p, hcond(p).getByLabel(ui("c-foc-4", 0), { exact: true }), "선생님별"); await idle(p);
      await choose(p, hcond(p).getByLabel(ui("c-foc-4", 1), { exact: true }), "all"); await idle(p);
    },
  } },
  { id: "c-set", prep: (p) => go(p, `/#/${WS}/class/${S.tA2}/overview`), steps: {
    "c-set-1": async (p) => { await click(p, side(p, ui("c-set-1", 0))); await point(p, p.locator(".head").getByText(ui("c-set-1", 1), { exact: true })); },
    "c-set-2": async (p) => {
      await click(p, p.locator(".main").getByRole("button", { name: ui("c-set-2", 0), exact: true }).last());
      const nm = dlg(p).locator("input:not([type=checkbox])").first(); // 한 글자씩 치지 않고 채움(그림 길이 = 파일 크기, 크기 한도 안)
      await click(p, nm); await nm.fill("가상 3반"); await rest(p, 500);
      await click(p, dlg(p).getByRole("button", { name: ui("c-set-2", 1), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "c-set-3": async (p) => {
      await click(p, p.locator(".head").getByText(ui("c-set-3", 0), { exact: true }));
      const w = p.getByLabel("출결", { exact: true });
      await expect(w).toBeVisible(LOAD); await click(p, w); await w.fill(""); await w.pressSequentially("6", { delay: pace ? 130 : 0 }); await rest(p, 500);
      await point(p, p.locator(".head").getByRole("button", { name: ui("c-set-3", 1), exact: true }));
      await click(p, p.locator(".head").getByRole("button", { name: ui("c-set-3", 2), exact: true }));
    },
    // 학기에 따로 저장했다가 되돌려 자료를 처음과 같게 둔다
    "c-set-4": async (p) => {
      await choose(p, p.getByLabel(ui("c-set-4", 0), { exact: true }), String(S.tA2)); await idle(p);
      await expect(p.getByTestId("rules-at-why")).toContainText("이 학기만의 기준이 생깁니다", LOAD);
      await click(p, p.locator(".head").getByRole("button", { name: ui("c-set-4", 1), exact: true }));
      const back = p.locator(".main").getByRole("button", { name: ui("c-set-4", 2), exact: true });
      await expect(back).toBeVisible(LOAD); await click(p, back);
      await click(p, dlg(p).getByRole("button", { name: "되돌리기", exact: true }));
      await expect(back).toHaveCount(0, LOAD);
    },
  } },
  // 내신(작업공간 A, 가상 학교 셋 · 2025학년도). 첫 화면은 성적이 든 가장 최근 시험(2025 2학기 중간)이 저절로 골라짐
  { id: "n-input", prep: (p) => go(p, `/#/${WS}/home`), steps: {
    "n-input-1": async (p) => {
      await click(p, top(p, ui("n-input-1", 0)));
      await expect(hcond(p).getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "2학기 중간" })).toHaveAttribute("aria-pressed", "true", LOAD);
      await point(p, side(p, ui("n-input-1", 1)));
    },
    "n-input-2": async (p) => {
      await choose(p, hcond(p).getByLabel(ui("n-input-2", 0), { exact: true }), String(NS.year));
      await choose(p, hcond(p).getByLabel(ui("n-input-2", 1), { exact: true }), NS.subject); // 과목은 고르기 칸(항목 117)
      await click(p, hcond(p).getByRole("group", { name: ui("n-input-2", 2), exact: true }).getByRole("button", { name: "1학기 기말" }));
      await expect(p.getByLabel(new RegExp(` ${NAMES[0]} 점수$`))).toBeVisible(LOAD);
    },
    "n-input-3": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("n-input-3", 0), exact: true })); // 머리의 주된 단추(항목 117)
      await click(p, p.getByRole("menu", { name: "넣을 줄 수" }).getByRole("menuitem", { name: ui("n-input-3", 1), exact: true }));
      const name = p.getByLabel(ui("n-input-3", 2), { exact: true }).last();
      await type(p, name, NAMES[4]);
      await click(p, p.getByRole("listbox", { name: "명부 학생" }).getByRole("option", { name: new RegExp(`^${NAMES[4]}`) }).first());
      await expect(p.getByLabel(new RegExp(` ${NAMES[4]} 점수$`))).toBeVisible(LOAD);
    },
    "n-input-4": async (p) => {
      const cell = p.getByLabel(new RegExp(` ${NAMES[4]} 점수$`));
      await type(p, cell, "97"); await p.keyboard.press("Tab"); await rest(p, 900);
      await expect(p.locator(".head .savest")).toHaveText("저장됨", LOAD);
    },
  } },
  { id: "n-paper", prep: (p) => go(p, naesinUrl("input", "1-기말")), steps: {
    "n-paper-1": async (p) => { await click(p, side(p, ui("n-paper-1"))); await expect(p.locator(".main .card .empty")).toContainText("학교·학년·시험을 고르세요", LOAD); },
    "n-paper-2": async (p) => {
      await choose(p, hcond(p).getByLabel(ui("n-paper-2", 0), { exact: true }), String(S.sc[NS.m1]));
      await chooseLabel(p, hcond(p).getByLabel(ui("n-paper-2", 1), { exact: true }), "2학년"); // 학년은 고르기 칸(항목 117)
      await click(p, hcond(p).getByRole("group", { name: ui("n-paper-2", 2), exact: true }).getByRole("button", { name: "1학기 중간" }));
      await expect(p.getByLabel("2번째 줄 세부 내용", { exact: true })).toHaveValue("가상 문항 2", LOAD);
    },
    "n-paper-3": async (p) => {
      await click(p, p.getByRole("button", { name: ui("n-paper-3"), exact: true }));
      const no = p.getByLabel("3번째 줄 번호", { exact: true }); // 새 줄은 다음 번호가 저절로 들어 있다(또 치면 33)
      await expect(no).toHaveValue("3"); await point(p, no); await rest(p, 500);
      await choose(p, p.getByLabel("3번째 줄 형태", { exact: true }), "서술형");
      await type(p, p.getByLabel("3번째 줄 세부 내용", { exact: true }), "가상 문항 3"); await p.keyboard.press("Tab"); await rest(p, 900);
      await expect(p.locator(".main .savest")).toHaveText("저장됨", LOAD);
    },
    "n-paper-4": async (p) => {
      await type(p, p.getByLabel(ui("n-paper-4", 0), { exact: true }), "가상 총평입니다."); await p.keyboard.press("Tab"); await rest(p, 900);
      await expect(p.locator(".main .savest")).toHaveText("저장됨", LOAD);
      await click(p, side(p, ui("n-paper-4", 1)));
      await expect(p.locator(".main")).toContainText("가상 총평입니다.", LOAD);
    },
  } },
  { id: "n-honor", prep: (p) => go(p, naesinUrl("input", "1-기말")), steps: {
    "n-honor-1": async (p) => { await click(p, side(p, ui("n-honor-1"))); await expect(p.getByRole("table", { name: "우수자 명단" })).toBeVisible(LOAD); },
    "n-honor-2": async (p) => {
      const cut = p.getByLabel(ui("n-honor-2", 0), { exact: true });
      await click(p, cut); await cut.fill(""); await cut.pressSequentially("85", { delay: pace ? 130 : 0 }); await p.keyboard.press("Enter"); await rest(p, 900);
      await click(p, p.locator(".main").getByRole("button", { name: ui("n-honor-2", 1), exact: true }));
      await click(p, p.locator(".main").getByRole("button", { name: ui("n-honor-2", 2), exact: true })); // 다시 누르면 90점 이상
    },
    "n-honor-3": async (p) => {
      await click(p, p.getByRole("group", { name: "넣을 묶음", exact: true }).getByLabel("묶음 중1", { exact: true }));
      await click(p, p.getByRole("table", { name: "학교별 우수자 수" }).locator("tbody tr").first());
    },
  } },
  { id: "n-trend", prep: (p) => go(p, naesinUrl("input", "1-기말")), steps: {
    "n-trend-1": async (p) => { await click(p, side(p, ui("n-trend-1"))); await expect(p.getByRole("img", { name: "점수 변화 그래프" }).or(p.getByTestId("nr-few")).first()).toBeVisible(LOAD); }, // 회차가 셋보다 적으면 그래프 대신 안내(12-22 8번)
    "n-trend-2": async (p) => { await choose(p, hcond(p).getByLabel(ui("n-trend-2"), { exact: true }), String(S.sc[NS.m1])); await rest(p, 600); },
    "n-trend-3": async (p) => {
      await click(p, side(p, ui("n-trend-3", 0)));
      const sel = p.getByLabel(ui("n-trend-3", 1), { exact: true });
      await expect(sel.locator("option")).not.toHaveCount(1, LOAD);
      const v = await sel.locator("option", { hasText: NAMES[0] }).first().getAttribute("value", LOAD);
      await choose(p, sel, v!);
      await expect(p.getByRole("img", { name: "점수 변화 그래프" }).or(p.getByTestId("nr-few")).first()).toBeVisible(LOAD);
    },
    "n-trend-4": async (p) => { await click(p, p.getByRole("button", { name: ui("n-trend-4", 1), exact: true })); await click(p, p.getByRole("button", { name: ui("n-trend-4", 0), exact: true })); },
  } },
  // 내신 성적 통계 · 기출 분석 출제 통계·목록 · 내신 설정(과목 '과학'을 더하고 수학 중학교 유형에 한 줄)
  { id: "n-stats", prep: (p) => go(p, naesinUrl("input", "1-기말")), steps: {
    "n-stat-1": async (p) => { await click(p, side(p, ui("n-stat-1"))); await expect(p.getByRole("heading", { level: 3, name: "점수대별 학생 수" })).toBeVisible(LOAD); },
    "n-stat-2": async (p) => {
      await choose(p, hcond(p).getByLabel(ui("n-stat-2", 0), { exact: true }), String(S.sc[NS.m1]));
      await chooseLabel(p, hcond(p).getByLabel(ui("n-stat-2", 1), { exact: true }), "2학년"); await idle(p); // 학년은 고르기 칸(항목 117)
    },
    "n-stat-3": async (p) => { await click(p, hcond(p).getByRole("button", { name: ui("n-stat-3") })); await idle(p); }, // 단추에 응시 인원이 붙는다("1학기 중간 · N명")
  } },
  { id: "n-qstats", prep: (p) => go(p, naesinUrl("input", "1-중간")), steps: {
    "n-qst-1": async (p) => { await click(p, side(p, ui("n-qst-1"))); await expect(p.getByText("문항 형태", { exact: true })).toBeVisible(LOAD); },
    "n-qst-2": async (p) => {
      await chooseLabel(p, hcond(p).getByLabel(ui("n-qst-2", 0), { exact: true }), "2학년"); await idle(p); // 학년은 고르기 칸(항목 117)
      await point(p, p.locator(".head").getByRole("button", { name: ui("n-qst-2", 1), exact: true })); await point(p, p.locator(".head").getByRole("button", { name: ui("n-qst-2", 2), exact: true }));
    },
    "n-qst-3": async (p) => {
      await click(p, side(p, ui("n-qst-3", 0)));
      await choose(p, hcond(p).getByLabel(ui("n-qst-3", 1), { exact: true }), "all");
      await click(p, p.locator(".main table tbody tr").first().getByRole("button", { name: new RegExp(`${ui("n-qst-3", 2)}$`) })); // 줄 끝 단추(줄 누르기 없음 — 항목 117)
      await expect(p.getByRole("heading", { level: 1, name: "문항 입력" })).toBeVisible(LOAD);
    },
  } },
  { id: "n-set", prep: (p) => go(p, naesinUrl("input", "1-중간")), steps: {
    "n-set-1": async (p) => { await click(p, side(p, ui("n-set-1"))); await expect(p.getByRole("heading", { level: 3, name: "과목", exact: true })).toBeVisible(LOAD); }, // exact: 아래 'AI 분석 대상 과목' 카드 제목과 겹치지 않게
    "n-set-2": async (p) => {
      await type(p, p.getByLabel(ui("n-set-2", 0), { exact: true }), "과학");
      await click(p, p.getByRole("button", { name: ui("n-set-2", 1), exact: true }));
      await expect(p.getByLabel("과학 사용", { exact: true })).toBeVisible(LOAD);
    },
    "n-set-3": async (p) => {
      await choose(p, p.locator(".main .an-filters label").filter({ hasText: new RegExp(`^\\s*${ui("n-set-3", 0)}`) }).locator("select"), "qtype"); // 이름 = 글자 + 보기 글
      const t = p.getByLabel(ui("n-set-3", 1), { exact: true });
      await expect(t).toHaveValue(/추론/, LOAD);
      await click(p, t); await p.keyboard.press("Control+End"); await t.pressSequentially("\n증명", { delay: pace ? 130 : 0 }); await p.keyboard.press("Tab"); await rest(p, 900);
    },
  } },
  // 시험지 사진·PDF 올려 분석(항목 150, 가짜 AI tests/local/fake_ai.ts · 가짜 저장소): 가상중 2학년 1학기 중간(seedNaesin·n-paper 가 문항을 넣은 시험 → 중복 경고)을 고르고
  //   가상 스캔 PDF 두 쪽(둘째 쪽 거꾸로 → 쪽 방향 확인). 시험지 정보는 가상여중(→ 미스매칭 → 시험지 정보로 바꾸기) — 확정은 가상여중 시험에 들어간다(앞 일의 그림과 겹치지 않음).
  //   키·지시문을 넣은 뒤 다시 읽는다(앞 내신 일이 키 없을 때 받은 AI 준비 상태가 남지 않게)
  { id: "n-ai", prep: async (p) => { aiPrep(); await go(p, `${naesinUrl("qinput", "1-중간")}&l=${encodeURIComponent("중")}&sc=${S.sc[NS.m1]}&g=2`, true); }, steps: {
    "n-ai-1": async (p) => {
      await click(p, side(p, ui("n-ai-1", 0)));
      await click(p, p.getByRole("button", { name: ui("n-ai-1", 1), exact: true }));
      const d = dlg(p);
      await choose(p, d.getByLabel("학년도", { exact: true }), String(NS.year)); // 창은 늘 올해 학년도 이후로 열린다(1fb51067) — 가상 시험은 지난 학년도
      // 조건 줄 값(가상중 2학년 1학기 중간 수학)이 미리 들어 있다 — 칸을 짚어 보이기만(고르는 움직임마다 그림이 커져 크기 한도 를 넘었다)
      for (const [i, v] of [[2, String(S.sc[NS.m1])], [3, "2"], [4, "1"], [5, "중간"], [6, NS.subject]] as const) {
        const el = d.getByLabel(ui("n-ai-1", i), { exact: true });
        await expect(el).toHaveValue(v); await point(p, el);
      }
      await click(p, d.getByRole("radio", { name: ui("n-ai-1", 7), exact: true }));
      await expect(d.getByRole("radio", { name: ui("n-ai-1", 7), exact: true })).toBeChecked();
    },
    "n-ai-2": async (p) => {
      await pickExam(p, ui("n-ai-2", 0));
      await point(p, dlg(p).getByRole("button", { name: "2쪽 오른쪽으로 돌리기" })); // 쉬지 않음 — 쪽 그림이 있는 동안 파일이 커져 크기 한도 를 넘었다
      await click(p, dlg(p).getByRole("button", { name: ui("n-ai-2", 1), exact: true }));
      await expect(dlg(p).locator(".ai-sum")).toContainText("시험지 2쪽 (PDF 1개 포함)", LOAD);
      await click(p, dlg(p).getByRole("button", { name: ui("n-ai-2", 2), exact: true }));
      await expect(dlg(p).getByRole("heading", { name: "이미 등록된 시험입니다" })).toBeVisible(LOAD);
    },
    "n-ai-3": async (p) => {
      await click(p, dlg(p).getByRole("button", { name: ui("n-ai-3", 0), exact: true }));
      await rotRead(p, ui("n-ai-3", 1));
      await expect(p.locator("dialog[open]").filter({ hasText: "시험지 정보가 우선입니다" })).toBeVisible({ timeout: Math.max(60_000, LOAD.timeout) });
    },
    "n-ai-4": async (p) => {
      const meta = p.locator("dialog[open]").filter({ hasText: "시험지 정보가 우선입니다" });
      await click(p, meta.getByRole("button", { name: ui("n-ai-4", 0), exact: true }));
      const rv = p.getByRole("region", { name: "AI 분석 검수" });
      await expect(rv).toBeVisible({ timeout: Math.max(60_000, LOAD.timeout) });
      const out = rv.getByRole("alert").filter({ hasText: "선택 목록에 없는 값" });
      await expect(out).toBeVisible(LOAD);
      // 셋째 줄(가짜 AI): 난이도 '특상'·형태 '서답형'이 이 과목 선택 목록 밖 → 목록 값으로(쉬는 시간을 줄여 그림 크기 한도 안 — 화면이 바뀌는 동안이 커짐)
      for (const [lab, v] of [["3번째 줄 난이도", "상"], ["3번째 줄 형태", "서술형"]]) {
        const saved = p.waitForResponse((r) => r.url() === API && r.request().postDataJSON()?.action === "anaAiDraft");
        const el = rv.getByRole("table", { name: "AI 분석 초안" }).getByLabel(lab, { exact: true });
        await point(p, el); await el.selectOption(v);
        await saved;
      }
      await expect(out).toHaveCount(0, LOAD);
    },
  } },
  // 확정 전에 확인할 것(n-ai 가 연 검수 표에 이어서): 가짜 원문 1번은 '옳지 않은'에 밑줄이 없고 2번은 기호 차례 선지라 알림 두 줄이 뜬다(aiPrep)
  { id: "n-ai-ok", prep: async () => {}, steps: {
    "n-ai-ok-1": async (p) => {
      const box = p.getByRole("region", { name: "AI 분석 검수" }).getByTestId("ai-todo");
      await expect(box).toBeVisible(LOAD);
      for (const t of ["밑줄: 1번", "기호 차례: 2번"]) await point(p, box.getByText(t));
      await rest(p, 900);
    },
    "n-ai-ok-2": async (p) => {
      const rv = p.getByRole("region", { name: "AI 분석 검수" });
      await peekText(p, rv, ui("n-ai-ok-2", 0));
      await point(p, rv.getByRole("button", { name: ui("n-ai-ok-2", 1), exact: true }));
    },
    "n-ai-ok-3": async (p) => {
      const rv = p.getByRole("region", { name: "AI 분석 검수" });
      const ok = rv.getByRole("button", { name: ui("n-ai-ok-3"), exact: true }), box = rv.getByTestId("ai-todo");
      // 목록은 초안 저장 뒤 다시 받으므로 다 그려질 때까지 — 남은 칸을 차례로 누름
      await expect(async () => {
        for (const c of await box.getByRole("checkbox").all()) if (!(await c.isChecked())) { await point(p, c); await c.check(); await rest(p, 300); }
        await expect(ok).toBeEnabled({ timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      await click(p, ok);
      // 가짜 AI 는 총평을 곧바로 끝내 총평 알림이 확정 알림을 갈음할 수 있다(naesin_ai.spec 과 같은 판정)
      await expect(p.locator("#toasts .toast.ok").filter({ hasText: /확정했습니다\(문항 3개\)\.|총평/ }).first()).toBeAttached(LOAD);
      await expect(p.getByRole("table", { name: "문항 입력 표" })).toBeVisible(LOAD);
      await expect(p.getByLabel(ui("n-paper-4", 0), { exact: true }), "총평 칸에 AI 총평이 들어감").not.toHaveValue("", LOAD); // 안내 글의 '총평 칸에 넣습니다'까지
    },
  } },
  // 한글 변환만: 확정한 가상여중 시험(시험지 정보와 같음 → 미스매칭 없음) 그대로 — 저장된 시험은 바뀌지 않는다. 끝나면 분석을 취소하고 AI 키를 지운다
  // 확정 알림([문항 리포트 보기] 단추가 붙어 5초)이 사라진 뒤 시작 — 빠르게 도는 시험에서 첫 단계 화면 뼈대에 남았다
  { id: "n-ai-hx", prep: async (p) => {
    await go(p, `${naesinUrl("qinput", "1-중간")}&l=${encodeURIComponent("중")}&sc=${S.sc[NS.m2]}&g=2`);
    await expect(p.locator("#toasts").getByRole("button", { name: "문항 리포트 보기" })).toHaveCount(0, { timeout: 20_000 });
  }, steps: {
    "n-ai-hx-1": async (p) => {
      await click(p, p.getByRole("button", { name: ui("n-ai-hx-1", 0), exact: true }));
      await choose(p, dlg(p).getByLabel("학년도", { exact: true }), String(NS.year)); // 시험지에 적힌 학년도와 같게(다르면 미스매칭 창이 뜬다)
      const r = dlg(p).getByRole("radio", { name: ui("n-ai-hx-1", 1), exact: true });
      await click(p, r);
      await expect(r).toBeChecked();
      await pickExam(p, ui("n-ai-hx-1", 2));
    },
    "n-ai-hx-2": async (p) => {
      await click(p, dlg(p).getByRole("button", { name: ui("n-ai-hx-2", 0), exact: true }));
      await expect(dlg(p)).toContainText("한글 변환만", LOAD);
      await click(p, dlg(p).getByRole("button", { name: ui("n-ai-hx-2", 1), exact: true }));
      await rotRead(p, ui("n-ai-hx-2", 2));
      await expect(p.getByRole("region", { name: "한글 변환 검수" })).toBeVisible({ timeout: Math.max(60_000, LOAD.timeout) });
    },
    "n-ai-hx-3": async (p) => {
      const hv = p.getByRole("region", { name: "한글 변환 검수" });
      await peekText(p, hv, ui("n-ai-hx-3", 0));
      const dl = p.waitForEvent("download");
      await click(p, hv.getByRole("button", { name: ui("n-ai-hx-3", 1), exact: true }));
      const ask = p.getByRole("dialog", { name: "한글 파일 확인" });
      if (await Promise.race([dl.then(() => false), ask.waitFor().then(() => true)])) await click(p, ask.getByRole("button", { name: "그래도 내려받기" }));
      await dl;
      await expect(p.locator("#toasts")).toContainText("한글 파일을 내려받았습니다", LOAD);
      await point(p, hv.getByRole("button", { name: ui("n-ai-hx-3", 2), exact: true }));
    },
  } },
  // 일일보고(작업공간 B). 오늘 줄은 오늘 날짜에 넣고, 주별·월별·마감은 지난 3월(가상 줄)
  { id: "d-day", prep: async (p) => { await aiDone(p); await expect(p.locator("#toasts .toast")).toHaveCount(0, LOAD); await go(p, `/#/${WSB}/home`); }, steps: {
    "d-day-1": async (p) => { await click(p, top(p, ui("d-day-1", 0))); await expect(p.locator("h1.title")).toHaveText(ui("d-day-1", 1), LOAD); await point(p, side(p, ui("d-day-1", 1))); },
    "d-day-2": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("d-day-2"), exact: true }));
      await choose(p, p.getByLabel("1번째 줄 구분", { exact: true }), "re");
      await choose(p, p.getByLabel("1번째 줄 유형", { exact: true }), "regular");
    },
    "d-day-3": async (p) => {
      await type(p, p.getByLabel("1번째 줄 학생", { exact: true }), DSTU[3]); await p.keyboard.press("Tab"); await rest(p, 600);
      await type(p, p.getByLabel("1번째 줄 수강료", { exact: true }), "280000"); await p.keyboard.press("Tab"); await rest(p, 900);
      await expect(p.locator(".head .savest")).toHaveText("저장됨", LOAD);
    },
    "d-day-4": async (p) => {
      await click(p, p.getByRole("button", { name: ui("d-day-4"), exact: true }));
      await point(p, dlg(p).getByLabel("붙여 넣을 줄", { exact: true })); await rest(p, 600);
      await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 500);
    },
  } },
  // 함께 적기: d-day 가 오늘 넣은 첫 줄을 '다른 분'(같은 줄을 서버로 바로 고침)과 함께 고친다. 마지막은 [그대로 두기]
  { id: "d-both", prep: (p) => go(p, `/#/${WSB}/daily/day`), steps: {
    "d-both-1": async (p) => {
      const memo = p.getByLabel("1번째 줄 기록", { exact: true }), fee = p.getByLabel("1번째 줄 수강료", { exact: true });
      await expect(fee).toHaveValue("280,000", LOAD);
      await otherSaves(p, { amount: 290000 });
      await point(p, fee); await rest(p, 500);
      await type(p, memo, "가상 상담함"); await p.keyboard.press("Tab");
      await expect(fee).toHaveValue("290,000", LOAD);
      await expect(p.locator("dialog[open]")).toHaveCount(0);
      await point(p, fee); await rest(p, 700);
    },
    "d-both-2": async (p) => {
      await otherSaves(p, { memo: "가상 상담 예약" });
      const memo = p.getByLabel("1번째 줄 기록", { exact: true });
      await click(p, memo); await memo.fill("가상 상담 끝남"); await rest(p, 600); await p.keyboard.press("Tab");
      await expect(dlg(p).getByTestId("daily-conflict")).toBeVisible(LOAD);
      await point(p, dlg(p).locator("tbody tr").first()); await rest(p, 900);
    },
    "d-both-3": async (p) => {
      await point(p, dlg(p).getByRole("button", { name: ui("d-both-3", 0), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("d-both-3", 1), exact: true }));
      await expect(p.getByLabel("1번째 줄 기록", { exact: true })).toHaveValue("가상 상담 예약", LOAD); await rest(p, 600);
    },
  } },
  { id: "d-view", prep: (p) => go(p, `/#/${WSB}/daily/day?d=${DAY0}`), steps: {
    "d-view-1": async (p) => { await click(p, side(p, ui("d-view-1"))); await expect(p.getByTestId("daily-period")).toBeVisible(LOAD); await idle(p); },
    "d-view-2": async (p) => {
      await click(p, hcond(p).getByRole("button", { name: ui("d-view-2", 0), exact: true })); await idle(p);
      await click(p, hcond(p).getByRole("button", { name: ui("d-view-2", 1), exact: true })); await idle(p);
      const d = hcond(p).getByLabel(ui("d-view-2", 2), { exact: true });
      await point(p, d); await d.fill("2026-03-17"); await rest(p, 900);
      await expect(p.getByTestId("daily-period")).toContainText("03-16", LOAD);
    },
    "d-view-3": async (p) => {
      await click(p, side(p, ui("d-view-3", 0)));
      await expect(p.locator(".head").getByRole("button", { name: ui("d-view-3", 1), exact: true })).toBeEnabled(LOAD); // 달 보고를 받은 뒤(받기 전에는 잠김 — 그리는 중에 가리키면 단추가 바뀜)
      await point(p, p.locator(".head").getByRole("button", { name: ui("d-view-3", 1), exact: true }));
      await point(p, p.locator(".head").getByRole("button", { name: ui("d-view-3", 2), exact: true })); await rest(p, 500);
    },
  } },
  { id: "d-close", prep: (p) => go(p, `/#/${WSB}/daily/month?d=2026-04-10`), steps: {
    "d-close-1": async (p) => {
      await point(p, side(p, ui("d-close-1", 0)));
      await point(p, hcond(p).getByRole("button", { name: ui("d-close-1", 2), exact: true }));
      await click(p, hcond(p).getByRole("button", { name: ui("d-close-1", 1), exact: true }));
      await expect(p.getByTestId("daily-period")).toContainText("3월", LOAD);
    },
    "d-close-2": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("d-close-2", 0), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("d-close-2", 1), exact: true }));
      await expect(p.getByTestId("daily-closed")).toBeVisible(LOAD);
    },
    "d-close-3": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("d-close-3", 0), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("d-close-3", 1), exact: true }));
      await expect(p.getByTestId("daily-closed")).toHaveCount(0, LOAD);
    },
  } },
  // 일일보고 설정(그림 d-set-*): 학생수 보정은 지난 3월(d-close 가 마감을 풀어 둔 달)의 정한 날 — 오늘 날짜와 상관없게
  { id: "d-set", prep: (p) => go(p, `/#/${WSB}/daily/day?d=${DAY0}`), steps: {
    "d-set-1": async (p) => { await click(p, side(p, ui("d-set-1"))); await expect(p.getByTestId("daily-base")).toBeVisible(LOAD); await idle(p); },
    "d-set-2": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("d-set-2"), exact: true }));
      const d = dlg(p).locator("input[type=date]");
      await point(p, d); await d.fill("2026-03-20"); await rest(p, 400);
      await expect(dlg(p).getByTestId("daily-base-now")).toContainText("지금 센", LOAD);
      for (const [k, v] of [["정규", "98"], ["특강", "11"], ["별도", "5"]]) { const el = dlg(p).getByLabel(`${k} 학생수`, { exact: true }); await point(p, el); await el.fill(v); }
      await rest(p, 500);
    },
    "d-set-3": async (p) => {
      await click(p, dlg(p).getByRole("button", { name: ui("d-set-3"), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await expect(p.getByLabel("학생수 보정 날짜", { exact: true })).toHaveValue("2026-03-20", LOAD);
    },
    "d-set-4": async (p) => {
      const el = p.getByLabel(ui("d-set-4"), { exact: true });
      await click(p, el); await el.fill("25000"); await p.keyboard.press("Tab"); await rest(p, 900);
    },
    "d-set-5": async (p) => {
      await click(p, p.getByRole("button", { name: ui("d-set-5"), exact: true }));
      const el = p.getByLabel("새 비용 구분", { exact: true });
      await click(p, el); await el.fill("가상 교재비"); await p.keyboard.press("Tab");
      await expect(p.getByLabel("비용 구분 2", { exact: true })).toBeVisible(LOAD); await rest(p, 600);
    },
  } },
  // 홈(그림 h-*): 원장 계정의 할 일 카드·줄·이어서 하기 → 열람 계정(USERS.viewer)으로 다시 로그인해 '다른 분이 할 일(보기만)'
  // 새로 읽고 시작: 기출 시험 목록은 받아 둔 것을 다시 쓰는데, AI 총평이 확정보다 늦게 들어오면 '총평' 칸이 '-' 로 남아 h-todo-4 가 때에 따라 달랐다(화면 쪽 흠 — ai_view.ts summaryDone 이 목록을 다시 받지 않음, 총괄에 알림)
  { id: "h-todo", prep: (p) => go(p, mockUrl(S.e2, "total"), true), steps: {
    // 홈은 진행 판(누르는 것 아님) + 할 일 묶음(항목 117) — 그 일로 가는 길은 묶음의 줄 · [모두 보기]
    "h-todo-1": async (p) => { await click(p, top(p, ui("h-todo-1"))); const k = p.getByRole("region", { name: "진행" }); await expect(k).toBeVisible(LOAD); await point(p, k); await point(p, p.locator(".home-todo .ht-g").first()); },
    "h-todo-2": async (p) => {
      await click(p, p.locator(".home-todo .ht-grid[aria-label='지금 바로 할 일'] .ht-list a").first());
      await expect(p.locator(".main .loading")).toHaveCount(0, LOAD); await idle(p);
    },
    "h-todo-3": async (p) => {
      await click(p, top(p, "홈"));
      const g = p.locator(".home-todo .ht-g").first(); // 가상 자료는 줄이 적어 '모두 보기'(숨긴 줄이 있을 때만)가 없음 — 묶음 머리 수를 가리킴
      await expect(g).toBeVisible(LOAD);
      await point(p, g.locator(".ht-n")); await rest(p, 600);
    },
    "h-todo-4": async (p) => {
      await click(p, top(p, "홈"));
      const r = p.locator(".home-recent a").first();
      await expect(r).toBeVisible(LOAD);
      await click(p, r);
      await expect(p.locator(".main .loading")).toHaveCount(0, LOAD); await idle(p);
    },
  } },
  { id: "h-view", prep: (p) => relog(p, { email: USERS.viewer, name: USERS.viewer }, `/#/${WS}/home`), steps: {
    "h-view-1": async (p) => {
      await point(p, p.locator(".home-todo .ht-view h3"));
      await point(p, p.locator(".home-todo .ht-grid[aria-label='다른 분이 할 일(보기만)'] .ht-list a").first()); await rest(p, 500);
    },
    "h-view-2": async (p) => {
      await click(p, p.locator(".home-todo .ht-grid[aria-label='다른 분이 할 일(보기만)'] .ht-list a").first().locator(".ht-go", { hasText: ui("h-view-2") })); // 줄 전체가 링크(항목 117)
      await expect(p.locator(".main .loading")).toHaveCount(0, LOAD); await idle(p);
    },
    "h-view-3": async (p) => {
      const me = p.locator("header.top").getByRole("button", { name: "내 계정", exact: true }); // 보이는 글은 내 이름, '내 계정'은 읽기용 이름
      await click(p, me);
      await point(p, p.locator("header.top .myperm")); await rest(p, 900);
      await click(p, me);
    },
  } },
  // 관리(그림 a-*): 원장 계정으로 다시 로그인. 승인 대기 가상 계정(PEND)을 하나 만들어 승인 · 가상 강사 넣기 · 변경 기록 · 로고는 올렸다가 바로 삭제(뒤 그림의 위 띠가 그대로이게)
  { id: "a-users", prep: async (p) => {
    const c = await (await p.request.get(`${SIGN}?email=${encodeURIComponent(PEND.email)}&name=${encodeURIComponent(PEND.name)}`)).text();
    await p.request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: c } }); // 처음 로그인 = 승인 대기 계정
    await relog(p, OWNER, `/#/${WS}/home`);
  }, steps: {
    "a-user-1": async (p) => {
      await click(p, top(p, ui("a-user-1", 0)));
      await expect(p.locator(".main table tbody tr").first()).toBeVisible(LOAD);
      await point(p, p.locator("aside.side").getByRole("link", { name: new RegExp(`^${ui("a-user-1", 1)}`) })); // 승인 대기 수가 이름 뒤에 붙음
    },
    "a-user-2": async (p) => {
      await click(p, p.locator(".main table tbody tr", { hasText: PEND.email }).getByRole("button", { name: ui("a-user-2", 0) }));
      const st = dlg(p).getByLabel(ui("a-user-2", 1), { exact: true });
      await point(p, st); await st.selectOption("approved"); await rest(p, 600);
    },
    "a-user-3": async (p) => {
      const row = dlg(p).locator(`.perm-ws[data-ws="${WS}"] .perm-row[data-area="students"]`);
      await click(p, row.getByRole("button", { name: ui("a-user-3", 0), exact: true }));
      await point(p, row.getByRole("button", { name: ui("a-user-3", 1), exact: true }));
      await click(p, row.locator(".cens").getByRole("button", { name: C1, exact: true }));
    },
    "a-user-4": async (p) => {
      await click(p, dlg(p).getByRole("button", { name: ui("a-user-4"), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await expect(p.locator(".main table tbody tr", { hasText: PEND.email })).toContainText("승인", LOAD); await rest(p, 600);
    },
  } },
  { id: "a-org", prep: (p) => go(p, `/#/${WS}/admin/users`), steps: {
    "a-org-1": async (p) => { await click(p, side(p, ui("a-org-1"))); await expect(p.locator(".card[data-org=staff]")).toBeVisible(LOAD); },
    "a-org-2": async (p) => {
      await click(p, p.locator(".card[data-org=staff]").getByRole("button", { name: ui("a-org-2", 0), exact: true }));
      const nm = fld(p, "이름 (40자까지)");
      await click(p, nm); await nm.fill("가상 선생님");
      await choose(p, dlg(p).getByLabel(ui("a-org-2", 1), { exact: true }), C1);
      const sj = fld(p, "과목(쉼표로 구분, 한 과목 20자·10개까지)");
      await click(p, sj); await sj.fill("수학");
    },
    "a-org-3": async (p) => {
      await click(p, dlg(p).getByRole("button", { name: ui("a-org-3"), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await expect(p.locator(".card[data-org=staff]")).toContainText("가상 선생님", LOAD); await rest(p, 600);
    },
    "a-org-4": async (p) => {
      await click(p, p.locator(".card[data-org=school]").getByRole("button", { name: `${NS.m1} ${ui("a-org-4", 0)}`, exact: true })); // 명부 표 [고치기](항목 117 짜임 글 27)
      await point(p, dlg(p).getByRole("checkbox")); await rest(p, 600);
      await point(p, dlg(p).getByRole("button", { name: ui("a-org-4", 2), exact: true })); await rest(p, 600); // [삭제]는 가리키기만(누르지 않음)
      await click(p, dlg(p).getByRole("button", { name: ui("a-org-4", 1), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
  } },
  { id: "a-logs", prep: (p) => go(p, `/#/${WS}/admin/org`), steps: {
    "a-log-1": async (p) => { await click(p, side(p, ui("a-log-1"))); await expect(p.locator(".main table tbody tr").first()).toBeVisible(LOAD); },
    "a-log-2": async (p) => {
      await type(p, p.getByLabel(ui("a-log-2"), { exact: true }), NAMES[0]); await p.keyboard.press("Enter"); await rest(p, 900);
    },
    "a-log-3": async (p) => {
      const kind = p.getByLabel(ui("a-log-3", 0), { exact: true }), ws = p.getByLabel(ui("a-log-3", 1), { exact: true });
      await point(p, ws); await ws.selectOption(WS); await rest(p, 700);
      await point(p, kind); await rest(p, 300);
      await point(p, p.getByLabel("시작 날짜", { exact: true })); await rest(p, 500);
    },
    "a-log-4": async (p) => {
      await click(p, top(p, ui("a-log-4", 1)));
      await expect(p.locator(".main table tbody tr").first()).toBeVisible(LOAD);
      await click(p, p.locator(".head").getByRole("button", { name: ui("a-log-4", 0), exact: true }));
      await expect(dlg(p).locator("tbody tr").first()).toBeVisible(LOAD); await rest(p, 600);
    },
  } },
  // 'AI 기능별 모델' 표의 최근 7일 칸이 앞 일(n-ai …)이 부른 가짜 AI 수에 따라 달라지지 않게 시험 DB 의 호출 기록을 비움
  { id: "a-settings", prep: (p) => { sql("delete from core.audit_log where action = 'AI 호출'"); return go(p, `/#/${WS}/admin/users`, true); }, steps: {
    "a-set-1": async (p) => { await click(p, side(p, ui("a-set-1"))); await expect(logoSlot(p)).toBeVisible(LOAD); },
    "a-set-2": async (p) => {
      // 올리기 전 위 띠 표시(작업공간 A 는 기본 그림 · B 는 글자 W — 항목 117) — 지운 뒤 이것으로 돌아가는지 a-set-3 이 봄
      topMark = (await p.locator(".top .logo img.brand-top").getAttribute("src", { timeout: 2_000 }).catch(() => null)) ?? "";
      await point(p, logoSlot(p).getByRole("button", { name: ui("a-set-2"), exact: true }));
      await logoSlot(p).locator("input[type=file]").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: LOGO });
      await expect(logoSlot(p).locator(".chip", { hasText: "올림" })).toBeVisible(LOAD);
      await expect(p.locator(".top .logo img.brand-top")).toBeVisible(LOAD);
      if (topMark) await expect(p.locator(".top .logo img.brand-top")).not.toHaveAttribute("src", topMark, LOAD);
      await rest(p, 900);
    },
    "a-set-3": async (p) => {
      await click(p, logoSlot(p).getByRole("button", { name: ui("a-set-3", 0), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("a-set-3", 1), exact: true }));
      if (topMark) await expect(p.locator(".top .logo img.brand-top")).toHaveAttribute("src", topMark, LOAD);
      else await expect(p.locator(".top .logo img.brand-top")).toHaveCount(0, LOAD);
      await rest(p, 600);
    },
  } },
  // 같은 학생 확인(그림 a-mrg-*): 가온·나래 네 건 가운데 하나를 빼고 확정 → 묶음째 되돌림
  { id: "a-merge", prep: async (p) => { mergeSeed(); await go(p, `/#/${WS}/admin/users`); }, steps: {
    "a-mrg-1": async (p) => {
      await click(p, p.locator("aside.side").getByRole("link", { name: new RegExp(`^${ui("a-mrg-1")}`) }));
      await expect(p.getByTestId("mq-grp")).toBeVisible(LOAD);
      await click(p, p.locator(".mq-list a").filter({ hasText: "같은 시험에 성적이 따로" }));
      await expect(p.getByTestId("mq-grp").locator("tbody tr")).toHaveCount(4, LOAD); await rest(p, 600);
    },
    "a-mrg-2": async (p) => {
      const g = p.getByTestId("mq-grp");
      await point(p, p.getByTestId("mq-adds")); await rest(p, 500);
      await click(p, g.locator("tbody").getByRole("checkbox").last());
      await expect(p.getByTestId("mq-adds")).toContainText("새 학생 3명", LOAD);
      await point(p, p.getByTestId("mq-adds")); await rest(p, 600);
    },
    "a-mrg-3": async (p) => {
      await click(p, p.getByTestId("mq-grp").getByRole("button", { name: /^3건 정하기/ }));
      await rest(p, 700);
      await click(p, dlg(p).getByRole("button", { name: ui("a-mrg-3"), exact: true }));
      await expect(p.locator(".mq-slot")).toContainText("3건 정함", LOAD); await rest(p, 600);
    },
    "a-mrg-4": async (p) => {
      await click(p, p.locator(".mq-slot").getByRole("button", { name: ui("a-mrg-4"), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("a-mrg-4"), exact: true }));
      await expect(p.locator(".mq-slot")).toContainText("3건을 되돌렸습니다", LOAD);
      await point(p, p.locator(".mq-seg").getByRole("button", { name: /^이미 정한 것/ })); await rest(p, 600);
    },
  } },
  // 학생(그림 s-*): 한별(NAMES[0]) 학생 화면 · 새 학생 가람(NEW) 등록 · 모의고사 성적 입력 표의 이름 → 요약 옆 창 · 생기부 탭 진단 이력 → 큰 창
  // 작업공간 B 의 학생 화면(content_b.ts): 입시 · 온라인 진단 탭까지 보이게 메뉴를 켜고 찍은 뒤 끈다
  { id: "s-tabs-b", prep: async (p) => { await seedStuB(p); menusB(true); await go(p, `/#/${WSB}/students`, true); }, steps: {
    "s-tab-b-1": async (p) => {
      await type(p, p.getByLabel("학생 검색", { exact: true }), NAMES[2]);
      await click(p, p.locator(".main table tbody tr", { hasText: NAMES[2] }).first());
      await expect(p.getByRole("heading", { name: NAMES[2] })).toBeVisible(LOAD);
      await point(p, stuTab(p, ui("s-tab-b-1")));
      await point(p, p.getByTestId("stu-info"));
    },
    "s-tab-b-2": async (p) => { await click(p, stuTab(p, ui("s-tab-b-2"))); await expect(p.getByTestId("stu-naesin")).toBeVisible(LOAD); await rest(p, 600); },
    "s-tab-b-3": async (p) => {
      await point(p, stuTab(p, ui("s-tab-b-3", 0)));
      await click(p, stuTab(p, ui("s-tab-b-3", 1))); await expect(p.getByTestId("stu-diag")).toBeVisible(LOAD); await rest(p, 600);
      await click(p, stuTab(p, "생기부")); await idle(p); await rest(p, 600);
    },
  }, done: async () => menusB(false) },
  { id: "s-tabs", prep: (p) => { mergeDone(); return go(p, `/#/${WS}/students`); }, steps: {
    "s-tab-1": async (p) => {
      await p.getByLabel("학생 검색", { exact: true }).fill(""); // 앞 단계(목록 검색)의 글이 남아 있을 수 있음
      await type(p, p.getByLabel("학생 검색", { exact: true }), NAMES[0]); // 가상 학생은 올해 목록 밖일 수 있어 검색(연도와 상관없이 전체에서)
      await click(p, p.locator(".main table tbody tr", { hasText: NAMES[0] }).first());
      await expect(p.getByRole("heading", { name: NAMES[0] })).toBeVisible(LOAD);
      await point(p, stuTab(p, ui("s-tab-1")));
      await point(p, p.getByTestId("stu-info"));
    },
    "s-tab-2": async (p) => { await click(p, stuTab(p, ui("s-tab-2"))); await expect(p.getByTestId("stu-mock")).toBeVisible(LOAD); await rest(p, 600); },
    "s-tab-3": async (p) => {
      await click(p, stuTab(p, ui("s-tab-3", 0))); await expect(p.getByTestId("stu-naesin")).toBeVisible(LOAD); await rest(p, 600);
      await click(p, stuTab(p, ui("s-tab-3", 1))); await idle(p); await rest(p, 600);
    },
  } },
  { id: "s-add", prep: (p) => go(p, `/#/${WS}/students`), steps: {
    "s-add-1": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("s-add-1", 0), exact: true }));
      await click(p, dlg(p).getByRole("tab", { name: ui("s-add-1", 2), exact: true }));
      await click(p, dlg(p).getByRole("tab", { name: ui("s-add-1", 1), exact: true }));
    },
    "s-add-2": async (p) => {
      await type(p, dlg(p).getByLabel("1번째 줄 이름", { exact: true }), NEW);
      await type(p, dlg(p).getByLabel("1번째 줄 학교", { exact: true }), NS.m1);
    },
    "s-add-3": async (p) => {
      await click(p, dlg(p).locator(".df").getByRole("button", { name: ui("s-add-3", 0), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await click(p, p.locator(".toast").getByRole("button", { name: ui("s-add-3", 1), exact: true }));
      await expect(p.getByRole("heading", { name: NEW })).toBeVisible(LOAD);
    },
  } },
  { id: "s-edit", prep: (p) => go(p, `/#/${WS}/students/${S.hb}`), steps: {
    "s-edit-1": async (p) => { await point(p, stuTab(p, ui("s-edit-1", 0))); await click(p, p.locator(".head").getByRole("button", { name: ui("s-edit-1", 1), exact: true })); },
    "s-edit-2": (p) => type(p, dlg(p).getByLabel(ui("s-edit-2"), { exact: true }), "가상 메모"),
    "s-edit-3": async (p) => { await click(p, dlg(p).getByRole("button", { name: ui("s-edit-3"), exact: true })); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); },
  } },
  { id: "s-hist", prep: (p) => go(p, `/#/${WS}/students/${S.hb}`), steps: {
    "s-hist-1": async (p) => { await click(p, p.locator(".head").getByRole("button", { name: ui("s-hist-1"), exact: true })); await expect(dlg(p).locator("tbody tr").first()).toBeVisible(LOAD); },
    "s-hist-2": async (p) => {
      const g = dlg(p).getByRole("group", { name: "바뀐 내역 거르기" });
      for (const n of [0, 1, 2]) { await click(p, g.getByRole("button", { name: ui("s-hist-2", n), exact: true })); await rest(p, 400); }
    },
    "s-hist-3": async (p) => { await point(p, dlg(p).getByRole("button", { name: "닫기", exact: true }).last()); await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 600); },
  } },
  { id: "s-sheet", prep: (p) => go(p, mockUrl(S.e2, "input")), steps: {
    "s-sheet-1": async (p) => {
      await point(p, side(p, ui("s-sheet-1"))); // 성적 입력 화면에서 시작(화면을 옮기는 장면을 빼 그림 크기 크기 한도 안으로)
      await click(p, p.locator(".main table").getByRole("link", { name: NAMES[0], exact: true }).first());
      await expect(p.getByTestId("stu-sheet")).toBeVisible(LOAD);
    },
    "s-sheet-2": async (p) => {
      await point(p, p.getByTestId("stu-sheet").getByLabel("일마다 지금 상태"));
      await point(p, dlg(p).getByRole("button", { name: "닫기", exact: true }).last()); await p.keyboard.press("Escape");
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 600);
    },
    "s-sheet-3": async (p) => {
      await click(p, p.locator(".main table").getByRole("link", { name: NAMES[0], exact: true }).first());
      await click(p, dlg(p).getByRole("link", { name: ui("s-sheet-3", 0), exact: true }));
      await expect(p.getByRole("heading", { name: NAMES[0] })).toBeVisible(LOAD);
      await click(p, p.locator("aside.side").getByRole("link", { name: ui("s-sheet-3", 1), exact: true }));
      await expect(p.locator(".main table").first()).toBeVisible(LOAD);
    },
  } },
  // 입시 영역은 이 일에서만 켠다(위 띠에 입시 메뉴가 보임) — 끝에서 다시 끈다(뒤 b-cond 그림의 위 띠가 그대로이게)
  { id: "s-report", prep: async (p) => { sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area = 'admission'`); await go(p, `/#/${WS}/students/${S.hb}`, true); }, steps: {
    "s-rep-1": async (p) => {
      await click(p, stuTab(p, ui("s-rep-1", 0)));
      const h = p.getByLabel("진단 기록");
      await expect(h).toBeVisible(LOAD);
      await click(p, h.getByRole("link", { name: ui("s-rep-1", 1), exact: true }).first());
      await expect(dlg(p).locator(".dg .dg-page").first()).toBeVisible(LOAD);
    },
    "s-rep-2": async (p) => {
      await point(p, dlg(p).getByRole("button", { name: ui("s-rep-2", 0), exact: true }));
      await point(p, dlg(p).getByRole("button", { name: ui("s-rep-2", 1), exact: true }));
      await click(p, dlg(p).getByRole("tab", { name: ui("s-rep-2", 2), exact: true }));
      await rest(p, 600);
      await click(p, dlg(p).getByRole("tab", { name: ui("s-rep-2", 3), exact: true }));
      await expect(dlg(p).getByLabel("진단 요약")).toBeVisible(LOAD);
    },
    "s-rep-3": async (p) => {
      await point(p, dlg(p).getByRole("link", { name: ui("s-rep-3"), exact: true }));
      await p.keyboard.press("Escape");
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 600);
    },
  }, done: async () => { sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area = 'admission'`); } },
  { id: "s-hist-b", prep: async (p) => { menusB(true); await go(p, `/#/${WSB}/students/${SB.id}`, true); }, steps: {
    "s-hist-b-1": async (p) => { await click(p, p.locator(".head").getByRole("button", { name: ui("s-hist-b-1"), exact: true })); await expect(dlg(p).locator("tbody tr").first()).toBeVisible(LOAD); },
    "s-hist-b-2": async (p) => { const r = dlg(p).locator("tbody tr", { hasText: "메모" }).first(); await point(p, r.locator("td").first()); await point(p, r.locator("td").last()); await rest(p, 600); },
    "s-hist-b-3": async (p) => { await point(p, dlg(p).getByRole("button", { name: "닫기", exact: true }).last()); await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 600); },
  } },
  { id: "s-sheet-b", prep: (p) => go(p, SB.url("input")), steps: {
    "s-sheet-b-1": async (p) => {
      await point(p, side(p, ui("s-sheet-b-1")));
      const see = p.locator(".main table").getByRole("link", { name: `${NAMES[2]} 학생 요약`, exact: true });
      await expect(see).toHaveText(ui("s-sheet-b-1", 1)); // 읽어 주는 이름은 '누구 학생 요약', 보이는 글은 [보기]
      await click(p, see);
      await expect(p.getByTestId("stu-sheet")).toBeVisible(LOAD);
    },
    "s-sheet-b-2": async (p) => {
      await point(p, p.getByTestId("stu-sheet").getByLabel("일마다 지금 상태"));
      await point(p, dlg(p).getByRole("button", { name: "닫기", exact: true }).last()); await p.keyboard.press("Escape");
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 600);
    },
    "s-sheet-b-3": async (p) => {
      await click(p, p.locator(".main table").getByRole("link", { name: `${NAMES[2]} 학생 요약`, exact: true }));
      await click(p, dlg(p).getByRole("link", { name: ui("s-sheet-b-3", 0), exact: true }));
      await expect(p.getByRole("heading", { name: NAMES[2] })).toBeVisible(LOAD);
      await click(p, p.locator("aside.side").getByRole("link", { name: ui("s-sheet-b-3", 1), exact: true }));
      await expect(p.locator(".main table").first()).toBeVisible(LOAD);
    },
  }, done: async () => menusB(false) },
  // 입시 네 메뉴(r-*·e-*·i-*·p-*): 입시 영역은 첫 일(r-up)의 시작 화면에서 켜고 가상 자료를 넣는다(seedAdm) — 마지막 일(p-pass, 작업공간 B 는 p-fo) 끝에서 다시 끈다(뒤 b-cond 그림의 위 띠가 그대로이게).
  //   AI 를 부르는 단추([올리고 진단하기]·[올리기]·[고른 N건 추출]·[만들기])는 가리키기만 한다. 복사 단추는 브라우저 클립보드 대신 적어 둔다(시험 브라우저 권한과 상관없이)
  { id: "r-up", prep: async (p) => { await seedAdm(p); await go(p, `/#/${WS}/home`, true); }, steps: {
    "r-up-1": async (p) => {
      await click(p, top(p, ui("r-up-1", 0)));
      await expect(p.getByRole("heading", { name: ui("r-up-1", 1), exact: true })).toBeVisible(LOAD);
      await point(p, p.locator("aside.side .side-flt").getByRole("button", { name: new RegExp(`^${ui("r-up-1", 2)}`) })); // 칩은 거르기만(누르지 않아도 올릴 수 있음 — 누름 수 3 이하, docs/화면짜임/생기부_누름수.md)
    },
    "r-up-2": async (p) => {
      // 줄의 [생기부 올리기] = 바로 PDF 고르기 → 고른 파일이 든 창. 반영 학기는 빈 칸에서 시작(가리키기만)
      await pickPdf(p, stuRow(p, NAMES[1]).getByRole("button", { name: ui("r-up-2", 0), exact: true }), "가상 생기부.pdf");
      await expect(dlg(p).getByRole("button", { name: "다른 파일 고르기", exact: true })).toBeVisible(LOAD);
      await point(p, dlg(p).getByLabel("반영 학기", { exact: true }));
    },
    "r-up-3": async (p) => {
      await point(p, dlg(p).getByRole("button", { name: ui("r-up-3", 0), exact: true }));
      await point(p, dlg(p).getByRole("button", { name: ui("r-up-3", 1), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: "닫기", exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "r-up-4": async (p) => {
      await point(p, stuRow(p, NAMES[0]).getByRole("link", { name: ui("r-up-4", 0), exact: true })); // 목록의 결과표 링크(학부모용 · 선생님용 둘 → [결과표 보기] 하나, 공용 틀 2642ca4b)
      await point(p, side(p, ui("r-up-4", 1)));
    },
  } },
  { id: "r-rep", prep: (p) => go(p, `/#/${WS}/record`), steps: {
    "r-rep-1": async (p) => {
      await point(p, p.getByRole("heading", { name: ui("r-rep-1", 0), exact: true }));
      await click(p, stuRow(p, NAMES[0]).getByRole("link", { name: ui("r-rep-1", 1), exact: true }));
      await expect(dlg(p).locator(".dg .dg-page").first()).toBeVisible(LOAD);
    },
    "r-rep-2": async (p) => {
      // 학부모용이 열린 채로 바로 뽑기(가리키기만 — 인쇄 창은 열지 않음)
      await point(p, dlg(p).getByRole("button", { name: ui("r-rep-2", 0), exact: true }));
      await point(p, dlg(p).getByRole("button", { name: ui("r-rep-2", 1), exact: true }));
    },
    "r-rep-3": async (p) => {
      await click(p, dlg(p).getByRole("tab", { name: ui("r-rep-3", 0), exact: true }));
      await rest(p, 600);
      await click(p, dlg(p).getByRole("tab", { name: ui("r-rep-3", 1), exact: true }));
      await expect(dlg(p).getByLabel("진단 요약")).toBeVisible(LOAD);
      await p.keyboard.press("Escape");
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await rest(p, 600);
    },
  } },
  { id: "r-ex", prep: (p) => go(p, `/#/${WS}/record`), steps: {
    // 항목 169: 보기 전용 '합격 사례'(excases.ts). [뽑기 시작]·[원본 보기]는 가리키기만(뽑기는 AI 를 부르고, 원본은 저장소 주소가 필요). [채우기]는 채울 학생이 있을 때만 보여 그림에 넣지 않음
    "r-ex-1": async (p) => {
      await click(p, side(p, ui("r-ex-1", 0)));
      await expect(p.getByRole("heading", { name: ui("r-ex-1", 0), exact: true })).toBeVisible(LOAD);
      await expect(p.getByRole("table", { name: "합격한 학생 목록" })).toBeVisible(LOAD);
    },
    "r-ex-2": async (p) => {
      // [뽑기 시작] 칸은 '뽑기 대기' 칩을 켰을 때만(생기부 진단 목록의 할 일 칸과 같은 꼴 — 총괄 msg_95f2e9822d59). 뽑기는 AI 를 부르므로 가리키기만
      await click(p, chip(p, ui("r-ex-2", 0)));
      await point(p, p.getByRole("table", { name: "합격한 학생 목록" }).getByRole("button", { name: ui("r-ex-2", 1), exact: true }).first());
    },
    "r-ex-3": async (p) => {
      await point(p, p.getByRole("table", { name: "합격한 학생 목록" }).getByRole("button", { name: ui("r-ex-3", 0), exact: true }).first());
    },
  } },
  // 작업공간 B 의 생기부 점수 · 자소서 · 지원 결과. AI 를 부르거나 파일을 고르는 단추([진단하기]·[생기부 올리기])는 가리키기만 한다
  { id: "r-fo", prep: async (p) => { await seedFo(p); await go(p, `/#/${WSB}/apply`, true); }, steps: {
    "r-fo-1": async (p) => {
      await click(p, top(p, ui("r-fo-1", 0)));
      await expect(p.getByRole("heading", { name: ui("r-fo-1", 1), exact: true })).toBeVisible(LOAD);
      await point(p, stuRow(p, NAMES[4]).getByRole("button", { name: ui("r-fo-1", 2), exact: true }));
      await point(p, stuRow(p, NAMES[5]).getByRole("button", { name: ui("r-fo-1", 3), exact: true }));
      await click(p, stuRow(p, NAMES[4]).getByText(NAMES[4], { exact: true }));
      await expect(p.getByLabel("지금 점수", { exact: true })).toBeVisible(LOAD);
    },
    "r-fo-2": async (p) => {
      for (const s of ["영어", "국어", "사회"]) await choose(p, p.getByLabel(`${s} 3학년 1학기`, { exact: true }), "A");
      await fillIn(p, p.getByLabel("미인정 지각", { exact: true }), "1");
    },
    "r-fo-3": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("r-fo-3", 0), exact: true }));
      await expect(p.locator(".head .savest")).toHaveText("저장됨", LOAD);
      await point(p, p.getByLabel("지금 점수", { exact: true }).getByRole("heading"));
      await point(p, p.getByLabel("점수 근거 카드", { exact: true }).getByRole("heading").first());
    },
    "r-fo-4": async (p) => {
      const h = p.getByLabel("점수 기록", { exact: true }).getByRole("button", { name: /점수 근거 보기$/ });
      await expect(h).toHaveCount(2, LOAD);
      await click(p, h.last());
      await expect(h.last()).toHaveAttribute("aria-pressed", "true", LOAD);
      await point(p, p.getByLabel("지금 점수", { exact: true }).getByRole("heading"));
    },
  } },
  { id: "e-edit", prep: (p) => go(p, `/#/${WS}/record`, true), steps: {
    "e-ed-1": async (p) => {
      await click(p, top(p, ui("e-ed-1", 0)));
      await click(p, stuRow(p, NAMES[0]).getByRole("link", { name: ui("e-ed-1", 1), exact: true }));
      await expect(dlg(p).locator(".bv-t")).toBeVisible(LOAD);
      await point(p, dlg(p).getByRole("button", { name: ui("e-ed-1", 2), exact: true }));
    },
    "e-ed-2": async (p) => {
      await click(p, dlg(p).getByRole("link", { name: ui("e-ed-2", 0), exact: true }));
      await expect(p.getByRole("textbox", { name: "자소서 글" })).toBeVisible(LOAD);
      await point(p, p.getByLabel(ui("e-ed-2", 1), { exact: true }));
    },
    "e-ed-3": async (p) => {
      await click(p, p.getByRole("tab", { name: ui("e-ed-3", 0), exact: true }));
      await type(p, p.getByRole("textbox", { name: "문항별 선생님 의견" }), "까닭을 한 문장 더 쓰세요.");
    },
    "e-ed-4": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("e-ed-4", 0), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("e-ed-4", 1), exact: true }));
      await expect(p.locator(".head .savest")).toHaveText("저장됨", LOAD);
    },
    "e-ed-5": async (p) => {
      await selectIn(p, p.getByRole("textbox", { name: "자소서 글" }), "끝까지 파고드는 힘");
      await click(p, p.getByRole("tab", { name: ui("e-ed-5", 0) }));
      await click(p, p.getByRole("button", { name: ui("e-ed-5", 1), exact: true }));
      await type(p, dlg(p).locator("textarea"), "예를 드세요.");
      await click(p, dlg(p).getByRole("button", { name: ui("e-ed-5", 2), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await expect(p.locator(".ps-alist li")).toHaveCount(1, LOAD);
    },
  } },
  { id: "e-lock", prep: (p) => go(p, `/#/${WS}/essay`), pre: {
    // 선생님 화면 ↔ 학생 링크 화면은 쪽을 새로 여는 것이라 그동안 하얗게 빈다 — 찍기 전에 옮겨 둔다
    "e-lk-2": async (p) => {
      await p.goto(await p.evaluate(() => (window as unknown as { __copied: string }).__copied));
      await expect(p.locator(".loading")).toHaveCount(0, LOAD);
      await expect(p.getByText(NAMES[0]).first()).toBeVisible(LOAD);
    },
    "e-lk-3": async (p) => {
      await go(p, `/#/${WS}/essay`, true);
      // 첨삭 화면을 한 번 열었다 돌아온다 — 새로 연 쪽에서 처음 누르면 화면 파일까지 받느라 '불러오는 중'이 그림에 남는다
      await click(p, stuRow(p, NAMES[0]).getByRole("link", { name: ui("e-lk-3", 1), exact: true }));
      await expect(p.locator(".head").getByRole("button", { name: ui("e-lk-4", 0), exact: true })).toBeVisible(LOAD);
      await click(p, top(p, ui("e-lk-3", 0)));
      await settled(p);
    },
  }, steps: {
    "e-lk-1": async (p) => {
      await click(p, top(p, ui("e-lk-1", 0)));
      await noClipboard(p);
      await click(p, p.getByRole("button", { name: `${NAMES[0]} ${ui("e-lk-1", 1)}`, exact: true }).and(p.getByText(ui("e-lk-1", 2), { exact: true })));
      await expect(p.locator("#toasts")).toContainText("링크", LOAD);
    },
    "e-lk-2": async (p) => { await point(p, p.getByText(NAMES[0]).first()); await rest(p, 1500); },
    "e-lk-3": async (p) => {
      await click(p, top(p, ui("e-lk-3", 0)));
      await click(p, stuRow(p, NAMES[0]).getByRole("link", { name: ui("e-lk-3", 1), exact: true }));
      await expect(p.locator(".head").getByRole("button", { name: ui("e-lk-4", 0), exact: true })).toBeVisible(LOAD);
    },
    "e-lk-4": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("e-lk-4", 0), exact: true }));
    },
    "e-lk-5": async (p) => {
      await type(p, dlg(p).locator("textarea"), "면접 준비 기간에는 선생님과 함께 고칩니다.");
      await click(p, dlg(p).getByRole("button", { name: ui("e-lk-5", 0), exact: true }));
      await point(p, p.locator(".head").getByRole("button", { name: ui("e-lk-5", 1), exact: true }));
    },
  } },
  { id: "e-fo", prep: (p) => go(p, `/#/${WSB}/record`, true), steps: {
    "e-fo-1": async (p) => {
      await click(p, top(p, ui("e-fo-1", 0)));
      await click(p, stuRow(p, NAMES[4]).getByRole("link", { name: ui("e-fo-1", 1), exact: true }));
      await expect(p.getByRole("textbox", { name: "자소서 글" })).toBeVisible(LOAD);
    },
    "e-fo-2": async (p) => {
      await point(p, p.getByLabel(ui("e-fo-2", 0), { exact: true }));
      await click(p, p.getByRole("tab", { name: ui("e-fo-2", 1), exact: true }));
      await type(p, p.getByRole("textbox", { name: "문항별 선생님 의견" }), "까닭을 한 문장 더 쓰세요.");
    },
    "e-fo-3": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("e-fo-3", 0), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("e-fo-3", 1), exact: true }));
      await expect(p.locator(".head .savest")).toHaveText("저장됨", LOAD);
    },
    "e-fo-4": async (p) => {
      await selectIn(p, p.getByRole("textbox", { name: "자소서 글" }), "끝까지 읽어 내는 힘");
      await click(p, p.getByRole("tab", { name: ui("e-fo-4", 0) }));
      await click(p, p.getByRole("button", { name: ui("e-fo-4", 1), exact: true }));
      await type(p, dlg(p).locator("textarea"), "예를 드세요.");
      await click(p, dlg(p).getByRole("button", { name: ui("e-fo-4", 2), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await expect(p.locator(".ps-alist li")).toHaveCount(1, LOAD);
    },
    "e-fo-5": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("e-fo-5", 0), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: "못 고치게 하기", exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await point(p, p.locator(".head").getByRole("button", { name: ui("e-fo-5", 1), exact: true }));
    },
  } },
  { id: "i-q", prep: (p) => go(p, `/#/${WS}/essay`, true), steps: {
    "i-q-1": async (p) => {
      // 작업공간 A 면접 왼쪽 두 줄 + 목록 위 학교 탭(항목 170). 한별은 과학고만 지원·자소서 기반 질문이 있음 → 자소서 기반 질문 · 과학고 탭
      const tab = (n: string) => p.locator(".head .tabs").getByRole("tab", { name: n, exact: true });
      await click(p, top(p, ui("i-q-1", 0)));
      await expect(p.getByRole("heading", { name: ui("i-q-1", 1), exact: true })).toBeVisible(LOAD);
      await point(p, side(p, ui("i-q-1", 1)));
      await click(p, side(p, ui("i-q-1", 2)));
      await expect(p.getByRole("heading", { name: ui("i-q-1", 2), exact: true })).toBeVisible(LOAD);
      await point(p, tab(ui("i-q-1", 3)));
      await click(p, tab(ui("i-q-1", 4)));
      await idle(p);
      await click(p, chip(p, ui("i-q-1", 5)));
    },
    "i-q-2": async (p) => {
      await click(p, chip(p, "전체"));
      await point(p, stuRow(p, NAMES[1]).getByRole("button", { name: ui("i-q-2", 1), exact: true }).first());
      await click(p, stuRow(p, NAMES[0]).getByRole("link", { name: ui("i-q-2", 0), exact: true }));
      await expect(p.getByRole("textbox", { name: "학생 답(읽기만)" })).toBeVisible(LOAD);
      await point(p, kindBtn(p, ui("i-q-2", 3)));
      await click(p, kindBtn(p, ui("i-q-2", 2)));
    },
    "i-q-3": async (p) => {
      await point(p, p.locator("main.main .empty").getByRole("button", { name: ui("i-q-3", 0), exact: true }));
      await click(p, kindBtn(p, "자소서로 만든 질문"));
      await click(p, p.getByRole("button", { name: /Q2\./ }));
      await rest(p, 600);
      await click(p, p.getByRole("button", { name: /Q1\./ }));
      await expect(p.getByRole("textbox", { name: "학생 답(읽기만)" })).toBeVisible(LOAD);
      await point(p, p.locator(".head").getByRole("button", { name: ui("i-q-3", 1), exact: true }));
    },
    "i-q-4": async (p) => {
      await selectIn(p, p.getByRole("textbox", { name: "학생 답(읽기만)" }), "실험을 다시 설계한 까닭");
      await click(p, p.getByRole("button", { name: ui("i-q-4", 0), exact: true }));
    },
    "i-q-5": async (p) => {
      await type(p, dlg(p).locator("textarea"), "예를 들어 보세요.");
      await click(p, dlg(p).getByRole("button", { name: ui("i-q-5", 0), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
  } },
  { id: "i-mock", prep: (p) => go(p, `/#/${WSB}/home`, true), steps: {
    "i-mk-1": async (p) => {
      await click(p, top(p, ui("i-mk-1", 0)));
      await click(p, side(p, ui("i-mk-1", 1)));
      await click(p, p.getByRole("button", { name: ui("i-mk-1", 2), exact: true }));
    },
    "i-mk-2": async (p) => {
      await fillIn(p, dlg(p).getByLabel(ui("i-mk-2", 0), { exact: true }), "2027-10-09");
      await point(p, dlg(p).getByLabel(ui("i-mk-2", 1), { exact: true }));
      await fillIn(p, dlg(p).getByLabel(ui("i-mk-2", 2), { exact: true }), "11:00");
      await choose(p, dlg(p).getByLabel(ui("i-mk-2", 3), { exact: true }), "30");
      const who = dlg(p).getByLabel(ui("i-mk-2", 4), { exact: true });
      await click(p, who); await who.fill(""); await who.pressSequentially("면접관 1, 면접관 2", { delay: pace ? 90 : 0 }); await rest(p, 500);
      await click(p, dlg(p).getByRole("button", { name: ui("i-mk-2", 5), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "i-mk-3": async (p) => {
      await choose(p, p.locator('select[aria-label$=" 09:00 면접관 1 학생"]'), AD.fo);
      await expect(p.locator(".head .savest")).toHaveText("저장됨", LOAD);
      await point(p, p.getByRole("button", { name: ui("i-mk-3", 0), exact: true }));
      await click(p, p.getByRole("button", { name: ui("i-mk-3", 0), exact: true }));
      await point(p, dlg(p).getByRole("button", { name: ui("i-mk-3", 1), exact: true }));
      await click(p, dlg(p).locator(".df").getByRole("button", { name: "닫기", exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
  } },
  { id: "i-cq", prep: (p) => go(p, `/#/${WSB}/interview/mock`), steps: {
    "i-cq-1": async (p) => {
      await click(p, top(p, ui("i-cq-1", 0)));
      await click(p, side(p, ui("i-cq-1", 1)));
      await click(p, p.getByRole("button", { name: ui("i-cq-1", 2), exact: true }));
      await expect(dlg(p).locator(".loading")).toHaveCount(0, LOAD);
    },
    "i-cq-2": async (p) => {
      await click(p, dlg(p).getByRole("link", { name: ui("i-cq-2"), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "i-cq-3": async (p) => {
      await click(p, p.getByRole("button", { name: ui("i-cq-3", 0), exact: true }));
      await type(p, p.getByLabel("1번째 질문", { exact: true }), "이 학교에 지원한 까닭을 말해 보세요.");
      await click(p, p.getByRole("button", { name: ui("i-cq-3", 1), exact: true }));
      await expect(p.getByRole("button", { name: ui("i-cq-3", 1), exact: true })).toBeDisabled(LOAD);
    },
  } },
  // 지원·합격 목록에서 시작(홈을 거치면 첫 그림이 크기 한도 를 넘음)
  { id: "p-pass", prep: (p) => go(p, `/#/${WS}/apply`, true), steps: {
    "p-ps-1": async (p) => {
      await click(p, top(p, ui("p-ps-1", 0)));
      await expect(p.getByRole("heading", { name: ui("p-ps-1", 1), exact: true })).toBeVisible(LOAD);
      await click(p, p.getByRole("button", { name: `${NAMES[1]} 지원학교 · 담당 ${ui("p-ps-1", 2)}`, exact: true }));
      await expect(dlg(p).getByLabel(ui("p-ps-2", 0), { exact: true })).toBeVisible(LOAD);
    },
    "p-ps-2": async (p) => {
      await type(p, dlg(p).getByLabel(ui("p-ps-2", 0), { exact: true }), AD.gift);
      await type(p, dlg(p).getByLabel(ui("p-ps-2", 1), { exact: true }), AD.sch);
      await click(p, dlg(p).getByRole("button", { name: ui("p-ps-2", 2), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      // 처음 탭은 영재학교(영재학교 학생이 없으면 과학고 — 원장님 12-22 11번): 켜진 탭의 지원학교가 줄에 보임
      await expect(stuRow(p, NAMES[1])).toContainText(new RegExp(`${AD.sch}|${AD.gift}`), LOAD);
    },
    "p-ps-3": async (p) => {
      await click(p, p.getByRole("tab", { name: ui("p-ps-3", 0), exact: true }));
      await rest(p, 500);
      await click(p, p.getByRole("tab", { name: ui("p-ps-3", 1), exact: true }));
      await choose(p, p.getByLabel(`${NAMES[1]} 과학고 1차 합불`, { exact: true }), "합");
      await expect(p.locator(".head")).toContainText("저장됨", LOAD);
    },
    "p-ps-4": async (p) => {
      await noClipboard(p);
      await click(p, p.getByRole("button", { name: `${NAMES[1]} ${ui("p-ps-4", 0)}`, exact: true }));
      await expect(p.locator("#toasts")).toContainText("링크", LOAD);
      await point(p, p.getByRole("columnheader", { name: ui("p-ps-4", 1) }));
      await click(p, p.getByRole("button", { name: `${NAMES[1]} 문자에 붙일 글 복사`, exact: true }));
      await expect(p.locator("#toasts")).toContainText("문자 글과 링크를 복사했습니다", LOAD); // 서버에 다녀온 뒤에 끝낸다
      await rest(p, 900);
    },
  }, done: async () => { sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area = 'admission'`); } },
  { id: "p-fo", prep: (p) => go(p, `/#/${WSB}/essay`, true), steps: {
    "p-fo-1": async (p) => {
      await click(p, top(p, ui("p-fo-1", 0)));
      await expect(p.getByRole("heading", { name: ui("p-fo-1", 1), exact: true })).toBeVisible(LOAD);
      await click(p, p.getByRole("button", { name: `${NAMES[5]} 지원학교 · 담당 ${ui("p-fo-1", 2)}`, exact: true }));
      await choose(p, fld(p, ui("p-fo-1", 3)), AD.foSch);
      await click(p, dlg(p).getByRole("button", { name: ui("p-fo-1", 4), exact: true }));
      await click(p, p.getByRole("dialog", { name: "지원학교 정하기" }).getByRole("button", { name: "정하기", exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await expect(stuRow(p, NAMES[5])).toContainText(AD.foSch, LOAD);
    },
    "p-fo-2": async (p) => {
      for (const n of [0, 1]) {
        await choose(p, p.getByLabel(`${NAMES[5]} ${ui("p-fo-2", n)} 합불`, { exact: true }), "합");
        await expect(p.locator(".head")).toContainText("저장됨", LOAD);
      }
    },
    "p-fo-3": async (p) => {
      await noClipboard(p);
      await point(p, p.getByRole("columnheader", { name: ui("p-fo-3", 0) }));
      await click(p, p.getByRole("button", { name: `${NAMES[5]} 링크 복사`, exact: true }).and(p.getByText(ui("p-fo-3", 1), { exact: true })));
      await expect(p.locator("#toasts")).toContainText("링크", LOAD);
      await point(p, p.getByRole("columnheader", { name: ui("p-fo-3", 2) }));
      await click(p, p.getByRole("button", { name: `${NAMES[5]} 문자에 붙일 글 복사`, exact: true }).and(p.getByText(ui("p-fo-3", 3), { exact: true })));
      await expect(p.locator("#toasts")).toContainText("문자 글과 링크를 복사했습니다", LOAD); // 서버에 다녀온 뒤에 끝낸다
      await rest(p, 900);
    },
  }, done: async () => { sql(`update core.workspace_areas set ready = false where workspace_id = '${WSB}' and area = 'admission'`); } },
  // 온라인 진단(작업공간 B, content_diag.ts): 새 시험지 '가상 진단 B'는 만들고 문항·묶음 하나씩만(시험지 고르기 차례를 보이려고).
  //   응시·채점·기록·성적표는 dgSeed 의 '가상 진단 A'(응시 둘) + 응시 화면에서 학생이 직접 본 응시 하나(d-student)
  { id: "d-paper", prep: async (p) => { await dgSeed(p); await go(p, dgUrl("sessions"), true); }, steps: {
    "dg-paper-1": async (p) => {
      await click(p, side(p, ui("dg-paper-1", 0)));
      await click(p, p.getByRole("button", { name: ui("dg-paper-1", 1), exact: true }));
      await expect(dlg(p).getByRole("heading", { name: "새 시험지" })).toBeVisible(LOAD);
    },
    "dg-paper-2": async (p) => {
      await type(p, dlg(p).getByLabel(ui("dg-paper-2", 0), { exact: true }), "가상 진단 B");
      await type(p, dlg(p).getByLabel("대상 학년", { exact: true }), "중2");
      await click(p, dlg(p).getByRole("button", { name: ui("dg-paper-2", 1), exact: true }));
      await expect(p.locator(".main table")).toContainText("가상 진단 B", LOAD);
    },
    "dg-paper-3": async (p) => {
      const pick = p.locator("aside.side").getByLabel(ui("dg-paper-3", 0), { exact: true });
      await chooseLabel(p, pick, "가상 진단 B");
      await expect(p).toHaveURL(/[?&]p=\d+/);
    },
  } },
  { id: "d-question", prep: async () => {}, steps: {
    "dg-q-1": async (p) => {
      await click(p, side(p, ui("dg-q-1", 0)));
      await click(p, p.getByRole("button", { name: ui("dg-q-1", 1), exact: true }));
      await expect(dlg(p).getByRole("heading", { name: "새 문항" })).toBeVisible(LOAD);
    },
    "dg-q-2": async (p) => {
      const d = dlg(p);
      await chooseLabel(p, d.getByLabel("영역", { exact: true }), "독해 (Reading)");
      await type(p, d.getByLabel(ui("dg-q-2", 0), { exact: true }), "가상 질문 하나");
      for (const [i, t] of ["사과", "배", "감"].entries()) await type(p, d.getByLabel(`보기 ${i + 1}`, { exact: true }), t);
      await click(p, d.getByLabel("보기 2 정답", { exact: true }));
    },
    "dg-q-3": async (p) => {
      await click(p, dlg(p).getByRole("button", { name: ui("dg-q-3", 0), exact: true }));
      await expect(p.locator(".main table").first()).toContainText("가상 질문 하나", LOAD);
    },
    "dg-q-4": async (p) => {
      await click(p, p.getByRole("button", { name: ui("dg-q-4", 0), exact: true }));
      const d = dlg(p);
      await type(p, d.getByLabel("묶음 지문", { exact: true }), "가상 지문입니다.");
      await click(p, d.getByLabel("1번 묶기", { exact: true }));
      await click(p, d.getByRole("button", { name: ui("dg-q-4", 1), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
  } },
  { id: "d-class", prep: async () => {}, steps: {
    "dg-cls-1": async (p) => {
      await click(p, side(p, ui("dg-cls-1", 0)));
      const tab = p.getByRole("tab", { name: ui("dg-cls-1", 1), exact: true });
      await expect(tab).toHaveAttribute("aria-selected", "true", LOAD);
      await point(p, tab);
    },
    "dg-cls-2": async (p) => {
      await type(p, p.getByLabel(ui("dg-cls-2", 0), { exact: true }), "중2");
      await click(p, p.getByRole("button", { name: ui("dg-cls-2", 1), exact: true }));
      await expect(p.getByRole("heading", { name: "중2 학급" })).toBeVisible(LOAD);
    },
    "dg-cls-3": async (p) => {
      const add = p.getByRole("button", { name: ui("dg-cls-3", 0), exact: true });
      for (const [i, n] of ["가상A반", "가상B반"].entries()) {
        const box = p.getByLabel(`${i + 1}번째 학급 이름`, { exact: true });
        if (!(await box.count())) await click(p, add); // 학년을 더하면 빈 줄 하나가 있을 수 있다
        await type(p, box, n);
      }
    },
    "dg-cls-4": async (p) => {
      await click(p, p.locator(".head").getByRole("button", { name: ui("dg-cls-4", 0), exact: true }));
      await expect(p.locator(".head").getByRole("button", { name: "저장", exact: true })).toBeDisabled(LOAD);
      await expect(p.locator(".main").getByText("저장 안 됨", { exact: true })).toHaveCount(0, LOAD); // 보내는 동안에도 단추는 꺼져 있어, 끝난 뒤에 다음 화면으로
    },
  } },
  { id: "d-take", prep: (p) => go(p, dgUrl("papers")), steps: {
    "dg-take-1": async (p) => {
      await click(p, side(p, ui("dg-take-1", 0)));
      await click(p, p.locator(".head").getByRole("button", { name: ui("dg-take-1", 1), exact: true }));
      await expect(dlg(p).getByRole("heading", { name: "입장 코드 발급" })).toBeVisible(LOAD);
    },
    "dg-take-2": async (p) => {
      const d = dlg(p);
      await type(p, d.getByLabel(ui("dg-take-2", 0), { exact: true }), DG.taker);
      await chooseLabel(p, fld(p, ui("dg-take-2", 1)), "중2");
      await chooseLabel(p, fld(p, ui("dg-take-2", 2)), "가상A반");
      await click(p, d.getByRole("button", { name: ui("dg-take-2", 3), exact: true }));
      await expect(dlg(p).getByTestId("diag-code")).toHaveText(/^[A-Z2-9]{4} [A-Z2-9]{4}$/, LOAD);
    },
    "dg-take-3": async (p) => {
      DG.code = (await dlg(p).getByTestId("diag-code").innerText()).replace(/\s/g, "");
      await rest(p, 1200);
      await click(p, dlg(p).getByRole("button", { name: ui("dg-take-3", 0), exact: true }));
      await expect(p.locator(".main table tr", { hasText: DG.taker })).toContainText("코드 줌", LOAD);
    },
    "dg-take-4": async (p) => {
      await click(p, p.getByRole("button", { name: ui("dg-take-4", 0), exact: true }));
      await point(p, dlg(p).getByRole("button", { name: ui("dg-take-4", 1), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: ui("dg-take-4", 2), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
  } },
  // 학생 응시 화면(로그인 없는 ?diag=1): 선생님 로그인은 그대로 두고 이 탭만 응시 화면으로(다음 일은 관리 화면 주소로 돌아감)
  { id: "d-student", prep: (p) => go(p, "/?diag=1"), steps: {
    "dg-stu-1": async (p) => {
      await type(p, p.getByLabel(ui("dg-stu-1", 0), { exact: true }), DG.code);
      await type(p, p.getByLabel(ui("dg-stu-1", 1), { exact: true }), DG.taker);
      await click(p, p.getByRole("button", { name: ui("dg-stu-1", 2), exact: true }));
      await expect(p.getByRole("region", { name: "응시자 확인" })).toBeVisible(LOAD);
    },
    "dg-stu-2": async (p) => {
      await rest(p, 900);
      await click(p, p.getByRole("button", { name: ui("dg-stu-2", 0), exact: true }));
      await expect(p.getByRole("timer", { name: "남은 시간" })).toBeVisible(LOAD);
    },
    "dg-stu-3": async (p) => {
      const next = p.getByRole("button", { name: ui("dg-stu-3", 0), exact: true });
      await click(p, p.getByRole("radio", { name: /가상 둘/ }));
      await click(p, next);
      await click(p, p.getByRole("checkbox", { name: /가상 가/ }));
      await click(p, p.getByRole("checkbox", { name: /가상 다/ }));
      await click(p, next);
      await type(p, p.getByLabel("3번 답", { exact: true }), "apple");
      await click(p, p.getByRole("button", { name: "4번", exact: true }));
      await type(p, p.getByLabel("4번 답", { exact: true }), "가상 작문 답입니다.");
    },
    "dg-stu-4": async (p) => {
      await click(p, p.locator(".dx-bar").getByRole("button", { name: ui("dg-stu-4", 0), exact: true }));
      await click(p, p.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: ui("dg-stu-4", 1), exact: true }));
      const again = p.getByRole("button", { name: ui("dg-stu-4", 2), exact: true });
      await expect(again).toBeVisible(LOAD);
      await rest(p, 900);
      await click(p, again);
      await expect(p.getByLabel("입장 코드", { exact: true })).toHaveValue("", LOAD);
    },
  } },
  // 학생이 [시험 시작]을 누르면 이 PC 의 선생님 로그인이 풀린다(diag/exam/boot.ts signOutTeacher) — 다시 로그인하고 관리 화면으로
  { id: "d-grade", prep: async (p) => { await p.goto("/"); await loginAs(p, OWNER.email, OWNER.name); await go(p, dgUrl("papers"), true); }, steps: {
    "dg-grade-1": async (p) => {
      await click(p, side(p, ui("dg-grade-1", 0)));
      await click(p, p.getByRole("group", { name: "채점 상태" }).getByRole("button", { name: ui("dg-grade-1", 1), exact: true }));
      await expect(p.getByTestId("diag-grading")).toContainText(DG.taker, LOAD);
    },
    "dg-grade-2": async (p) => {
      await click(p, p.getByTestId("diag-grading").locator("tr", { hasText: DG.taker }).getByRole("button", { name: ui("dg-grade-2", 0) }));
      const d = dlg(p);
      await expect(d.getByRole("heading", { name: "채점" })).toBeVisible(LOAD);
      await type(p, d.getByTestId("diag-score-4"), "3");
      await click(p, d.getByRole("button", { name: ui("dg-grade-2", 1), exact: true }));
      await expect(p.locator("#toasts .toast").last()).toContainText("저장했습니다.", LOAD);
    },
    "dg-grade-3": async (p) => {
      const d = dlg(p);
      await point(p, d.getByRole("button", { name: ui("dg-grade-3", 1), exact: true }));
      await click(p, d.getByRole("button", { name: ui("dg-grade-3", 0), exact: true }));
      await expect(p.locator("#toasts .toast").last()).toContainText("확정했습니다.", LOAD);
      // 확정한 채점 옆 창은 열린 채 남는다 — 닫고 위 단추를 가리킨다
      await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
      await point(p, p.locator(".main").getByRole("button", { name: ui("dg-grade-3", 2), exact: true }));
    },
  } },
  { id: "d-manual", prep: async (p) => { await p.keyboard.press("Escape"); await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD); await go(p, dgUrl("grading")); }, steps: {
    "dg-man-1": async (p) => {
      await click(p, side(p, ui("dg-man-1", 0)));
      await type(p, p.locator(".main").getByLabel(ui("dg-man-1", 1), { exact: true }), "가상종이");
      await expect(mfld(p, ui("dg-man-1", 2)), "학급 목록이 온 뒤 = 고르기 칸").toHaveJSProperty("tagName", "SELECT", LOAD); await chooseLabel(p, mfld(p, ui("dg-man-1", 2)), "중2");
      await point(p, mfld(p, ui("dg-man-1", 3)));
    },
    "dg-man-2": async (p) => {
      const g = p.getByRole("group", { name: "입력 꼴" });
      await click(p, g.getByRole("button", { name: ui("dg-man-2", 1), exact: true }));
      await click(p, g.getByRole("button", { name: ui("dg-man-2", 0), exact: true }));
      for (const [n, v] of [[1, "2"], [2, "1"], [3, "3"], [4, "2"]] as const) await type(p, p.getByLabel(`${n}번 점수`, { exact: true }), v);
    },
    "dg-man-3": async (p) => {
      await point(p, p.getByRole("button", { name: ui("dg-man-3", 1), exact: true }));
      await click(p, p.getByRole("button", { name: ui("dg-man-3", 0), exact: true }));
      await expect(p.locator(".main table").last()).toContainText("가상종이", LOAD);
    },
  } },
  { id: "d-records", prep: (p) => go(p, dgUrl("manual")), steps: {
    "dg-rec-1": async (p) => {
      await click(p, side(p, ui("dg-rec-1", 0)));
      const year = String(calYear);
      await chooseLabel(p, mfld(p, ui("dg-rec-1", 1)), `${year}년`);
      await chooseLabel(p, mfld(p, ui("dg-rec-1", 2)), "중2");
    },
    "dg-rec-2": async (p) => {
      await click(p, p.locator(".main table tr", { hasText: "가상학생나" }).getByRole("button", { name: ui("dg-rec-2", 0) }));
      const d = dlg(p);
      await expect(d.getByRole("heading", { name: "응시 기록 고치기" })).toBeVisible(LOAD);
      await chooseLabel(p, fld(p, "학급"), "가상A반");
      await point(p, d.getByRole("button", { name: ui("dg-rec-2", 2), exact: true }));
      await click(p, d.getByRole("button", { name: ui("dg-rec-2", 1), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
    "dg-rec-3": async (p) => {
      await point(p, p.getByRole("checkbox", { name: ui("dg-rec-3", 0), exact: true }));
      await click(p, p.getByRole("checkbox", { name: "가상학생나 고르기" }));
      await click(p, p.getByRole("button", { name: ui("dg-rec-3", 1, 1), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: "삭제", exact: true }));
      await expect(p.locator(".main table")).not.toContainText("가상학생나", LOAD);
    },
    "dg-rec-4": async (p) => {
      await click(p, p.getByRole("button", { name: ui("dg-rec-4", 0), exact: true }));
      await click(p, p.getByRole("checkbox", { name: "가상학생나 고르기" }));
      await click(p, p.getByRole("button", { name: ui("dg-rec-4", 1, 1), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: "되살리기", exact: true }));
      await expect(p.locator(".main table")).not.toContainText("가상학생나", LOAD); // 삭제한 기록 목록에서 빠짐
      await click(p, p.getByRole("button", { name: "삭제한 기록 접기", exact: true }));
      await expect(p.locator(".main table")).toContainText("가상학생나", LOAD);
    },
  } },
  { id: "d-avg", prep: (p) => go(p, dgUrl("attempts")), steps: {
    "dg-avg-1": async (p) => {
      await click(p, side(p, ui("dg-avg-1", 0)));
      await click(p, p.getByRole("tab", { name: ui("dg-avg-1", 1), exact: true }));
      await chooseLabel(p, p.locator(".main").getByLabel(ui("dg-avg-1", 2), { exact: true }), "중2");
      await expect(p.getByRole("heading", { name: "중2 학급 평균" })).toBeVisible(LOAD);
    },
    "dg-avg-2": async (p) => {
      for (const [k, v] of [["Listening", "2"], ["Reading", "2"], ["Writing", "1"]] as const) await type(p, p.getByLabel(`가상A반 ${k}`, { exact: true }), v);
      await p.keyboard.press("Tab"); await rest(p, 900);
    },
    "dg-avg-3": async (p) => {
      await click(p, p.getByRole("button", { name: ui("dg-avg-3", 0), exact: true }));
      await click(p, p.locator(".head").getByRole("button", { name: ui("dg-avg-3", 1), exact: true }));
      await click(p, dlg(p).getByRole("button", { name: "저장", exact: true })); // 이미 응시한 학생이 있어 뜨는 확인 창
      await expect(p.locator(".head").getByRole("button", { name: "저장", exact: true })).toBeDisabled(LOAD);
      await expect(p.locator(".main").getByText("저장 안 됨", { exact: true })).toHaveCount(0, LOAD);
    },
  } },
  { id: "d-report", prep: (p) => go(p, dgUrl("attempts")), steps: {
    "dg-rep-1": async (p) => {
      await click(p, side(p, ui("dg-rep-1", 0)));
      await click(p, p.getByTestId("diag-report-list").locator("tr", { hasText: DG.taker }).getByRole("button", { name: new RegExp(` ${ui("dg-rep-1", 1)}$`) }));
      await expect(dlg(p).getByRole("heading", { name: "진단 성적표" })).toBeVisible(LOAD);
    },
    "dg-rep-2": async (p) => {
      const box = dlg(p).getByLabel(ui("dg-rep-2", 0), { exact: true });
      await type(p, box, "가상 종합 코멘트입니다. 듣기와 독해가 고르게 좋습니다.");
      await click(p, box.locator("xpath=..").getByRole("button", { name: ui("dg-rep-2", 1), exact: true }));
      await expect(p.locator("#toasts .toast").last()).toContainText("저장", LOAD);
      await expect(dlg(p).getByText("가상 종합 코멘트입니다.").first(), "성적표에 바로 나옴").toBeVisible(LOAD); // 알림이 뜬 뒤 성적표가 다시 그려진다 — 그 전에 재면 글 지문에 이 줄이 없다
    },
    "dg-rep-3": async (p) => {
      const d = dlg(p);
      await point(p, d.getByRole("button", { name: ui("dg-rep-3", 0), exact: true }));
      await point(p, d.getByRole("button", { name: ui("dg-rep-3", 1), exact: true }));
      await click(p, d.getByRole("button", { name: ui("dg-rep-3", 2), exact: true }));
      await expect(p.locator("dialog[open]")).toHaveCount(0, LOAD);
    },
  } },
  // 공통 글 b-cond-b(작업공간 B, 단계마다 그림): 입시 네 메뉴가 같이 쓰는 학년도 = 조건 줄 · 내신 조건 줄 · 고른 조건은 옆 화면에서도 그대로
  { id: "b-cond-b", prep: async (p) => { menusB(true); await go(p, `/#/${WSB}/record`, true); }, pre: { "b-cond-b-2": (p) => go(p, SB.url("input")) }, steps: {
    "b-cond-b-1": async (p) => {
      const y = hcond(p).getByLabel(`입시 ${ui("b-cond-b-1")}`, { exact: true }); // 읽어 주는 이름은 '입시 학년도'
      await point(p, y); await rest(p, 900);
    },
    "b-cond-b-2": async (p) => { for (const n of [0, 1, 2]) { await point(p, hcond(p).getByLabel(ui("b-cond-b-2", n), { exact: true })); await rest(p, 300); } },
    "b-cond-b-3": async (p) => {
      await point(p, side(p, ui("b-cond-b-3", 0)));
      await choose(p, hcond(p).getByLabel("학년", { exact: true }), "2"); await idle(p);
      await click(p, side(p, ui("b-cond-b-3", 1))); await idle(p);
      await expect(p.getByRole("heading", { level: 1, name: ui("b-cond-b-3", 1), exact: true })).toBeVisible(LOAD);
      await expect(hcond(p).getByLabel("학년", { exact: true })).toHaveValue("2", LOAD);
      await point(p, hcond(p).getByLabel("학년", { exact: true })); await rest(p, 600);
    },
  }, done: async () => menusB(false) },
  // 공통 글 b-cond 첫 단계(그림 하나): 메뉴 전체 고르기는 왼쪽 위 칸, 화면 조건(주·반)은 조건 줄
  { id: "b-cond", prep: (p) => go(p, `/#/${WS}/class/c${S.cB}/summary`, true), steps: {
    "b-cond-1": async (p) => {
      await choose(p, mtop(p).getByLabel(ui("b-cond-1", 0), { exact: true }), String(S.cA));
      await point(p, mtop(p).getByLabel(ui("b-cond-1", 1), { exact: true })); // 학기도 고르는 칸
      await click(p, side(p, ui("c-input-1")));
      const c = p.locator(".head .cond"); // 주간 기록의 조건 줄(c-input-2 와 같은 칸)
      await point(p, c.getByLabel(ui("c-input-2", 0), { exact: true }));
      await point(p, c.getByLabel(ui("c-input-2", 1), { exact: true }));
    },
  } },
];

/** 지문(guide_look.ts)에서 ＊ 로 가리는 가상 자료 글자(학생·센터·작업공간·계정 이름) — 자료만 바뀌어서는 다르지 않게 */
export const DATA = [...NAMES, NEW, C1, C2, OWNER.name, "작업공간 A", "작업공간 B", ...Object.values(USERS), PEND.email, PEND.name];

/** 시작 화면: 주소로 가서 그려질 때까지(불러오는 중이 없어질 때까지). fresh = 다시 읽기(영역을 켜고 끈 뒤 위 띠 메뉴를 새로 받게 — 주소 # 만 바꾸면 앞 메뉴가 남음) */
async function go(page: Page, url: string, fresh = false): Promise<void> {
  // 새로 읽기는 빈 쪽을 거쳐 연다: 주소로 간 뒤 곧바로 다시 읽으면, 그 사이 화면이 고른 조건(학생 명단의 연도·구분)을 주소에 적었는지에 따라 다시 읽은 명단이 달랐다(s-rep-1~3)
  //   떠나는 순간 앞 화면이 제 주소를 고쳐 적으면(학생 화면의 y · k · sl) 옮기기가 끊긴다(CI 흔들림 PR 630) — 그 까닭일 때만 다시 옮긴다
  if (fresh) await expect(async () => { await page.goto("about:blank").catch((e: Error) => { if (!e.message.includes("interrupted by another navigation")) throw e; }); expect(page.url()).toBe("about:blank"); }).toPass({ timeout: 10_000 });
  await page.goto(url);
  await settled(page);
  await page.mouse.move(at.x, at.y);
}
