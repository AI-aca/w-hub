// 온라인 진단 › 시험지 관리(영역 bank). 원본: 마스터 코드의 시험지(카테고리) 만들기·복사(COPY_EXAM)·지우기(백업 폴더로 옮김) — 대조표 55번 S-15·R-…
// 권한(설계서 3-4): 목록 = 문제은행·성적 온라인 진단 보기 · 만들기·고치기·복사 = 문제은행 편집 · 지우기·되살리기·비우기 = 문제은행 관리.
// 시험지 하나 = 진단 시험(assess.assessments kind 'diag') 하나 — 응시 기록은 그 시험에 쌓인다(8-B). 지우기는 표시만(되살리기 가능, 원본 '백업' 폴더).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { notStarted } from "../../lib/diag_exam.ts";
import { askTaking } from "../../lib/diag_taking.ts";
import { defineAction } from "../../lib/registry.ts";
import { type Resend, resendOf, sameAsSent } from "../../lib/resend.ts";
import { Fail, fail, numIn } from "../../lib/util.ts";
import { BANK, diagAdmin, lockPaper, oneOf, paperLocked, paperOf, RECORDS_NEED, textIn, verIn, VIEW_AREAS } from "../../lib/bank_data.ts";
import { lockNames, lockQuestionRows } from "../../lib/diag_locks.ts";
import { copyRecords } from "../../lib/bank_copy.ts";
import { toTrashClear } from "../../lib/bank_trash.ts";
import { areaOpen } from "../../lib/area_open.ts";
import type { Me } from "../../lib/auth.ts";

/** 이 작업공간 문제은행 관리 권한인지(원장 포함) */
const isAdmin = async (tx: Tx, me: Me, ws: string) => !!(await areaOpen(tx, me, ws, BANK, "admin"));

