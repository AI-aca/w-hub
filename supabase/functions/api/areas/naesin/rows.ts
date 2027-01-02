// 성적 › 내신 › 성적 입력(5-B): 줄 추가 · 칸 하나 저장 · 붙여넣기 · 줄 삭제/되살리기(영역 scores_naesin, 입력 권한).
// 원본 서버 resultAdd(S-28)·resultCell(S-29)·resultDelete/Restore(S-30·S-31). 원본과 같은 점: 칸 하나만 저장(다른 칸은 서로 안 지움),
// 화면이 '고치기 전 값(from)'을 같이 보내고 그사이 바뀌었으면 쓰지 않고 지금 값을 돌려줌(충돌 창), 같은 학생 줄이 있으면 그 줄을 돌려줌(합치기).
// 원본과 다른 점(53번 15-6): 입력자 = 로그인 계정(D-02), 학생 = 명부(D-03), 붙여넣기는 하나라도 틀리거나 남이 바꾼 칸이 있으면 아무것도 안 넣음(4-B 검수 A·B).
// 잠금 순서: 시험 줄 → 응시 줄(번호 순) → 변경 번호(lib/naesin_rows.ts).
import { log } from "../../lib/audit.ts";
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { chars, fail, Fail, str } from "../../lib/util.ts";
import { naesinExamOf } from "../../lib/naesin_scope.ts";
import { applyCell, fixRow } from "../../lib/naesin_cell.ts";
import { resendOf } from "../../lib/resend.ts";
import { wasIn } from "../../lib/mock_setcell.ts";
import {
  bump, cleanValue, cmpVal, type Field, FIELD_KO, gradeOf, isField, labelIn, lockRow, logRow, type NRow, otherGrade, PASTE_FIELDS, rowCmp, rowsOf, sameRow, schoolOf, studentOf, tagsOf, TEXT_MAX,
} from "../../lib/naesin_rows.ts";

const AREA = "scores_naesin";
/** 다시 보내기 기록에 '만들지 않고 이미 있던 줄을 알려 준 것'으로 남기는 판. 그 줄은 다른 분의 것일 수 있어, 고쳐 다시 보내도 그 줄을 고치지 않는다 */
const NOT_MINE = -1;
/** 한 번에 붙여넣을 수 있는 칸 수(모의고사와 같음). 넘으면 말없이 자르지 않고 아무것도 넣지 않는다 */
export const MAX_PASTE = 5000;
/** 줄에 삭제 표시([바뀐 내역]에서 되살린다) */
async function dropRow(tx: Tx, examId: number, id: number, by: string): Promise<void> {
  await tx`update assess.attempts set deleted_at = now(), deleted_by = ${by}, ver = ver + 1, updated_at = now(), updated_by = ${by} where id = ${id}`;
  await logRow(tx, examId, id, "delete", "", { deleted: false }, { deleted: true }, by);
}
/** 화면이 보낸 값의 비교 글자(학교·학생·학년은 그대로, 나머지는 저장할 모양으로 정리한 뒤) */
const wantCmp = (f: Field, v: unknown) => (f === "school_id" || f === "student_id" || f === "grade_at" ? cmpVal(f, v == null ? "" : String(v).trim()) : cmpVal(f, cleanValue(f, v)));

/** 지금 값(now)이 이 화면이 앞서 보냈지만 답을 잃은 값(was) 가운데 하나인가 — 그러면 다른 분이 바꾼 것이 아니다(답만 끊긴 뒤 고친 표를 다시 붙임) */
const mineWas = (f: Field, was: unknown, now: string): boolean => wasIn(was).some((w) => { try { return cmpVal(f, cleanValue(f, w)) === now; } catch { return false; } });

/** 이 줄의 학생을 그사이 다른 분이 바꿨는가. kids = 화면이 보던 학생(내가 막 바꾼 학생도 함께 온다). 옛 화면은 보내지 않는다 → 전처럼 값만 견준다 */
const kidMoved = (kids: unknown, r: NRow): boolean => Array.isArray(kids) && !kids.some((k) => String(k ?? "") === String(r.student_id ?? ""));

