// 입시 › 설정(관리만) 중 과학고 사이트(옛 과학고 저장소 eb11e38 설정)에서 옮긴 것: 학교별 자소서 문항, 문자 추가 안내. 6-8.
//   화면은 6-5 설정 화면 하나에 카드로 덧붙인다(설정 화면을 둘로 만들지 않음). 서버 동작만 이 파일에 둔다.
//   ① 학교별 자소서 문항(admission.essay_schools → essay_questions → essay_question_details):
//      학교 이름 · 적용 학년도(빈 값 = 모든 학년도에 쓰는 기본 세트) · 공백 포함 계산 · 문항(항목명·문항 내용·글자 수) · 세부 항목(소문항 제목·글자 수).
//      원본은 설정 전체를 한 번에 덮어썼다 → W-HUB 는 학교 하나씩 저장(ver 로 덮어쓰기 막음, 52번 4-8 S-10), 여러 학교를 한 번에 고치는 저장은 sciset_all.ts. 문항은 저장 때 통째로 바꾼다
//      (자소서 글은 문항 줄 번호가 아니라 항목명 글자로 이어지므로 줄을 바꿔도 글은 그대로 — 항목명을 바꾸면 그 문항의 옛 글은 새 이름에 이어지지 않음, 화면이 알림).
//   ② 문자 추가 안내(core.settings 'admission_sms_notice', 1000자): 배포용 문자 문구 가운데 들어감(lib admission_sci smsText).
//      7단계: 작업공간마다 다른 키(sci.ts smsKeyOf — 작업공간 B 는 'admission_sms_notice_<작업공간>') + 작업공간 B 만 문자 머리말(smsHeadKeyOf, 40자, 54번 E-8 ②).
import { log } from "../../lib/audit.ts";
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { sameVer } from "../../lib/scope.ts";
import { fail, str } from "../../lib/util.ts";
import { admWideOnly, admWs, AREA, baseAtOpt, isForeign, sameAt } from "../../lib/admission_scope.ts";
import { SMS_NOTICE_MAX } from "../../lib/admission_sci.ts";
import { SMS_HEAD_MAX, smsHeadKeyOf, smsKeyOf } from "./sci.ts";
import { essayLens } from "../../lib/admission_essay_used.ts";
import { josa } from "../../lib/josa.ts";

const MAX_Q = 20, MAX_D = 20;
type Detail = { title: string; limit_chars: number | null };
type Question = { label: string; content: string; limit_chars: number | null; details: Detail[] };

const limitIn = (v: unknown, where: string): number | null => {
  if (v === "" || v == null) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100000) fail(`${where}의 글자 수는 0~100000 사이 정수로 넣으세요.`);
  return n;
};
/** 저장할 문항 확인: 1~20문항, 항목명 1~40자(학교 안에서 겹치면 안 됨), 내용 3000자, 세부 항목 20개(제목 200자) */
export function checkQuestions(raw: unknown): Question[] {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) fail("문항을 하나 이상 넣으세요.");
  if (list.length > MAX_Q) fail(`문항은 ${MAX_Q}개까지입니다.`);
  const seen = new Set<string>();
  return list.map((q0, i) => {
    const q = (q0 && typeof q0 === "object" ? q0 : {}) as Record<string, unknown>;
    const label = str(q.label, 100).replace(/\s+/g, " ");
    if (!label) fail(`${i + 1}번째 문항의 항목명을 넣으세요.`);
    if (label.length > 40) fail(`${i + 1}번째 문항의 항목명은 40자까지입니다.`);
    if (seen.has(label)) fail(`항목명 ${josa(`'${label}'`, "이")} 두 번 있습니다. 항목명은 학교 안에서 겹치지 않게 넣으세요.`);
    seen.add(label);
    const content = String(q.content ?? "").replace(/\r\n/g, "\n").trim();
    if (content.length > 3000) fail(`${i + 1}번째 문항의 내용은 3000자까지입니다.`);
    const ds = Array.isArray(q.details) ? q.details : [];
    if (ds.length > MAX_D) fail(`${i + 1}번째 문항의 세부 항목은 ${MAX_D}개까지입니다.`);
    const details = ds.map((d0, j) => {
      const d = (d0 && typeof d0 === "object" ? d0 : {}) as Record<string, unknown>;
      const title = str(d.title, 300);
      if (title.length > 200) fail(`${i + 1}번째 문항 ${j + 1}번째 세부 항목의 제목은 200자까지입니다.`);
      return { title, limit_chars: limitIn(d.limit_chars, `${i + 1}번째 문항 ${j + 1}번째 세부 항목`) };
    });
    return { label, content, limit_chars: limitIn(q.limit_chars, `${i + 1}번째 문항`), details };
  });
}

