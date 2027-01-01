// 일일보고서 › 입력 줄: 저장(새 줄·칸 고침) · 여러 줄 붙여넣기 · 지우기 · 되살리기 (입력 이상).
// 칸 단위 자동 저장에 맞게 한 번에 한 줄. 고칠 때는 보낸 칸만 바꾼다. 화면이 보던 값(from)과 칸마다 견줘 다른 분이 다른 칸을 고쳤으면
//   그 칸은 그대로 두고 보낸 칸만 넣는다(실전특강 주간 기록·모의고사와 같은 방식). from 이 없는 옛 화면은 줄의 판(ver)으로 견준다.
//   같은 칸·함께 정해지는 칸(entryLinked)·날짜를 그사이 다른 분이 고쳤으면 쓰지 않고
//   { conflict: true, row: 서버의 지금 줄 }(analysis/cells.ts 와 같은 모양: 화면 공용 충돌 창이 지금 값과 내 값을 보여 줌).
// 마감한 달·앞날·없는 날짜·칸 규칙(진단에 유형 등)은 DB 제약에 닿기 전에 쉬운 말로 거절한다(lib/daily_data.ts).
// 지우기는 표시만(deleted_at). 잇기 규칙:
//   · 등록으로 바꾼 가등록 줄은 지울 수 없다(이어진 등록 줄을 먼저 지움).
//   · 가등록에서 바꾼 등록 줄의 날짜는 가등록한 날보다 앞으로 고칠 수 없다(dailyPreConvert 와 같은 규칙).
//     반대로 등록으로 바꾼 가등록 줄의 날짜도 이어진 등록 줄 날짜보다 뒤로 고칠 수 없다(D-3).
// 구분을 진단 ↔ 그 밖(가등록 빼고)으로 바꿀 때는 금액도 같이 받아야 한다(진단비가 수강료로 남지 않게).
//   · 가등록에서 바꾼 등록 줄을 지우면 그 가등록은 다시 '등록 대기'(잇기 칸 pre_id 는 기록으로 남지만 지운 줄은 세지 않음 — 0024 부분 unique 인덱스).
//   · 지운 등록 줄을 되살릴 때 그 가등록에 살아 있는 다른 등록 줄이 있거나, 가등록 줄이 지워졌거나 '오지 않음'이면 거절
//     (가등록 줄을 잠그고 봄 — 같은 순간의 '등록으로 바꾸기'와 엇갈려 인덱스 오류(500)가 나지 않게).
// 공용 감사 기록(core.audit_log)에는 줄 번호·칸 이름만 남긴다(학생 이름·학교·금액·기록 글은 daily.change_log 에만).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { Fail, fail, numIn } from "../../lib/util.ts";
import {
  AREA, changeLog, clientKeyIn, dayIn, ENTRY_FIELDS, type EntryField, entryLock, entryOne, entryProblem, type EntryVals, FIELD_KO, fieldIn, keyedRows, kindSub,
  MAX_PASTE, notFuture, openFor,  cellDiff, chainKey, chainOpen, chainMoveOpen, entryLinked, type Row, settingsOf, studentOk, TYPE_KO, typeOf,
} from "../../lib/daily_data.ts";
import { josa } from "../../lib/josa.ts";

