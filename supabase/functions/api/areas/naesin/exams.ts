// 성적 › 내신(영역 scores_naesin) + 내신·분석이 같이 쓰는 과목·센터 목록 — 5-A 뼈대.
// 권한(결정 등록부 Q-03 확정): 보기 = 열람, 성적 입력 = 입력(5-B), 과목·학교·선택 목록·가져오기·시험 삭제 = 관리. 서버가 막는다.
// 센터 범위는 lib/naesin_scope.ts 한 곳에서 확인한다(원본은 센터 비밀번호, 53번 C-24·F-03).
// 원본 naesin 서버 bootstrap(S-07)·resultList(S-25)·resultRev(S-26)·saveSubjects(S-10)에 해당한다. 시험 한 단위 = 센터×학년도×학기×중간/기말×과목(Q-01).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { requireArea } from "../../lib/perm.ts";
import { fail, sha256, str, strIn } from "../../lib/util.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { examName } from "../../lib/naesin_calc.ts";
import { naesinAdminScope, naesinCenter, naesinCenters, naesinExamOf, periodIn, semIn, subjectIn, yearIn } from "../../lib/naesin_scope.ts";
import { paperYears, scoreYears } from "../../lib/naesin_year.ts";
import { peopleSum, rowsOf, tagsOf } from "../../lib/naesin_rows.ts"; // 한 시험의 응시 줄(삭제 안 된 것) — 입력(5-B)과 같은 모양
import results from "./results.ts"; // 성적 결과 원자료(5-C) — handler.ts 를 고치지 않으려고 이 파일이 같이 내보낸다
import pick from "./pick.ts"; // 조건 줄 한 번 조회·과목 순서(새 [내신] 메뉴 화면용, 서버 바탕 3) — 같은 까닭으로 이 파일이 같이 내보낸다
import homepage from "./homepage.ts"; // 우수자 명단 → 홈페이지로 보내기(항목 99) — 같은 까닭으로 이 파일이 같이 내보낸다

const AREA = "scores_naesin";
const BOTH = ["scores_naesin", "analysis"];

/** 그 센터들에 시험(내신 시험·기출 분석)이 있는 학년도(큰 것부터) — 고르는 칸의 목록. 처음 여는 해는 이것이 아니라 filled(lib/naesin_year.ts)로 정한다 */
export async function naesinYears(tx: Tx, ws: string, ids: number[]): Promise<number[]> {
  const years = await tx`select distinct school_year from (
                           select school_year from assess.assessments where workspace_id = ${ws} and kind = 'naesin' and status = 'active' and center_id = any(${ids})
                           union select p.school_year from exam_analysis.papers p join org.schools s on s.id = p.school_id where p.workspace_id = ${ws} and s.center_id = any(${ids})
                         ) y order by 1 desc`;
  return years.map((y) => y.school_year as number);
}
/** 한 센터·학년도의 내신 시험 목록(rows = 응시 줄, scored = 점수 넣은 줄). 시험 목록(naesinExamList)과 첫 화면이 같이 쓴다. */
export async function naesinExams(tx: Tx, ws: string, cid: number, year: number) {
  // kind 조건(응시 줄의 kind 는 시험의 kind 와 늘 같다 — 0012 트리거)이 있어야 내신 줄 색인(attempts_naesin_list_idx)을 쓴다. 없으면 시험마다 응시 줄 표 전체를 두 번 훑는다
  return await tx`
    select x.id::int as id, x.semester, x.period, x.subject, x.rev, x.updated_at, n.rows, n.scored
    from assess.assessments x cross join lateral (
      select count(*)::int as rows, count(a.score)::int as scored from assess.attempts a where a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null) n
    where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and x.center_id = ${cid} and x.school_year = ${year}
    order by x.subject, x.semester, x.period desc`;
}

const subjectList = (tx: Tx, cid: number) => tx`select id::int as id, center_id::int as center_id, name, layout, sort, active
                                                    from exam_analysis.subjects where center_id = ${cid} order by sort, name`;
/** 그 과목으로 넣은 기록(내신 시험 · 문항 분석 시험)이 있는가 */
async function subjectUsed(tx: Tx, cid: number, name: string): Promise<boolean> {
  const [r] = await tx`select (exists (select 1 from assess.assessments where kind = 'naesin' and center_id = ${cid} and subject = ${name})
                          or exists (select 1 from exam_analysis.papers p join org.schools sc on sc.id = p.school_id where sc.center_id = ${cid} and p.subject = ${name})) as used`;
  return r.used as boolean;
}
/** 과목 줄에는 판(ver)이 없어 내용으로 만든 숫자를 판 대신 쓴다(lib/resend.ts keep · sameAsSent). 순서는 다른 과목을 옮겨도 바뀌므로 넣지 않는다 */
const subjectVer = async (s: Record<string, unknown>): Promise<number> => parseInt((await sha256(JSON.stringify([s.name, s.layout, s.active === true]))).slice(0, 12), 16);