/** 저장할 학교 하나 확인: 이름 60자 · 적용 학년도(비면 모든 학년도) · 공백 포함 계산 · 문항들 */
export interface SchoolIn { school_name: string; school_year: number | null; include_spaces: boolean; questions: Question[] }
export function schoolIn(b: Record<string, unknown>): SchoolIn {
  const name = str(b.school_name, 100).replace(/\s+/g, " ");
  if (!name) fail("학교 이름을 넣으세요.");
  if (name.length > 60) fail("학교 이름은 60자까지입니다.");
  const year = b.school_year === "" || b.school_year == null ? null : Number(b.school_year);
  if (year !== null && (!Number.isInteger(year) || year < 2000 || year > 2100)) fail("적용 학년도를 확인하세요(예: 2028, 비우면 모든 학년도).");
  return { school_name: name, school_year: year, questions: checkQuestions(b.questions), include_spaces: b.include_spaces !== false };
}
/** 학교 하나의 문항을 통째로 바꿈 */
export async function putQuestions(tx: Tx, id: number, qs: Question[]): Promise<void> {
  await tx`delete from admission.essay_questions where school_id = ${id}`;
  for (const [i, q] of qs.entries()) {
    const [qr] = await tx`insert into admission.essay_questions (school_id, label, content, limit_chars, sort) values (${id}, ${q.label}, ${q.content}, ${q.limit_chars}, ${i}) returning id`;
    for (const [j, d] of q.details.entries()) {
      await tx`insert into admission.essay_question_details (question_id, title, limit_chars, sort) values (${qr.id}, ${d.title}, ${d.limit_chars}, ${j})`;
    }
  }
}