const valsOf = (r: Row): EntryVals => ({
  day: r.day, type: typeOf(r.kind, r.sub), course: r.course, student_name: r.student_name, student_id: r.student_id, school_name: r.school_name,
  grade: r.grade, class_name: r.class_name, amount: r.amount, memo: r.memo,
});
const objIn = (v: unknown, what: string): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v)) fail(`${josa(what, "이")} 올바르지 않습니다.`);
  return v as Record<string, unknown>;
};
/** 새 줄 칸 전부 읽기(빈 칸은 기본값). 틀리면 [칸, 까닭] 목록 */
function newVals(day: string, src: Record<string, unknown>, diagFee: number): { v: EntryVals; errs: [string, string][] } {
  const errs: [string, string][] = [];
  const v = { day, type: "new", course: null, student_name: "", student_id: null, school_name: "", grade: null, class_name: "", amount: null, memo: "" } as EntryVals;
  for (const f of ENTRY_FIELDS) {
    if (f === "day") continue;
    if (!(f in src) && f !== "type" && f !== "student_name") continue;
    try { (v as unknown as Record<string, unknown>)[f] = fieldIn(f, src[f]); } catch (e) {
      if (e instanceof Fail) errs.push([f, e.message]); else throw e;
    }
  }
  for (const k of Object.keys(src)) if (!(ENTRY_FIELDS as readonly string[]).includes(k)) errs.push(["", `모르는 칸입니다: ${k.slice(0, 20)}`]);
  if (!errs.length) {
    if (v.type === "diag" && v.amount == null) v.amount = diagFee; // 진단비 기본 금액(0 은 0 그대로 — 무료 진단)
    const p = entryProblem(v);
    if (p) errs.push(p);
  }
  return { v, errs };
}
async function insertEntry(tx: Tx, ws: string, email: string, v: EntryVals, ck: string | null = null): Promise<number> {
  const { kind, sub } = kindSub(v.type);
  const [r] = await tx`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, student_id, school_name, grade, class_name, amount, memo, sort, created_by, updated_by, client_key)
                       values (${ws}, ${v.day}, ${kind}, ${sub}, ${v.course}, ${v.student_name}, ${v.student_id}, ${v.school_name}, ${v.grade}, ${v.class_name}, ${v.amount}, ${v.memo},
                               (select coalesce(max(sort), 0) + 1 from daily.entries where workspace_id = ${ws} and day = ${v.day}), ${email}, ${email}, ${ck})
                       returning id::int as id`;
  await changeLog(tx, ws, email, "entry", r.id, v.day, "", "add", null, v);
  return r.id;
}
/** 지금 줄의 날짜를 잠그기 전에 읽는다(달 잠금 → 줄 잠금 순서. 잠근 뒤 날짜가 바뀌었으면 충돌) */
async function dayOfEntry(tx: Tx, ws: string, id: number): Promise<string> {
  const [r] = await tx`select day::text as day from daily.entries where id = ${id} and workspace_id = ${ws}`;
  if (!r) fail("없는 줄입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return r.day;
}
const linkedIn = async (tx: Tx, preId: number) =>
  (await tx`select id::int as id, day::text as day from daily.entries where pre_id = ${preId} and deleted_at is null limit 1`)[0] ?? null;

export default [
  /** 줄 저장. 새 줄: { day, values: { type, course, student_name, student_id?, school_name, grade, class_name, amount, memo } }
   *  고침: { id, ver, values: { 바꿀 칸만 }, from: { 화면이 보던 줄의 모든 칸 } } → { ok, row } · 그사이 바뀜 { ok, conflict: true, row } · 바뀐 칸 없음 { ok, row, same: true } */
  defineAction({
    name: "dailyEntrySave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const src = objIn(body.values, "넣은 값");
      const st = await settingsOf(tx, ws);
      if (body.id == null || body.id === "") {
        // 다시 보내기(응답을 못 받은 화면이 같은 새 줄을 또 보냄): 같은 열쇠로 넣은 줄이 있으면 새로 넣지 않고 그 줄을 돌려준다(again).
        //   화면은 돌려받은 줄과 보낸 값이 다른 칸만 이어서 고침으로 보낸다(areas/daily/save.ts)
        const ck = clientKeyIn(body.client_key);
        if (ck) {
          const [had] = await keyedRows(tx, "entries", ws, ck, [ck]);
          if (had) return { ok: true, row: await entryOne(tx, ws, had), again: true };
        }
        const day = dayIn(body.day);
        notFuture(day);
        const { v, errs } = newVals(day, src, st.diag_fee);
        if (errs.length) fail(errs[0][1]);
        await studentOk(tx, ws, v.student_id);
        await openFor(tx, ws, day);
        if (chainKey(v)) await chainOpen(tx, ws, day); // 학생수에 드는 줄만 뒤에 마감한 달을 본다
        const id = await insertEntry(tx, ws, me.email, v, ck);
        await log(tx, me.email, "일일보고서 줄 넣기", { id }, ws, AREA);
        return { ok: true, row: await entryOne(tx, ws, id) };
      }
      const id = numIn(body.id, "줄 번호");
      const sent = Object.keys(src);
      for (const k of sent) if (!(ENTRY_FIELDS as readonly string[]).includes(k)) fail(`모르는 칸입니다: ${k.slice(0, 20)}`);
      const patch: Partial<Record<EntryField, unknown>> = {};
      for (const k of sent as EntryField[]) patch[k] = fieldIn(k, src[k]);
      const oldDay = await dayOfEntry(tx, ws, id);
      const newDay = (patch.day as string | undefined) ?? oldDay;
      if (newDay !== oldDay) notFuture(newDay);
      await openFor(tx, ws, oldDay, newDay);
      const r = await entryLock(tx, ws, id);
      const cur = valsOf(r), d = cellDiff<EntryVals>(ENTRY_FIELDS, cur, body.from, patch);
      const stale = Number(body.ver) !== r.ver;
      const clash = !d ? stale : (r.deleted && stale) || d.theirs.has("day") || [...d.mine].some((k) => d.theirs.has(k))
        || entryLinked(d, cur, (body.from as Record<string, unknown>).type, patch.type ?? cur.type);
      if (r.day !== oldDay || clash) {
        // 응답을 못 받은 고침을 다시 보냄(항목 128 L1): 보낸 칸이 모두 이미 지금 값과 같으면 '다른 분이 먼저 바꿈'이 아니라 같음으로 답한다
        if (!r.deleted && sent.length && sent.every((k) => patch[k as EntryField] === cur[k as EntryField])) return { ok: true, row: await entryOne(tx, ws, id), same: true };
        return { ok: true, conflict: true, row: await entryOne(tx, ws, id) };
      }
      if (r.deleted) fail("삭제한 줄입니다. 되살린 뒤 고치세요.", 409, "deleted");
      const before = cur;
      const v: EntryVals = { ...before, ...(patch as Partial<EntryVals>) };
      if (r.pre_id != null && v.day !== before.day) {
        // 가등록에서 바꾼 등록 줄: 가등록한 날보다 앞으로 옮기지 않는다(dailyPreConvert 와 같은 규칙·같은 글 — PR #133 검수 낮음 2).
        // 가등록 줄을 나눠 잠가(for share) 같은 순간 그 줄의 날짜 고침과 엇갈리지 않게 한다.
        const [p] = await tx`select day::text as day from daily.entries where id = ${r.pre_id} and workspace_id = ${ws} for share`;
        if (p && v.day < p.day) fail(`등록한 날(${v.day})이 가등록한 날(${p.day})보다 앞입니다.`);
      }
      if (r.kind === "pre" && v.day !== before.day) {
        // 반대 방향(D-3): 등록으로 바꾼 가등록 줄의 날짜를 이어진 등록 줄 날짜보다 뒤로 옮기지 않는다(같은 규칙·같은 글).
        // 이어진 등록 줄을 나눠 잠가 같은 순간 그 줄의 날짜 고침과 엇갈리지 않게 한다.
        const [l] = await tx`select day::text as day from daily.entries where pre_id = ${id} and workspace_id = ${ws} and deleted_at is null limit 1 for share`;
        if (l && l.day < v.day) fail(`등록한 날(${l.day})이 가등록한 날(${v.day})보다 앞입니다.`);
      }
      if ("type" in patch && v.type !== before.type) {
        if (r.kind === "pre" && v.type !== "pre" && await linkedIn(tx, id)) fail("등록으로 바꾼 가등록은 구분을 바꿀 수 없습니다. 이어진 등록 줄을 고치세요.", 409, "linked");
        if (r.pre_id != null && v.type !== "new" && v.type !== "re") fail("가등록에서 바꾼 등록 줄은 신규·재등록만 고를 수 있습니다.", 409, "linked");
        // 진단 ↔ 그 밖(가등록 빼고)으로 바꿀 때 금액을 같이 보내지 않으면 거절: 진단비가 수강료로(또는 수강료가 진단비로) 남지 않게.
        // 조용히 비우거나 0 으로 바꾸지 않고 무엇을 넣을지 알린다(PR #133 검수 낮음 1). 가등록으로 바꿀 때는 금액이 늘 빈칸이라 아래에서 비운다.
        if (!("amount" in patch) && v.type !== "pre" && (before.type === "diag") !== (v.type === "diag")) {
          if (v.type === "diag") fail(`진단으로 바꿀 때는 금액(진단비)도 함께 넣으세요. 기본 진단비는 ${st.diag_fee.toLocaleString()}원이고, 무료 진단이면 0을 넣습니다.`);
          fail(`진단에서 ${josa(TYPE_KO[v.type], "으로")} 바꿀 때는 금액도 함께 넣으세요. 진단비가 그대로 남지 않게, 금액이 없으면 0을 넣습니다.`);
        }
        if (v.type === "diag" && !("course" in patch)) v.course = null; // 진단으로 바꾸면 유형 칸을 비움(화면이 잠그는 것과 같게)
        if (v.type === "pre" && !("amount" in patch)) v.amount = null;
        if (v.type === "diag" || v.type === "pre") v.student_id = "student_id" in patch ? v.student_id : null;
      }
      if (v.type === "diag" && v.amount == null) v.amount = st.diag_fee;
      const p = entryProblem(v);
      if (p) fail(p[1]);
      if (v.student_id !== before.student_id) await studentOk(tx, ws, v.student_id);
      const changed = ENTRY_FIELDS.filter((f) => v[f] !== before[f]);
      if (!changed.length) return { ok: true, row: await entryOne(tx, ws, id), same: true };
      // 학생수가 바뀌는 고침만 뒤에 마감한 달을 본다: 학생수에 드는지·구분(들어옴/나감)·유형이 바뀌면 앞 날부터, 날짜만 옮기면 두 날 사이만
      const kb = chainKey(before), ka = chainKey(v);
      if (kb !== ka) await chainOpen(tx, ws, kb && ka ? (before.day < v.day ? before.day : v.day) : kb ? before.day : v.day);
      else if (ka && v.day !== before.day) await chainMoveOpen(tx, ws, before.day, v.day);
      const { kind, sub } = kindSub(v.type);
      const subKeep = v.type === before.type ? r.sub : sub; // 옛 줄의 묶인 구분(in·out)은 구분을 고르지 않으면 그대로
      await tx`update daily.entries set day = ${v.day}, kind = ${kind}, sub = ${subKeep}, course = ${v.course}, student_name = ${v.student_name},
               student_id = ${v.student_id}, school_name = ${v.school_name}, grade = ${v.grade}, class_name = ${v.class_name}, amount = ${v.amount},
               memo = ${v.memo}, pre_closed = ${kind === "pre" ? r.pre_closed : false}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
               where id = ${id}`;
      for (const f of changed) await changeLog(tx, ws, me.email, "entry", id, v.day, f, "edit", before[f], v[f]);
      await log(tx, me.email, "일일보고서 줄 고침", { id, fields: changed }, ws, AREA);
      return { ok: true, row: await entryOne(tx, ws, id) };
    },
  }),

  /** 여러 줄 붙여넣기(한 날): { day, rows: [{ type, course, student_name, school_name, grade, class_name, amount, memo }] }.
   *  전부 아니면 없음: 한 줄이라도 틀리면 아무것도 넣지 않고 { ok, added: 0, errors: [{ row(1부터), field, field_ko, error }] } */
  defineAction({
    name: "dailyEntryPaste", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const day = dayIn(body.day);
      notFuture(day);
      if (!Array.isArray(body.rows) || !body.rows.length) fail("붙여 넣을 줄이 없습니다.");
      const list = body.rows as unknown[];
      if (list.length > MAX_PASTE) fail(`한 번에 ${MAX_PASTE}줄까지 붙여 넣을 수 있습니다(지금 ${list.length}줄).`);
      // 다시 보내기: 같은 열쇠(붙여 넣은 글이 같을 때 화면이 같은 열쇠를 씀)로 이미 넣었으면 다시 넣지 않고 그때 넣은 줄을 돌려준다(again)
      const ck = clientKeyIn(body.client_key);
      const keys = ck ? list.map((_, i) => `${ck}.${i}`) : [];
      if (ck) {
        const had = await keyedRows(tx, "entries", ws, ck, keys);
        if (had.length) return { ok: true, added: had.length, errors: [], ids: had, again: true };
      }
      const st = await settingsOf(tx, ws);
      const errors: { row: number; field: string; field_ko: string; error: string }[] = [];
      const vals: EntryVals[] = [];
      list.forEach((x, i) => {
        if (!x || typeof x !== "object" || Array.isArray(x)) { errors.push({ row: i + 1, field: "", field_ko: "", error: "줄 모양이 올바르지 않습니다." }); return; }
        const src = x as Record<string, unknown>;
        if ("student_id" in src && src.student_id != null && src.student_id !== "") { errors.push({ row: i + 1, field: "student_id", field_ko: FIELD_KO.student_id, error: "붙여넣기로는 명부와 잇지 않습니다. 넣은 뒤 학생 칸에서 고르세요." }); return; }
        const { v, errs } = newVals(day, src, st.diag_fee);
        for (const [f, m] of errs) errors.push({ row: i + 1, field: f, field_ko: FIELD_KO[f] ?? "", error: m });
        vals.push(v);
      });
      if (errors.length) return { ok: true, added: 0, errors };
      await openFor(tx, ws, day);
      if (vals.some((v) => chainKey(v))) await chainOpen(tx, ws, day);
      const ids: number[] = [];
      for (const [i, v] of vals.entries()) ids.push(await insertEntry(tx, ws, me.email, v, ck ? keys[i] : null));
      await log(tx, me.email, "일일보고서 줄 붙여넣기", { day, n: ids.length }, ws, AREA);
      return { ok: true, added: ids.length, errors: [], ids };
    },
  }),

  /** 줄 지우기(표시만): { id, ver } → { ok, row } · 그사이 바뀜 { ok, conflict: true, row }
   *  아직 답을 못 받은 새 줄은 번호를 모르므로 { client_key }(넣을 때 보낸 열쇠) → 들어와 있으면 그 줄을, 없으면 지울 것이 없음 { ok, same: true, row: null } */
  defineAction({
    name: "dailyEntryDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const ck = body.id == null ? clientKeyIn(body.client_key) : null;
      const had = ck ? (await keyedRows(tx, "entries", ws, ck, [ck]))[0] : undefined;
      if (ck && had == null) return { ok: true, same: true, row: null };
      const id = had ?? numIn(body.id, "줄 번호");
      const day = await dayOfEntry(tx, ws, id);
      await openFor(tx, ws, day);
      const r = await entryLock(tx, ws, id);
      if (had != null && r.deleted) return { ok: true, row: await entryOne(tx, ws, id), same: true };
      if (r.day !== day || (had == null ? Number(body.ver) : 1) !== r.ver) return { ok: true, conflict: true, row: await entryOne(tx, ws, id) }; // 열쇠로 지울 때는 처음 넣은 판(1) 그대로일 때만 — 그사이 다른 분이 고쳤으면 묻게
      if (r.deleted) return { ok: true, row: await entryOne(tx, ws, id), same: true };
      if (chainKey(valsOf(r))) await chainOpen(tx, ws, day);
      if (r.kind === "pre") {
        const l = await linkedIn(tx, id);
        if (l) fail(`등록으로 바꾼 가등록입니다. 이어진 등록 줄(${l.day})을 먼저 삭제하세요.`, 409, "linked");
      }
      await tx`update daily.entries set deleted_at = now(), ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${id}`;
      await changeLog(tx, ws, me.email, "entry", id, day, "", "delete", { ...valsOf(r), pre_id: r.pre_id }, null);
      await log(tx, me.email, "일일보고서 줄 지우기", { id, pre_id: r.pre_id ?? null }, ws, AREA);
      return { ok: true, row: await entryOne(tx, ws, id) };
    },
  }),

  /** 지운 줄 되살리기: { id, ver } → { ok, row } */
  defineAction({
    name: "dailyEntryRestore", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const id = numIn(body.id, "줄 번호");
      const day = await dayOfEntry(tx, ws, id);
      await openFor(tx, ws, day);
      const r = await entryLock(tx, ws, id);
      if (r.day !== day || Number(body.ver) !== r.ver) return { ok: true, conflict: true, row: await entryOne(tx, ws, id) };
      if (!r.deleted) return { ok: true, row: await entryOne(tx, ws, id), same: true };
      if (chainKey(valsOf(r))) await chainOpen(tx, ws, day);
      if (r.pre_id != null) {
        const [p] = await tx`select kind, pre_closed, deleted_at is not null as deleted from daily.entries where id = ${r.pre_id} and workspace_id = ${ws} for update`;
        if (await linkedIn(tx, r.pre_id)) fail("이 가등록은 이미 다른 등록 줄과 이어져 있습니다. 그 등록 줄을 쓰거나 먼저 삭제하세요.", 409, "linked");
        if (!p || p.kind !== "pre" || p.deleted || p.pre_closed) fail("이어진 가등록 줄이 삭제됐거나 '오지 않음'입니다. 가등록 줄을 먼저 되살리거나 되돌린 뒤 하세요.", 409, "linked");
      }
      await tx`update daily.entries set deleted_at = null, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${id}`;
      await changeLog(tx, ws, me.email, "entry", id, day, "", "restore", null, valsOf(r));
      await log(tx, me.email, "일일보고서 줄 되살리기", { id }, ws, AREA);
      return { ok: true, row: await entryOne(tx, ws, id) };
    },
  }),
];
