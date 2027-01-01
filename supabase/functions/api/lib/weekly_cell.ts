// 성적 칸 값(class.records)의 검사 · 잠금 · 저장. 입력표 칸 저장 · 붙여넣기(actions.ts)와 바뀐 내역 되돌리기(areas/class/log.ts)가 같이 쓴다.
import type { Tx } from "./db.ts";
import { fail, numVal, str } from "./util.ts";
import { EV } from "./class_words.ts";
import { changeLogReady, logChanges } from "./class_change.ts";
import { ACT_MAX, actPoint } from "./week_score.ts";

export const FIELDS = ["att", "book", "beh", "nt", "hw", "act", "test", "mock", "act_g"] as const;
export type Field = typeof FIELDS[number];

export function clean(f: Field, v: unknown): string | number | boolean | null {
  if (v == null || v === "") return null;
  if (f === "att") { const s = str(v, 4); if (!["출석", "지각", "결석"].includes(s)) fail("출결 값이 올바르지 않습니다."); return s; }
  if (f === "hw") { const s = str(v, 1); if (!["A", "B", "C", "D"].includes(s)) fail("과제는 A~D 입니다."); return s; }
  if (f === "act_g") { const s = str(v, 1); if (!["A", "B", "C"].includes(s)) fail("발표 등급은 A~C 입니다."); return s; }
  if (f === "book") return v === true || v === 1 || v === "1";
  const n = numVal(v, "0 이상의 숫자를 넣으세요."); // 참·거짓·배열·객체는 400(검수 낮음-3)
  if (!Number.isFinite(n) || n < 0) fail("0 이상의 숫자를 넣으세요.");
  if (["beh", "nt", "act"].includes(f)) { if (!Number.isInteger(n) || n > 50) fail("횟수는 0~50 입니다."); return n; }
  if (f === "test" && n > 100) fail("위클리테스트는 100점까지입니다.");
  return Math.round(n * 10) / 10;
}

/** DB 에서 읽은 칸 값 → 응답과 같은 모양(numeric 은 글자로 오므로 숫자로) */
export const recVal = (f: Field, v: unknown) => (v == null ? null : f === "test" || f === "mock" ? Number(v) : v) as string | number | boolean | null;

/** 칸 값 하나를 검사해 저장할 값으로(입력표·붙여넣기 공용). 실전특강 평가 원점수는 평가 회차에서만, 만점을 넘지 못함. */
export function checkValue(f: Field, raw: unknown, mx: { mock: boolean; max: number | null }) {
  const v = clean(f, raw);
  if (f === "mock" && v != null) {
    if (!mx.mock) fail(`${EV} 회차가 아닙니다.`);
    if (mx.max != null && Number(v) > mx.max) fail(`만점(${mx.max})을 넘을 수 없습니다.`);
  }
  return v;
}

/** 발표를 0~5점으로 넣는 학기인가(five)에 따라 그 칸의 지금 값. 전에 든 A · B · C 는 5 · 3 · 1 로 읽는다(week_score.ts actPoint) */
export const cellVal = (f: Field, row: { v?: unknown; act_g?: unknown } | undefined, five: boolean) => (f === "act" && five ? actPoint(row?.act_g, row?.v) : recVal(f, row?.v));
export function mustFive(f: Field, v: unknown, five: boolean): void { if (f === "act" && five && v != null && Number(v) > ACT_MAX) fail(`발표 점수는 0~${ACT_MAX} 입니다.`); }
/** 0~5점 학기의 발표 칸에는 값이 하나다: 숫자를 넣으면 그 칸에 전에 든 글자를, 글자를 넣으면 숫자를 비운다(사람이 그 칸을 고칠 때만) */
export const twin = (f: Field, five: boolean): Field | null => (!five ? null : f === "act" ? "act_g" : f === "act_g" ? "act" : null);

/** 칸 값 하나를 검사해서 넣는다(입력표·되돌리기). 여러 명은 putRecords */
export async function putRecord(tx: Tx, c: { session_id: number; class_id: number; course_id: number }, sid: string, f: Field, raw: unknown, by: string, mx: { mock: boolean; max: number | null }, five = false) {
  const v = checkValue(f, raw, mx), other = twin(f, five);
  mustFive(f, v, five);
  const put = { [f]: v, ...(other ? { [other]: null } : {}), updated_by: by };
  const row = { session_id: c.session_id, class_id: c.class_id, student_id: sid, ...put };
  const [r] = await tx`insert into class.records ${tx(row)}
                       on conflict (session_id, class_id, student_id) do update
                       set ${tx(put)}, ver = class.records.ver + 1, updated_at = now()
                       returning ver`;
  return { ver: r.ver as number, value: v };
}