export default [
  defineAction({
    // 설정 화면의 과학고 쪽 카드 한 번에: 학교별 문항(세부 항목까지) + 문자 추가 안내
    name: "admSciSettings", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws }) => {
      admWs(ws);
      const schools = await tx`select s.id::int as id, s.school_name, s.school_year, s.include_spaces, s.sort, s.ver, s.updated_at, coalesce(u.name, '') as by_name,
          coalesce((select json_agg(json_build_object('label', q.label, 'content', q.content, 'limit_chars', q.limit_chars,
                      'details', coalesce((select json_agg(json_build_object('title', d.title, 'limit_chars', d.limit_chars) order by d.sort, d.id)
                                           from admission.essay_question_details d where d.question_id = q.id), '[]'::json)) order by q.sort, q.id)
                    from admission.essay_questions q where q.school_id = s.id), '[]'::json) as questions
        from admission.essay_schools s left join core.users u on u.email = s.updated_by
        where s.workspace_id = ${ws} order by s.sort, s.school_name, s.school_year nulls first`;
      const [n] = await tx`select value, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at from core.settings where key = ${smsKeyOf(ws)}`;
      const [h] = isForeign(ws) ? await tx`select value from core.settings where key = ${smsHeadKeyOf(ws)}` : [];
      // lens = 이미 쓴 자소서 글 길이(글자수 · 공백 규칙을 바꾸기 전에 화면이 넘는 글 수를 셈 — 글은 보내지 않음)
      const lens = await essayLens(tx, ws, schools as unknown as { id: number; school_name: string; school_year: number | null }[]);
      return { ok: true, schools, lens, sms_notice: typeof n?.value === "string" ? n.value : "", updated_at: n?.updated_at ?? null, sms_max: SMS_NOTICE_MAX,
        ...(isForeign(ws) ? { sms_head: typeof h?.value === "string" ? h.value : "", sms_head_max: SMS_HEAD_MAX } : {}) };
    },
  }),

  defineAction({
    // 학교 하나 저장(새로 = id 없음). 같은 학교 × 학년도가 이미 있으면 막음
    name: "admEssaySchoolSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "학교별 자소서 문항");
      const { school_name: name, school_year: year, include_spaces: spaces, questions: qs } = schoolIn(b);
      const [dup] = await tx`select id::int as id from admission.essay_schools where workspace_id = ${ws} and school_name = ${name} and coalesce(school_year, 0) = ${year ?? 0}`;
      let id: number, ver: number;
      // 새로 추가: 답을 못 받아 다시 보낸 것이면 또 만들지 않고, 고쳐서 다시 보낸 것이면 앞서 들어간 학교를 고친다(lib/resend.ts)
      const isNew = b.id == null || b.id === "", rs = isNew ? await resendOf(tx, ws, "admEssaySchoolSave", b.client_key, me.email, b.was_keys) : null;
      const [sent] = rs?.had ? await tx`select id::int as id, ver from admission.essay_schools where id = ${Number(rs.had)} and workspace_id = ${ws} for update` : [];
      if (rs && sent && !rs.fix) return { ok: true, id: sent.id, ver: sent.ver, again: true };
      if (!isNew || sent) {
        const [cur] = sent ? [sent] : await tx`select id::int as id, ver from admission.essay_schools where id = ${Number(b.id)} and workspace_id = ${ws} for update`;
        if (!cur) fail("없는 학교 설정입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
        if (rs && sent) sameAsSent(sent.ver, rs); else sameVer(cur.ver, b.ver);
        if (dup && dup.id !== cur.id) fail(`${name}${year ? ` ${year}학년도` : " 기본"} 문항이 이미 있습니다.`, 409, "conflict");
        const [r] = await tx`update admission.essay_schools set school_name = ${name}, school_year = ${year}, include_spaces = ${spaces}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
          where id = ${cur.id} returning ver`
          .catch((e) => { if ((e as { code?: string }).code === "23505") fail(`${name}${year ? ` ${year}학년도` : " 기본"} 문항이 이미 있습니다.`, 409, "conflict"); throw e; });
        id = cur.id; ver = r.ver;
      } else {
        if (dup) fail(`${name}${year ? ` ${year}학년도` : " 기본"} 문항이 이미 있습니다.`, 409, "conflict");
        const [o] = await tx`select coalesce(max(sort), -1)::int + 1 as n from admission.essay_schools where workspace_id = ${ws}`;
        const [r] = await tx`insert into admission.essay_schools (workspace_id, school_name, school_year, include_spaces, sort, updated_by)
          values (${ws}, ${name}, ${year}, ${spaces}, ${o.n}, ${me.email}) returning id::int as id, ver`
          .catch((e) => { if ((e as { code?: string }).code === "23505") fail(`${name}${year ? ` ${year}학년도` : " 기본"} 문항이 이미 있습니다.`, 409, "conflict"); throw e; });
        id = r.id; ver = r.ver;
      }
      await putQuestions(tx, id, qs);
      await rs?.keep(id, ver);
      await log(tx, me.email, "자소서 문항 저장", { id, school: name, school_year: year, questions: qs.length }, ws, AREA);
      return { ok: true, id, ver };
    },
  }),

  defineAction({
    // 학교 하나 지우기(설정만 — 학생이 쓴 자소서 글은 그대로 남음)
    name: "admEssaySchoolDelete", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "학교별 자소서 문항");
      const [cur] = await tx`select id::int as id, ver, school_name, school_year from admission.essay_schools where id = ${Number(b.id) || 0} and workspace_id = ${ws} for update`;
      if (!cur) fail("없는 학교 설정입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      sameVer(cur.ver, b.ver);
      await tx`delete from admission.essay_schools where id = ${cur.id}`;
      await log(tx, me.email, "자소서 문항 지우기", { id: cur.id, school: cur.school_name, school_year: cur.school_year }, ws, AREA);
      return { ok: true };
    },
  }),

  defineAction({
    // 문자 추가 안내 저장(원본 설정의 '문자 추가 안내' + [설정 저장])
    name: "admSmsNoticeSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "문자 안내");
      const baseAt = baseAtOpt(b.base_at);
      const v = String(b.notice ?? "").replace(/\r\n/g, "\n").trim();
      if (v.length > SMS_NOTICE_MAX) fail(`학생에게 보낼 문자 글은 ${SMS_NOTICE_MAX}자까지입니다.`);
      const SMS_KEY = smsKeyOf(ws), fo = isForeign(ws);
      const head = fo && b.head !== undefined ? String(b.head ?? "").replace(/\s+/g, " ").trim() : null;
      if (head !== null && head.length > SMS_HEAD_MAX) fail(`문자 첫 줄은 ${SMS_HEAD_MAX}자까지입니다.`);
      await tx`select pg_advisory_xact_lock(hashtext(${`adm-setting|${SMS_KEY}`}))`;
      const [cur] = await tx`select to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at from core.settings where key = ${SMS_KEY}`;
      sameAt(cur?.updated_at ?? null, baseAt);
      const [saved] = await tx`insert into core.settings (key, value, updated_at) values (${SMS_KEY}, ${tx.json(v as never)}, now())
               on conflict (key) do update set value = excluded.value, updated_at = greatest(now(), core.settings.updated_at + interval '1 microsecond')
               returning to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at`;
      if (head !== null) {
        await tx`insert into core.settings (key, value, updated_at) values (${smsHeadKeyOf(ws)}, ${tx.json(head as never)}, now())
                 on conflict (key) do update set value = excluded.value, updated_at = now()`;
      }
      await log(tx, me.email, "문자 안내 저장", { chars: v.length, ...(head !== null ? { head_chars: head.length } : {}) }, ws, AREA);
      return { ok: true, notice: v, updated_at: saved.updated_at, ...(head !== null ? { head } : {}) };
    },
  }),
];