export default [
  defineAction({
    // 새 줄: 학교·학년·학생(명부)이 다 있어야 만든다(원본 resultAdd). 같은 학생·학교·학년·상세 과목 줄이 있으면 만들지 않고 그 줄을 돌려준다(B-54 합치기).
    //   ask_grade(새 화면만 보냄) = 같은 학생이 그 시험에 다른 학년으로 이미 있으면 만들지 않고 그 줄을 other 로 돌려준다 — 화면이 [그 줄 고치기][따로 넣기][취소]를 묻고, 따로 넣기면 ask_grade 없이 다시 보낸다(막지는 않음).
    // 답만 잃은 뒤(lib/resend.ts): 그대로 다시 보내면 앞서 들어간 줄을(again), 고쳐 보내면 그 줄을 고쳐 돌려준다 — 학년 · 학교 · 학생을 고치면 앞 줄이 남아 응시가 둘로 세어졌다.
    //   고친 값의 줄이 이미 있으면 앞서 들어간 내 줄은 삭제 표시하고(변경 기록에서 되살림) 그 줄로 합치기를 묻게 한다.
    // need_ack = 넣지 않고 먼저 묻는 답(other): 화면 공용 notSaved 가 '저장 안 됨'으로 세어, 앞서 안 된 저장의 붉은 알림을 거두지 않는다.
    //   exists 에는 붙이지 않는다: 답을 잃은 내 앞 요청이 만든 줄인지 전부터 있던 줄인지 이 답으로는 가를 수 없다.
    name: "naesinRowAdd", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id, true);
      const sc = await schoolOf(tx, e.center_id, b.school_id, true);
      const g = gradeOf(b.grade_at, sc);
      const s = await studentOf(tx, ws, access!.center_ids, b.student_id);
      const v = {
        detail_subject: String(cleanValue("detail_subject", b.detail_subject)), score: cleanValue("score", b.score), status: String(cleanValue("status", b.status)),
        achievement: String(cleanValue("achievement", b.achievement)), rank_grade: String(cleanValue("rank_grade", b.rank_grade)),
        teacher_name: String(cleanValue("teacher_name", b.teacher_name)), memo: String(cleanValue("memo", b.memo)),
      };
      const rs = await resendOf(tx, ws, "naesinRowAdd", b.client_key, me.email, b.was_keys);
      const [had] = rs.had && !(rs.fix && rs.ver === NOT_MINE) ? await rowsOf(tx, e.id, { ids: [Number(rs.had)] }) : [];
      const mine = had?.deleted ? undefined : had; // 그사이 지워졌으면 새로 만든다
      if (mine && !rs.fix) return { ok: true, [rs.ver === NOT_MINE ? "exists" : "again"]: true, row: mine, same: await tagsOf(tx, e.id) };
      if (mine && mine.ver !== rs.ver) fail("앞서 보낸 줄이 이미 들어갔고, 그 뒤에 다른 곳에서 바뀌었습니다. 표에서 그 줄을 확인해 고치고, 이 새 줄은 삭제해 주세요.", 409, "conflict");
      const ex = await sameRow(tx, e.id, { school_id: sc.id, grade_at: g, detail_subject: v.detail_subject, student_id: s.id }, mine?.id);
      if (ex) {
        if (mine) await dropRow(tx, e.id, mine.id, me.email);
        await rs.keep(ex.id, NOT_MINE);
        return { ok: true, exists: true, row: ex, rev: mine ? await bump(tx, e.id, me.email) : e.rev, gone: mine?.id, same: await tagsOf(tx, e.id) };
      }
      const other = b.ask_grade === true ? await otherGrade(tx, e.id, { grade_at: g, detail_subject: v.detail_subject, student_id: s.id }, mine?.id) : null; // 앞서 들어간 내 줄(mine)의 학년을 고치는 것은 묻지 않는다
      if (other) return { ok: true, need_ack: true, other, rev: e.rev, same: await tagsOf(tx, e.id) };
      if (mine) {
        const row = await fixRow(tx, e, mine, { school: sc, grade_at: g, student: s, v }, me.email);
        await rs.keep(row.id, row.ver);
        return { ok: true, row, rev: await bump(tx, e.id, me.email), same: await tagsOf(tx, e.id) };
      }
      const [n] = await tx`insert into assess.attempts ${tx({
        assessment_id: e.id, center_id: e.center_id, student_id: s.id, school_id: sc.id, school_name_at: sc.name, grade_at: g, ...v, created_by: me.email, updated_by: me.email,
      } as unknown as Record<string, string>)} returning id::int as id`;
      await logRow(tx, e.id, n.id, "add", "", { deleted: true }, { deleted: false }, me.email);
      const rev = await bump(tx, e.id, me.email), row = (await rowsOf(tx, e.id, { ids: [n.id] }))[0];
      await rs.keep(row.id, row.ver);
      return { ok: true, row, rev, same: await tagsOf(tx, e.id) };
    },
  }),

  defineAction({
    // 칸 하나(원본 resultCell). from = 화면이 보고 있던 값. 그사이 다른 분이 바꿨으면 쓰지 않고 conflict + 지금 줄을 돌려준다(화면이 [내 값으로 바꾸기][그대로 두기]).
    //   kids = 화면이 보던 그 줄의 학생: 점수는 그대로인데 학생만 바뀌었으면 값(from)으로는 알 수 없어, 바뀐 학생에게 말없이 들어갔다 → conflict + moved 로 묻는다.
    //   같은 칸 동시 저장: 응시 줄을 잠그고 읽으므로 하나만 통과(4-B 검수 C). 이미 그 값이면 그대로 성공(다시 보내기).
    name: "naesinCell", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id, true);
      if (!isField(b.field)) fail("고칠 수 없는 칸입니다.");
      const f = b.field as Field;
      const r = await lockRow(tx, e.id, b.attempt_id);
      if (r.deleted) return { ok: true, conflict: true, deleted: true, row: r, rev: e.rev };
      const want = wantCmp(f, b.value), now = rowCmp(r, f);
      if (want === now) return { ok: true, row: r }; // 올린 것이 없으면 번호를 주지 않는다: 다른 분이 올린 번호를 화면이 제 것으로 따라가 그분의 값을 받지 않는다
      if (cmpVal(f, b.from == null ? null : (f === "score" && String(b.from).trim() === "" ? null : b.from)) !== now) return { ok: true, conflict: true, row: r, rev: e.rev, same: await tagsOf(tx, e.id) };
      if (f !== "student_id" && kidMoved(b.kids, r)) return { ok: true, conflict: true, moved: true, row: r, rev: e.rev, same: await tagsOf(tx, e.id) };
      const out = await applyCell(tx, ws, e, access!, r, f, b.value, me.email);
      const rev = out.changed ? await bump(tx, e.id, me.email) : undefined;
      return { ok: true, row: out.row, rev, ...(f === "student_id" ? { same: await tagsOf(tx, e.id) } : {}) };
    },
  }),

  defineAction({
    // 붙여넣기(엑셀에서 여러 칸): 있는 줄의 점수·상태·상세 과목·성취도·등급·담당자·비고만. 칸마다 화면이 보던 값(from)과 답을 잃은 앞 값들(was)을 같이 받는다.
    //   아무것도 넣지 않고 목록을 알리는 경우: 틀린 칸 · 그사이 다른 분이 바꾼 칸 · 삭제된 줄 · 5,000칸 초과. 줄을 모두 잠그고(번호 순) 한 번에 읽고 쓴다.
    name: "naesinPaste", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id, true);
      const cells = (Array.isArray(b.cells) ? b.cells : []) as Record<string, unknown>[];
      if (!cells.length) fail("넣을 값이 없습니다.");
      if (cells.length > MAX_PASTE) fail(`한 번에 붙여넣을 수 있는 칸은 ${MAX_PASTE}칸까지입니다(보낸 칸 ${cells.length}). 아무것도 넣지 않았습니다. 나눠서 붙여넣어 주세요.`, 400, "too_many");
      const ids = [...new Set(cells.map((x) => Number(x.attempt_id)))];
      if (ids.some((x) => !Number.isSafeInteger(x))) fail("줄 번호가 올바르지 않습니다.");
      ids.sort((x, y) => x - y);
      const locked = await tx`select id::int as id from assess.attempts where assessment_id = ${e.id} and kind = 'naesin' and id = any(${ids}::bigint[]) order by id for update`;
      if (locked.length !== ids.length) fail("이 시험의 줄이 아닌 것이 있습니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      const rows = new Map((await rowsOf(tx, e.id, { ids })).map((r) => [r.id, r]));
      type Said = [NRow, string];
      const bad: Said[] = [], long: Said[] = [], clash: Said[] = [], todo: { r: NRow; f: Field; before: unknown; v: string | number | null }[] = [];
      const seen = new Set<string>();
      for (const x of cells) {
        const r = rows.get(Number(x.attempt_id))!, f = String(x.field) as Field;
        if (!PASTE_FIELDS.includes(f)) fail("붙여넣기는 점수·상태·상세 과목·성취도·등급·담당 선생님·비고 칸에만 됩니다. 학교·학년·이름은 칸에서 고르세요.");
        const k = `${r.id}:${f}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if (r.deleted) { clash.push([r, "(삭제된 줄)"]); continue; }
        let v: string | number | null;
        try { v = cleanValue(f, x.value); } catch (err) {
          if (!(err instanceof Fail)) throw err;
          if (TEXT_MAX[f]) long.push([r, ` ${FIELD_KO[f]}(${chars(str(x.value, Infinity)).toLocaleString()}자 — ${TEXT_MAX[f]}자까지)`]); else bad.push([r, ` ${FIELD_KO[f]}(${str(x.value, 10)})`]);
          continue;
        }
        const now = rowCmp(r, f);
        if (cmpVal(f, v) === now) continue;
        if (cmpVal(f, x.from == null || (f === "score" && String(x.from).trim() === "") ? null : x.from) !== now && !mineWas(f, x.was, now)) { clash.push([r, ` ${FIELD_KO[f]}(지금 ${now || "빈칸"})`]); continue; }
        if (kidMoved(x.kids, r)) { clash.push([r, " 줄(그사이 이 학생으로 바뀜)"]); continue; }
        todo.push({ r, f, before: f === "status" ? (r.status || "정상") : r[f], v });
      }
      const tags = bad.length || long.length || clash.length ? await tagsOf(tx, e.id) : {}; // 이름의 구별 글은 틀렸을 때만 만든다
      const list = (a: Said[]) => `${a.slice(0, 15).map(([r, x]) => labelIn(tags, r) + x).join(", ")}${a.length > 15 ? " …" : ""}`;
      if (bad.length) fail(`틀린 칸이 ${bad.length}개 있어 아무것도 넣지 않았습니다: ${list(bad)}. 점수는 0~100(소수 첫째 자리까지), 상태는 정상·미응시·특강신청·휴회·기타입니다.`, 400, "bad_value");
      if (long.length) fail(`글이 너무 긴 칸이 ${long.length}개 있어 아무것도 넣지 않았습니다: ${list(long)}. 줄여서 다시 붙여넣어 주세요.`, 400, "bad_value");
      if (clash.length) fail(`그사이 다른 분이 바꾼 칸이 ${clash.length}개 있어 아무것도 넣지 않았습니다: ${list(clash)}. 새 값을 확인한 뒤 다시 붙여넣어 주세요.`, 409, "cell_conflict");
      try {
        for (const f of PASTE_FIELDS) {
          const xs = todo.filter((x) => x.f === f);
          if (!xs.length) continue;
          const aid = xs.map((x) => x.r.id);
          if (f === "score") {
            await tx`update assess.attempts a set score = u.v, ver = a.ver + 1, updated_at = now(), updated_by = ${me.email}
                     from unnest(${aid}::bigint[], ${xs.map((x) => x.v)}::numeric[]) as u(id, v) where a.id = u.id`;
          } else {
            await tx`update assess.attempts a set ${tx(f)} = u.v, ver = a.ver + 1, updated_at = now(), updated_by = ${me.email}
                     from unnest(${aid}::bigint[], ${xs.map((x) => String(x.v))}::text[]) as u(id, v) where a.id = u.id`;
          }
        }
      } catch (err) {
        if ((err as { code?: string }).code === "23505") fail("상세 과목을 바꾸면 같은 학생 줄이 둘이 되는 칸이 있어 아무것도 넣지 않았습니다.", 409, "dup_row");
        throw err;
      }
      if (todo.length) {
        await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email, action)
                 select ${e.id}, u.a, u.f, case when u.f = 'score' then to_jsonb(u.b::numeric) else to_jsonb(u.b) end,
                        case when u.f = 'score' then to_jsonb(u.v::numeric) else to_jsonb(u.v) end, ${me.email}, 'paste'
                 from unnest(${todo.map((x) => x.r.id)}::bigint[], ${todo.map((x) => x.f)}::text[],
                             ${todo.map((x) => (x.before == null ? null : String(x.before)))}::text[], ${todo.map((x) => (x.v == null ? null : String(x.v)))}::text[]) as u(a, f, b, v)`;
      }
      const rev = todo.length ? await bump(tx, e.id, me.email) : e.rev;
      await log(tx, me.email, "내신 성적 붙여넣기", { id: e.id, cells: cells.length, changed: todo.length }, ws, AREA);
      return { ok: true, rows: await rowsOf(tx, e.id), rev, changed: todo.length, same: await tagsOf(tx, e.id) };
    },
  }),

  defineAction({
    // 줄 삭제(원본 resultDelete): 삭제 표시만(변경 기록에서 되살림, B-48·C-13). 이미 삭제된 줄이면 그대로 성공.
    name: "naesinRowDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id, true);
      const r = await lockRow(tx, e.id, b.attempt_id);
      if (r.deleted) return { ok: true };
      // ver = 지우는 분이 본 줄의 판(옛 화면은 보내지 않음): 묻는 사이 다른 분이 고쳤으면 지우지 않고 지금 줄을 돌려준다
      if (b.ver !== undefined && Number(b.ver) !== Number(r.ver)) return { ok: true, conflict: true, row: r, same: await tagsOf(tx, e.id) };
      await dropRow(tx, e.id, r.id, me.email);
      return { ok: true, rev: await bump(tx, e.id, me.email), same: await tagsOf(tx, e.id) };
    },
  }),

  defineAction({
    // 줄 되살리기(원본 resultRestore): 그사이 같은 학생 줄이 새로 생겼으면 거절.
    name: "naesinRowRestore", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id, true);
      const r = await lockRow(tx, e.id, b.attempt_id);
      if (!r.deleted) return { ok: true, row: r };
      const d = await sameRow(tx, e.id, r, r.id);
      if (d) fail(`${labelIn(await tagsOf(tx, e.id), d)} 줄이 그사이 새로 생겨 되살릴 수 없습니다. 그 줄을 쓰세요.`, 409, "dup_row");
      await tx`update assess.attempts set deleted_at = null, deleted_by = '', ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${r.id}`;
      await logRow(tx, e.id, r.id, "restore", "", { deleted: true }, { deleted: false }, me.email);
      const rev = await bump(tx, e.id, me.email);
      return { ok: true, row: (await rowsOf(tx, e.id, { ids: [r.id] }))[0], rev };
    },
  }),
];