/** 붙여넣기: 검사를 마친 값(checkValue)을 여러 학생에게 한 질의로 넣는다. 한 질의는 같은 줄을 두 번 고칠 수 없어서,
 *  같은 학생이 여러 번 오면 번째마다 나눠 차례로 넣는다(판 번호가 온 횟수만큼 오르고 마지막 값이 남음 — 학생마다 저장하던 때와 같음). */
export async function putRecords(tx: Tx, c: { session_id: number; class_id: number }, f: Field, rows: { student_id: string; value: unknown }[], by: string, five = false) {
  const other = twin(f, five);
  const turns: { student_id: string; [k: string]: unknown }[][] = [], seen = new Map<string, number>();
  for (const r of rows) {
    const k = seen.get(r.student_id) ?? 0;
    seen.set(r.student_id, k + 1);
    (turns[k] ??= []).push({ student_id: r.student_id, [f]: r.value });
  }
  for (const list of turns)
    await tx`insert into class.records (session_id, class_id, student_id, ${tx(f)}, updated_by)
             select ${c.session_id}, ${c.class_id}, x.student_id, x.${tx(f)}, ${by} from jsonb_populate_recordset(null::class.records, ${tx.json(list as never)}) x
             on conflict (session_id, class_id, student_id) do update
             set ${tx(f)} = excluded.${tx(f)}${other ? tx`, ${tx(other)} = null` : tx``}, updated_by = excluded.updated_by, ver = class.records.ver + 1, updated_at = now()`;
}

/** 칸 값 비교용(고치기 전 값이 지금 값과 같은가): 숫자는 숫자로. 셈에서는 빈 출결 = 출석 · 빈 교재 = 지참이지만 여기서는 다른 값이다 —
 *  같게 보면 둘이 빈칸을 보고 '출석'과 '지각'을 같이 넣을 때 먼저 저장된 '출석'을 알림 없이 덮었다(다섯 명 동시 저장 시험: 20번 중 7번) */
export function norm(f: Field, x: unknown): string | number | boolean | null {
  if (x == null || x === "") return null;
  if (f === "book") return x === true || x === 1 || x === "1" || x === "true";
  if (f === "att" || f === "hw" || f === "act_g") return String(x);
  const n = Number(x);
  return Number.isFinite(n) ? n : String(x);
}

/** 같은 학생·같은 회차 칸의 저장을 차례로(칸 저장·붙여넣기 공용). 여러 명이면 번호 순서로 잠가 서로 기다리다 멈추지 않게 한다.
 *  한 질의로 잠근다 — unnest 는 배열 순서대로 한 줄씩 내므로 잠그는 순서도 번호 순서 그대로다. */
export async function lockStudents(tx: Tx, c: { session_id: number; class_id: number }, sids: string[]) {
  const keys = [...new Set(sids)].sort().map((sid) => `weekly-rec|${c.session_id}|${c.class_id}|${sid}`);
  await tx`select pg_advisory_xact_lock(hashtext(k)) from unnest(${keys}::text[]) as t(k)`;
}

export interface RecChange { student_id: string; field: Field; before: unknown; after: unknown; row_new: boolean }
/** 성적 칸 바뀐 내역(0020 class.change_log, lib/class_change.ts). 칸 이름 = 그때 반 이름·회차 날짜·과목(학생 이름은 읽을 때 붙임) */
export async function logRecords(tx: Tx, ws: string, email: string, c: { session_id: number; class_id: number; term_id: number; course_id: number }, kind: "edit" | "paste" | "undo", list: RecChange[]) {
  if (!list.length || !(await changeLogReady(tx))) return [];
  const [k] = await tx`select sc.subject_id::int as subject_id, coalesce(sb.name, '') as sub, k.name as cls, s.on_date::text as on_date
                       from class.session_cells sc join class.sessions s on s.id = sc.session_id join class.classes k on k.id = sc.class_id
                       left join class.subjects sb on sb.id = sc.subject_id where sc.session_id = ${c.session_id} and sc.class_id = ${c.class_id}`;
  const label = k ? `${k.cls} ${k.on_date} ${k.sub}`.trim() : "";
  return await logChanges(tx, ws, email, list.map((x) => ({
    course_id: c.course_id, term_id: c.term_id, target: "record" as const, kind, field: x.field, session_id: c.session_id, class_id: c.class_id,
    subject_id: k?.subject_id ?? null, student_id: x.student_id, before: x.before, after: x.after, row_new: x.row_new, label,
  })));
}