export default [
  defineAction({
    // 처음 화면(원본 bootstrap S-07): 내 범위의 센터·과목·학교·학년도 목록.
    //   센터 범위는 화면이 보낸 영역(area: 성적 화면 = scores_naesin, 분석 화면 = analysis)의 권한으로 정한다(검수 L-1 — 두 영역의 센터 범위가 다를 수 있음).
    name: "naesinBoot", who: { area: BOTH, need: "viewer" },
    run: async ({ tx, ws, me, body: b }) => {
      const area = b.area == null || b.area === "" ? AREA : String(b.area);
      if (!BOTH.includes(area)) fail("영역이 올바르지 않습니다.");
      const acc = await requireArea(tx, me, ws, area, "viewer");
      if (!me.is_owner) {
        const [r] = await tx`select ready from core.workspace_areas where workspace_id = ${ws} and area = ${area}`;
        if (!r?.ready) fail("아직 열지 않은 영역입니다. 원장님이 영역을 켠 뒤에 쓸 수 있습니다.", 403, "area_closed");
      }
      const ids = await naesinCenters(tx, ws, acc);
      const centers = await tx`select id::int as id, name, display_name, sort from org.centers where id = any(${ids}) order by sort, name`;
      const subjects = await tx`select id::int as id, center_id::int as center_id, name, layout, sort, active
                                from exam_analysis.subjects where center_id = any(${ids}) order by center_id, sort, name`;
      const schools = await tx`select id::int as id, center_id::int as center_id, name, level, sort, active
                               from org.schools where workspace_id = ${ws} and center_id = any(${ids}) and level in ('중', '고') order by center_id, level, sort, name`;
      return { ok: true, centers, subjects, schools, years: await naesinYears(tx, ws, ids), filled: await (area === AREA ? scoreYears : paperYears)(tx, ws, ids) };
    },
  }),

  defineAction({
    // 한 센터·학년도의 내신 시험 목록(사이드바 시험 4개 옆 응시 인원). 시험은 성적을 처음 넣을 때 생기므로 없는 칸은 화면이 빈칸으로 둔다.
    name: "naesinExamList", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      return { ok: true, exams: await naesinExams(tx, ws, cid, yearIn(b.school_year)) };
    },
  }),

  defineAction({
    // 시험 하나 열기(원본 resultList S-25): id 로, 또는 (센터·학년도·학기·시험·과목)으로. 없으면 exam = null, 줄 없음.
    name: "naesinExamGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      let id: number | null = null;
      if (b.id != null && b.id !== "") id = (await naesinExamOf(tx, ws, access!, b.id)).id;
      else {
        const cid = await naesinCenter(tx, ws, access!, b.center_id);
        const subj = await subjectIn(tx, cid, b.subject);
        const [e] = await tx`select id::int as id from assess.assessments where workspace_id = ${ws} and kind = 'naesin' and status = 'active'
                             and center_id = ${cid} and school_year = ${yearIn(b.school_year)} and semester = ${semIn(b.semester)}
                             and period = ${periodIn(b.period)} and subject = ${subj.name}`;
        id = e?.id ?? null;
      }
      if (id == null) return { ok: true, exam: null, rows: [] };
      const exam = await naesinExamOf(tx, ws, access!, id), people = await peopleSum(tx, id); // 줄보다 먼저 읽는다(sync.ts naesinChanged)
      return { ok: true, people, exam: { ...exam, title: examName(exam.school_year, exam.semester, exam.period) + " " + exam.subject }, rows: await rowsOf(tx, id), same: await tagsOf(tx, id) };
    },
  }),

  defineAction({
    // 시험 만들기(입력 권한): 성적을 처음 넣을 때 화면이 부른다(5-B). 같은 단위가 이미 있으면 그 시험을 돌려준다.
    name: "naesinExamEnsure", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      const year = yearIn(b.school_year), sem = semIn(b.semester), per = periodIn(b.period);
      const subj = await subjectIn(tx, cid, b.subject, true);
      await tx`select pg_advisory_xact_lock(hashtext(${`naesin-exam|${ws}|${cid}|${year}|${sem}|${per}|${subj.name}`}))`;
      const [e] = await tx`select id::int as id from assess.assessments where workspace_id = ${ws} and kind = 'naesin' and status = 'active'
                           and center_id = ${cid} and school_year = ${year} and semester = ${sem} and period = ${per} and subject = ${subj.name}`;
      if (e) return { ok: true, id: e.id, created: false };
      const title = `${examName(year, sem, per)} ${subj.name}`;
      const [n] = await tx`insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject, created_by, updated_by)
                           values (${ws}, 'naesin', ${year}, ${title}, ${cid}, ${sem}, ${per}, ${subj.name}, ${me.email}, ${me.email}) returning id::int as id`;
      await log(tx, me.email, "내신 시험 만들기", { id: n.id, center_id: cid, title }, ws, AREA);
      return { ok: true, id: n.id, created: true };
    },
  }),

  defineAction({
    // 과목 저장(관리, 원본 saveSubjects S-10·B-37): 새 과목(이름·형식) · 순서·사용 켜고 끄기 · 기록 없는 과목 지우기.
    //   이름·형식은 만든 뒤 바꾸지 않는다. 기록(내신 시험·문항 분석 시험)이 있으면 지우지 못하고 끄기만. 사용 중 과목은 1개 이상.
    //   센터 범위(검수 K4mN 중간-1): 성적 화면·분석 화면이 같이 부르고 두 영역의 센터 범위가 다를 수 있으므로,
    //   '관리 권한 있고 열린' 영역마다 따로 확인해 그중 하나라도 이 센터를 맡으면 통과(registry 가 넘긴 access 는 앞 영역 하나뿐).
    //   단계가 모자라거나 닫힌 영역의 범위는 넣지 않는다 — 넓어져 새는 길 없음.
    //   새 과목의 답만 잃은 뒤(lib/resend.ts): 이름 · 형식을 고쳐 다시 보내면 앞서 만든 과목을 고친다(잘못 적은 과목이 남지 않게).
    name: "naesinSubjectSave", who: { area: BOTH, need: "admin" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const scope = await naesinAdminScope(tx, me, ws, access!); // 과목 순서(naesinSubjectMove)와 같은 범위 계산(lib/naesin_scope.ts)
      const cid = await naesinCenter(tx, ws, scope, b.center_id);
      await tx`select pg_advisory_xact_lock(hashtext(${`naesin-subjects|${cid}`}))`;
      const sort = Number.isInteger(Number(b.sort)) ? Number(b.sort) : 0, active = b.active !== false;
      let id: number;
      if (b.id == null || b.id === "") {
        const name = strIn(b.name, 20, "과목 이름은"), layout = String(b.layout);
        if (!name) fail("과목 이름을 입력하세요.");
        if (layout !== "basic" && layout !== "english") fail("입력 형식은 단원·난이도형 또는 출처·유형형입니다.");
        const rs = await resendOf(tx, ws, "naesinSubjectSave", b.client_key, me.email, b.was_keys);
        const [old] = rs.had ? await tx`select id::int as id, name, layout, active from exam_analysis.subjects where id = ${Number(rs.had)} and center_id = ${cid} for update` : [];
        if (old && !rs.fix) return { ok: true, again: true, subjects: await subjectList(tx, cid) };
        if (old) {
          sameAsSent(await subjectVer(old), rs);
          if (await subjectUsed(tx, cid, old.name as string)) fail(`앞서 보낸 ${old.name} 과목이 이미 만들어졌고, 그사이 그 과목으로 넣은 기록이 있습니다. 화면을 새로 고친 뒤 과목 목록을 확인해 주세요.`, 409, "conflict");
        }
        const [d] = await tx`select 1 from exam_analysis.subjects where center_id = ${cid} and name = ${name} and id <> ${old?.id ?? 0}`;
        if (d) fail("같은 이름의 과목이 이미 있습니다.", 409, "conflict");
        const [n] = old
          ? await tx`update exam_analysis.subjects set name = ${name}, layout = ${layout} where id = ${old.id} returning id::int as id, name, layout, active` // 순서 · 사용은 그대로
          : await tx`insert into exam_analysis.subjects (workspace_id, center_id, name, layout, sort, active)
                     values (${ws}, ${cid}, ${name}, ${layout}, ${sort}, ${active}) returning id::int as id, name, layout, active`;
        await rs.keep(n.id as number, await subjectVer(n));
        id = n.id as number;
      } else {
        const sid = Number(b.id);
        if (typeof b.id === "boolean" || Array.isArray(b.id) || !Number.isSafeInteger(sid) || sid < 1) fail("과목 번호가 올바르지 않습니다."); // 검수 L-2
        const [s] = await tx`select id::int as id, name, layout from exam_analysis.subjects where id = ${sid} and center_id = ${cid}`;
        if (!s) fail("없는 과목입니다.", 404, "not_found");
        if ((b.name != null && str(b.name, 20) !== s.name) || (b.layout != null && String(b.layout) !== s.layout)) fail("과목 이름·형식은 만든 뒤 바꿀 수 없습니다.");
        id = s.id;
        const used = await subjectUsed(tx, cid, s.name as string);
        if (b.delete === true) {
          if (used) fail("기록이 있는 과목은 삭제할 수 없습니다. 사용을 끄세요.", 409, "conflict");
          await tx`delete from exam_analysis.subjects where id = ${id}`;
        } else {
          await tx`update exam_analysis.subjects set active = ${active} where id = ${id}`; // 순서는 naesinSubjectMove 만 바꾼다: 화면이 함께 보낸 순서는 다른 분이 바꾸기 전 것일 수 있다
        }
      }
      const [{ n }] = await tx`select count(*)::int as n from exam_analysis.subjects where center_id = ${cid} and active`;
      if (n < 1) fail("사용 중인 과목이 하나 이상 있어야 합니다.");
      await log(tx, me.email, "내신 과목 저장", { center_id: cid, id, delete: b.delete === true }, ws, AREA);
      return { ok: true, subjects: await subjectList(tx, cid) };
    },
  }),
  ...results,
  ...pick,
  ...homepage,
];