const yearKst = () => Number(new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 4));
interface PaperValues { name: string; classification: string; target_grade: string; time_limit_min: number }
function valuesIn(v: unknown): PaperValues {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail("시험지 칸이 올바르지 않습니다.");
  const o = v as Record<string, unknown>;
  const name = textIn(o.name, 80, "시험지 이름", true);
  if (!name) fail("시험지 이름을 넣으세요.");
  if (/[\\/:*?"<>|]/.test(name)) fail("시험지 이름에는 \\ / : * ? \" < > | 를 쓸 수 없습니다.");
  const t = o.time_limit_min ?? 0;
  const min = typeof t === "number" ? t : typeof t === "string" && /^\s*\d+\s*$/.test(t) ? Number(t) : NaN;
  if (!Number.isInteger(min) || min < 0 || min > 600) fail("시험 시간은 0분(제한 없음)부터 600분까지 정수로 넣으세요.");
  return { name, classification: oneOf(o.classification ?? "A", ["A", "B"] as const, "시험지 분류"), target_grade: textIn(o.target_grade ?? "", 20, "권장 학년", true), time_limit_min: min };
}
async function paperList(tx: Tx, ws: string, withDeleted: boolean) {
  return await tx`select p.id::int as id, p.name, p.classification, p.target_grade, p.time_limit_min, p.sort, p.deleted_at, p.ver, p.updated_at,
      coalesce(u.name, '') as updated_by_name,
      (select count(*)::int from bank.questions q where q.paper_id = p.id) as q_count,
      (select coalesce(sum(q.score), 0)::float8 from bank.questions q where q.paper_id = p.id) as score_sum,
      (select count(*)::int from bank.bundles b where b.paper_id = p.id) as bundle_count, coalesce(w.n, 0) as code_wait
    from bank.papers p left join core.users u on u.email = p.updated_by
      left join (select paper_id, count(*)::int as n from assess.diag_sessions where workspace_id = ${ws} and ${notStarted(tx)} group by paper_id) w on w.paper_id = p.id
    where p.workspace_id = ${ws} and (${withDeleted} or p.deleted_at is null) order by p.deleted_at nulls first, p.sort, p.id`;
}
const dupName = async (tx: Tx, ws: string, name: string, except = 0) =>
  (await tx`select 1 from bank.papers where workspace_id = ${ws} and btrim(name) = ${name} and deleted_at is null and id <> ${except}`).length > 0;

/** 새 시험지(진단 시험 한 줄과 함께) */
async function insertPaper(tx: Tx, ws: string, by: string, v: PaperValues, sort: number): Promise<number> {
  const [a] = await tx`insert into assess.assessments (workspace_id, kind, school_year, title, created_by, updated_by)
    values (${ws}, 'diag', ${yearKst()}, ${v.name}, ${by}, ${by}) returning id::int as id`;
  const [p] = await tx`insert into bank.papers (workspace_id, assessment_id, name, classification, target_grade, time_limit_min, sort, created_by, updated_by)
    values (${ws}, ${a.id}, ${v.name}, ${v.classification}, ${v.target_grade}, ${v.time_limit_min}, ${sort}, ${by}, ${by}) returning id::int as id`;
  return p.id as number;
}
/** 답을 못 받은 앞 저장이 만든 시험지(지우지 않은 것)를 이번 칸으로 고친다(rs.fix). 그사이 지웠으면 거짓 — 새로 만든다.
 *  구분(A/B)도 바뀐다: 만드는 창에서 아직 고르는 중인 것이다. 만든 뒤 고친 시험지면 409(sameAsSent). check = 고치기 전에 더 볼 것 */
async function fixPaper(tx: Tx, ws: string, by: string, v: PaperValues, rs: Resend, check: (p: { id: number; name: string; assessment_id: number }) => Promise<void> = async () => {}): Promise<number> {
  const [p] = await tx`select id::int as id, name, assessment_id::int as assessment_id, ver from bank.papers where id = ${Number(rs.had)} and workspace_id = ${ws} and deleted_at is null for no key update`; // 잠금 차례 5(lib/diag_locks.ts)
  if (!p) return 0;
  sameAsSent(p.ver, rs);
  await check(p as never);
  if (await dupName(tx, ws, v.name, p.id)) fail(`'${v.name}' 시험지가 이미 있습니다. 다른 이름을 넣으세요.`, 409, "exists");
  await tx`update bank.papers set name = ${v.name}, classification = ${v.classification}, target_grade = ${v.target_grade}, time_limit_min = ${v.time_limit_min},
           ver = ver + 1, updated_by = ${by}, updated_at = now() where id = ${p.id}`;
  await tx`update assess.assessments set title = ${v.name}, ver = ver + 1, updated_by = ${by}, updated_at = now() where id = ${p.assessment_id}`;
  await rs.keep(p.id, rs.ver + 1);
  await log(tx, by, "시험지 고치기", { id: p.id }, ws, BANK);
  return p.id as number;
}
const nextSort = async (tx: Tx, ws: string) => ((await tx`select coalesce(max(sort), -1)::int + 1 as n from bank.papers where workspace_id = ${ws}`)[0].n as number);

export default [
  /** 시험지 목록: { deleted?: true(관리만 — 지운 시험지도) } → rows(문항 수·배점 합·묶음 수) */
  defineAction({
    name: "bankPapers", who: { area: VIEW_AREAS, need: "viewer" },
    run: async ({ tx, ws, me, body }) => {
      const del = body.deleted === true;
      if (del && !(await isAdmin(tx, me, ws))) fail("삭제한 시험지는 문제은행 관리 권한이 있어야 볼 수 있습니다.", 403, "forbidden");
      return { ok: true, rows: await paperList(tx, ws, del) };
    },
  }),

  /** 만들기 { client_key, was_keys?, values }(답을 못 받은 앞 시험지가 들어가 있으면 그 시험지를 고침) · 고치기 { id, ver, values } → { row } · 그사이 바뀜 { conflict: true, row } */
  defineAction({
    name: "bankPaperSave", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const v = valuesIn(body.values);
      await lockNames(tx, ws);
      if (body.id == null || body.id === "") {
        const rs = await resendOf(tx, ws, "bankPaperSave", body.client_key, me.email, body.was_keys);
        if (rs.had && !rs.fix) return { ok: true, again: true, id: Number(rs.had), rows: await paperList(tx, ws, false) };
        const fixed = rs.had ? await fixPaper(tx, ws, me.email, v, rs) : 0;
        if (fixed) return { ok: true, id: fixed, rows: await paperList(tx, ws, false) };
        if (await dupName(tx, ws, v.name)) fail(`'${v.name}' 시험지가 이미 있습니다. 다른 이름을 넣으세요.`, 409, "exists");
        const id = await insertPaper(tx, ws, me.email, v, await nextSort(tx, ws));
        await rs.keep(id);
        await log(tx, me.email, "시험지 만들기", { id }, ws, BANK);
        return { ok: true, id, rows: await paperList(tx, ws, false) };
      }
      const p = await paperOf(tx, ws, body.id, true, true);
      if (verIn(body.ver) !== p.ver) return { ok: true, conflict: true, rows: await paperList(tx, ws, false) };
      if (await dupName(tx, ws, v.name, p.id)) fail(`'${v.name}' 시험지가 이미 있습니다. 다른 이름을 넣으세요.`, 409, "exists");
      // 구분(A/B)은 만들 때만 정한다(원본 saveCat: 고치기 때 칸 잠김 — 대조서 S-16). 바꾸려면 다른 구분으로 복사본을 만든다.
      const [cur] = await tx`select classification from bank.papers where id = ${p.id}`;
      if (cur.classification !== v.classification) fail("시험지 구분은 만든 뒤에 바꿀 수 없습니다. 다른 구분이 필요하면 복사본을 만들 때 고르세요.", 409, "locked");
      await tx`update bank.papers set name = ${v.name}, target_grade = ${v.target_grade}, time_limit_min = ${v.time_limit_min},
               ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${p.id}`;
      if (p.assessment_id) await tx`update assess.assessments set title = ${v.name}, ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${p.assessment_id}`;
      await log(tx, me.email, "시험지 고치기", { id: p.id }, ws, BANK);
      return { ok: true, id: p.id, rows: await paperList(tx, ws, false) };
    },
  }),

  /** 복사(원본 COPY_EXAM · 대조서 S-17): { id, client_key, was_keys?, name? | values?(이름·구분·학년·시간), questions?(문항·묶음 복사, 기본 예), records?(학생 기록 복사, 기본 아니오 — 관리) }
   *  → 새 시험지(그림·소리 파일은 같은 파일을 함께 가리킴).
   *  답을 못 받은 앞 복사본이 들어가 있으면 그 복사본의 이름·구분·학년·시간을 고친다. 무엇을 복사할지(문항·학생 기록)를 바꿨으면 고쳐서 맞출 수 없어 막고 알린다 */
  defineAction({
    name: "bankPaperCopy", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const p = await paperOf(tx, ws, body.id);
      await lockNames(tx, ws);
      // 원본 시험지도 잠근다(문항·묶음 저장·순서 바꾸기·삭제와 같은 잠금 — 그사이 바뀐 번호·새 묶음을 반쯤 베끼지 않게, 검수 Rv269 M1).
      // 잠금 차례는 이름 → 시험지(다른 동작은 시험지 잠금 뒤에 이름 잠금을 잡지 않는다)
      await lockPaper(tx, p.id);
      const rs = await resendOf(tx, ws, "bankPaperCopy", body.client_key, me.email, body.was_keys);
      if (rs.had && !rs.fix) return { ok: true, again: true, id: Number(rs.had), rows: await paperList(tx, ws, false) };
      const [src] = await tx`select classification, target_grade, time_limit_min from bank.papers where id = ${p.id}`;
      const withQ = body.questions !== false, withR = body.records === true;
      if (withR && !(await isAdmin(tx, me, ws) && await diagAdmin(tx, me, ws))) fail(RECORDS_NEED, 403, "forbidden");
      const v = body.values != null ? valuesIn(body.values)
        : { name: body.name ? textIn(body.name, 80, "시험지 이름", true) : `${p.name} (복사본)`.slice(0, 80), classification: src.classification, target_grade: src.target_grade, time_limit_min: src.time_limit_min };
      const name = v.name;
      if (!name) fail("시험지 이름을 넣으세요.");
      if (rs.had) {
        let records = 0;
        const fixed = await fixPaper(tx, ws, me.email, v, rs, async (c) => {
          const [n] = await tx`select exists (select 1 from bank.questions where paper_id = ${p.id}) or exists (select 1 from bank.bundles where paper_id = ${p.id}) as src_q,
            exists (select 1 from bank.questions where paper_id = ${c.id}) or exists (select 1 from bank.bundles where paper_id = ${c.id}) as q,
            exists (select 1 from assess.attempts where assessment_id = ${p.assessment_id} and deleted_at is null) as src_r,
            (select count(*)::int from assess.attempts where assessment_id = ${c.assessment_id}) as r`;
          records = n.r as number;
          if ((withQ && n.src_q) !== n.q || (withR && n.src_r) !== n.r > 0) {
            throw new Fail(`앞서 보낸 복사가 이미 들어가 '${c.name}' 시험지가 있습니다. 문항이나 학생 기록을 다르게 복사하려면 창을 닫고 그 시험지를 삭제한 뒤 다시 복사해 주세요.`, 409, "conflict", { sent_changed: true });
          }
        });
        if (fixed) return { ok: true, id: fixed, records, rows: await paperList(tx, ws, false) };
      }
      if (await dupName(tx, ws, name)) fail(`'${name}' 시험지가 이미 있습니다. 다른 이름을 넣으세요.`, 409, "exists");
      const id = await insertPaper(tx, ws, me.email, v, await nextSort(tx, ws));
      const map = new Map<number, number>(), qmap = new Map<number, number>();
      if (withQ) for (const b of await tx`select id::int as id from bank.bundles where paper_id = ${p.id} order by sort, id`) {
        const [nb] = await tx`insert into bank.bundles (paper_id, title, body_html, image_media_id, audio_media_id, audio_max_play, linked_nos, sort, created_by, updated_by)
          select ${id}, title, body_html, image_media_id, audio_media_id, audio_max_play, linked_nos, sort, ${me.email}, ${me.email} from bank.bundles where id = ${b.id}
          returning id::int as id`;
        map.set(b.id as number, nb.id as number);
      }
      const qs = withQ ? await tx`select id::int as id, bundle_id::int as bundle_id from bank.questions where paper_id = ${p.id} order by no` : [];
      for (const q of qs) {
        const [nq] = await tx`insert into bank.questions (paper_id, no, section, sub_type, qtype, difficulty, score, title_html, passage_html, image_media_id, choices, answer, model_answer, bundle_id, label_type, created_by, updated_by)
          select ${id}, no, section, sub_type, qtype, difficulty, score, title_html, passage_html, image_media_id, choices, answer, model_answer, ${q.bundle_id == null ? null : map.get(q.bundle_id as number)!}, label_type, ${me.email}, ${me.email}
          from bank.questions where id = ${q.id} returning id::int as id`;
        qmap.set(q.id as number, nq.id as number);
      }
      let records = 0;
      if (withR && p.assessment_id) {
        const [na] = await tx`select assessment_id::int as a from bank.papers where id = ${id}`;
        records = await copyRecords(tx, p.assessment_id, na.a as number, qmap, me.email);
      }
      await rs.keep(id);
      await log(tx, me.email, "시험지 복사", { from: p.id, id, questions: qs.length, records }, ws, BANK);
      return { ok: true, id, records, rows: await paperList(tx, ws, false) };
    },
  }),

  /** 지우기(표시만 — 목록에서 숨김, 응시 기록·문항은 그대로): { id, ver, taking }. 학생이 풀고 있으면 { taking, what } 으로 답하고 지우지 않는다(lib/diag_taking.ts — 비우기도 같음) */
  defineAction({
    name: "bankPaperDelete", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const p = await paperOf(tx, ws, body.id, true, true);
      if (verIn(body.ver) !== p.ver) return { ok: true, conflict: true, rows: await paperList(tx, ws, false) };
      const asked = await askTaking(tx, p.id, body.taking, ["paper"]);
      if (asked) return { ok: true, ...asked };
      await tx`update bank.papers set deleted_at = now(), deleted_by = ${me.email}, ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${p.id}`;
      await log(tx, me.email, "시험지 삭제", { id: p.id }, ws, BANK);
      return { ok: true, rows: await paperList(tx, ws, false) };
    },
  }),

  /** 되살리기: { id } — 같은 이름의 시험지가 있으면 거절(이름을 바꾼 뒤 되살림) */
  defineAction({
    name: "bankPaperRestore", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const p = await paperOf(tx, ws, body.id, false);
      await lockNames(tx, ws);
      const [cur] = await tx`select deleted_at from bank.papers where id = ${p.id} for no key update`; // 잠금 차례 5(lib/diag_locks.ts)
      if (!cur.deleted_at) return { ok: true, same: true, rows: await paperList(tx, ws, true) };
      if (await dupName(tx, ws, p.name.trim(), p.id)) fail(`'${p.name}' 시험지가 이미 있어 되살릴 수 없습니다. 있는 시험지의 이름을 먼저 바꾸세요.`, 409, "exists");
      await tx`update bank.papers set deleted_at = null, deleted_by = '', ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${p.id}`;
      await log(tx, me.email, "시험지 되살리기", { id: p.id }, ws, BANK);
      return { ok: true, rows: await paperList(tx, ws, true) };
    },
  }),

  /** 비우기(문항·묶음 모두 삭제, 시험지는 남김): { id, ver, taking }. 올린 파일 줄은 남긴다(다른 시험지가 같은 파일을 가리킬 수 있음). 지운 것은 되살리기 상자에 한 묶음으로 */
  defineAction({
    name: "bankPaperClear", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const p = await paperLocked(tx, ws, body.id); // 시험지 잠금 → 시험지 줄(문항·묶음 저장과 차례대로 — 줄을 먼저 잡으면 그 외래 키 잠금과 교착, 검수 Rv285 1)
      if (verIn(body.ver) !== p.ver) return { ok: true, conflict: true, rows: await paperList(tx, ws, false) };
      await lockQuestionRows(tx, p.id); // 문항 번호 차례로(응시 시작의 문항 줄 맞추기와 같은 차례, lib/diag_locks.ts 8)
      // 확인 창에 보인 수(q_count · bundle_count): 문항·묶음 저장은 시험지 판을 올리지 않으므로 수로 견준다. 보낸 때만
      const [n] = await tx`select (select count(*)::int from bank.questions where paper_id = ${p.id}) as q, (select count(*)::int from bank.bundles where paper_id = ${p.id}) as b`;
      if ((body.q_count != null && numIn(body.q_count, "문항 수", 0) !== n.q) || (body.bundle_count != null && numIn(body.bundle_count, "묶음 수", 0) !== n.b)) {
        return { ok: true, conflict: true, rows: await paperList(tx, ws, false) };
      }
      // 확인 창에 보인 뒤 코드를 새로 받은 학생이 있으면 지우지 않고 새 수로 다시 묻게 한다(보낸 때만. 시작했거나 기한이 지나 줄어든 것은 그대로 지움)
      if (body.code_wait != null) {
        const [w] = await tx`select count(*)::int as n from assess.diag_sessions where paper_id = ${p.id} and ${notStarted(tx)}`;
        if (w.n > numIn(body.code_wait, "코드를 받은 학생 수", 0)) return { ok: true, conflict: true, why: "codes", rows: await paperList(tx, ws, false) };
      }
      const asked = await askTaking(tx, p.id, body.taking, ["clear"]);
      if (asked) return { ok: true, ...asked };
      await toTrashClear(tx, ws, p.id, me.email);
      const q = await tx`delete from bank.questions where paper_id = ${p.id} returning id`;
      const b = await tx`delete from bank.bundles where paper_id = ${p.id} returning id`;
      await tx`update bank.papers set ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${p.id}`;
      await log(tx, me.email, "시험지 비우기", { id: p.id, questions: q.length, bundles: b.length }, ws, BANK);
      return { ok: true, rows: await paperList(tx, ws, false) };
    },
  }),
];
