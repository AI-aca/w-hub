// 입시 › 외고·국제고(작업공간 B) 공통면접질문 — 보기(입력 권한 이상)·편집(관리). 7단계 PR 7-A-2(문서 58, 54번 E-11·E-15).
//   원본: interview_common_questions(학년도 × 학교, '전체' = 모든 학교 공통) + interview_common_question_schools(학교별 '전체 공통 빼기').
//   W-HUB: admission.common_interview_questions · common_interview_flags(0023).
//   편집 = 학년도 × 학교 하나의 질문 목록을 통째로 바꾼다(한 트랜잭션 — 중간에 하나라도 틀리면 하나도 바뀌지 않음, E-15).
//     질문 1~2,000자, 100개까지. 학교가 '전체'가 아니면 '전체 공통 빼기' 표시를 같이 저장한다.
//     동시 수정: 그 학교 묶음의 지문(sig: 질문 줄 번호 + 빼기 표시 ver)이 화면이 읽은 것과 다르면 409(덮어쓰지 않음).
//   보기 = 학년도의 모든 학교 묶음. school_name 을 주면 그 학교 학생이 받는 목록(학교 질문 + 빼지 않았으면 '전체' 질문)도 같이.
//   학생 링크는 이 동작을 부를 수 없다(로그인 필요 — 원본 학생 화면에도 없음).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { admWideOnly, AREA, onlyForeignAdm } from "../../lib/admission_scope.ts";
import { UNASSIGNED } from "../../lib/admission_essaysave.ts";

export const ALL_SCHOOLS = "전체";
export const CIQ_MAX = 100, CIQ_CHARS = 2000;

const yearIn = (v: unknown): number => {
  const y = Number(v);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) fail("입시 학년도를 확인하세요(예: 2027).");
  return y;
};
const schoolIn = (v: unknown): string => {
  const s = str(v, 100).replace(/\s+/g, " ");
  if (!s || s.length > 60) fail("학교를 고르세요(60자까지).");
  if (s === UNASSIGNED) fail(`'${UNASSIGNED}'에는 공통면접질문을 둘 수 없습니다.`);
  return s;
};
/** 한 학교 묶음 + 지문 */
async function groupOf(tx: Tx, ws: string, year: number, school: string) {
  const qs = await tx`select id::int as id, question, sort_order from admission.common_interview_questions
    where workspace_id = ${ws} and school_year = ${year} and school_name = ${school} order by sort_order, id`;
  const [f] = await tx`select exclude_common, ver from admission.common_interview_flags where workspace_id = ${ws} and school_year = ${year} and school_name = ${school}`;
  return { school_name: school, questions: qs.map((q) => q.question as string), exclude_common: f?.exclude_common === true,
    sig: `${qs.map((q) => q.id).join(",")}|${f?.ver ?? 0}` };
}

export default [
  defineAction({
    // 학년도의 모든 학교 묶음(+ 고를 수 있는 학교 이름 = 설정의 학교별 문항 학교) · school_name 을 주면 그 학교 학생이 받는 목록
    name: "admCiqGet", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b }) => {
      onlyForeignAdm(ws);
      const year = yearIn(b.school_year);
      const names = (await tx`select n from (
          select school_name as n, min(sort) as o from admission.essay_schools where workspace_id = ${ws} group by school_name
          union select school_name, 1000000 from admission.common_interview_questions where workspace_id = ${ws} and school_year = ${year}
          union select school_name, 1000000 from admission.common_interview_flags where workspace_id = ${ws} and school_year = ${year}) z
        group by n order by min(o), n`).map((r) => r.n as string).filter((n) => n !== UNASSIGNED && n !== ALL_SCHOOLS);
      const groups = [];
      for (const n of [ALL_SCHOOLS, ...names]) groups.push(await groupOf(tx, ws, year, n));
      let forSchool: { school_name: string; questions: { school_name: string; question: string }[] } | null = null;
      if (b.school_name != null && b.school_name !== "") {
        const s = schoolIn(b.school_name), g = groups.find((x) => x.school_name === s) ?? await groupOf(tx, ws, year, s), all = groups[0];
        forSchool = { school_name: s, questions: [...g.questions.map((q) => ({ school_name: s, question: q })),
          ...(s === ALL_SCHOOLS || g.exclude_common ? [] : all.questions.map((q) => ({ school_name: ALL_SCHOOLS, question: q })))] };
      }
      return { ok: true, school_year: year, groups, for_school: forSchool, max: CIQ_MAX, chars: CIQ_CHARS };
    },
  }),

  defineAction({
    // 한 학교 묶음 통째 저장(한 트랜잭션). sig 가 다르면 409. 바뀐 것이 없으면 그대로
    name: "admCiqSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyForeignAdm(ws);
      admWideOnly(access!, "공통면접질문");
      const year = yearIn(b.school_year), school = schoolIn(b.school_name);
      if (!Array.isArray(b.questions)) fail("질문 목록 모양이 올바르지 않습니다.");
      const raw = b.questions as unknown[];
      if (raw.length > CIQ_MAX) fail(`질문은 ${CIQ_MAX}개까지입니다.`);
      const qs = raw.map((q, i) => {
        const t = typeof q === "string" ? q.replace(/\r\n/g, "\n").trim() : fail(`${i + 1}번째 질문 모양이 올바르지 않습니다.`);
        if (!t) fail(`${i + 1}번째 질문이 비어 있습니다. 지우려면 줄을 빼 주세요.`);
        if (t.length > CIQ_CHARS) fail(`${i + 1}번째 질문은 ${CIQ_CHARS.toLocaleString()}자까지입니다.`);
        return t;
      });
      const exclude = school !== ALL_SCHOOLS && b.exclude_common === true;
      await tx`select pg_advisory_xact_lock(hashtext(${`adm-ciq|${ws}|${year}|${school}`}))`;
      const cur = await groupOf(tx, ws, year, school);
      if (String(b.sig ?? "") !== cur.sig) fail("그사이 다른 사람이 이 학교 공통면접질문을 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.", 409, "conflict");
      if (JSON.stringify(cur.questions) === JSON.stringify(qs) && cur.exclude_common === exclude) return { ok: true, unchanged: true, ...cur };
      await tx`delete from admission.common_interview_questions where workspace_id = ${ws} and school_year = ${year} and school_name = ${school}`;
      if (qs.length) {
        await tx`insert into admission.common_interview_questions ${tx(qs.map((q, i) => ({ workspace_id: ws, school_year: year, school_name: school, sort_order: i, question: q, created_by: me.email })) as never)}`;
      }
      if (school !== ALL_SCHOOLS) {
        await tx`insert into admission.common_interview_flags (workspace_id, school_year, school_name, exclude_common, updated_by) values (${ws}, ${year}, ${school}, ${exclude}, ${me.email})
          on conflict (workspace_id, school_year, school_name) do update set exclude_common = excluded.exclude_common, ver = admission.common_interview_flags.ver + 1,
            updated_at = now(), updated_by = excluded.updated_by`;
      }
      await log(tx, me.email, "공통면접질문 저장", { school_year: year, school: school, count: qs.length, exclude_common: exclude, removed: cur.questions.filter((q) => !qs.includes(q)) }, ws, AREA);
      return { ok: true, ...(await groupOf(tx, ws, year, school)) };
    },
  }),
];
