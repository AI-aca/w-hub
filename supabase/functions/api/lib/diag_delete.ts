// 온라인 진단 응시 기록 지우기·되살리기의 한 길(응시 기록 화면의 하나·여럿 삭제 diagAttemptDelete · 문제은행의 학생 기록 비우기 bankRecordsClear ·
//   되살리기 상자 bankTrashRestore · 묶음 되살리기 diagAttemptBatchRestore 가 모두 이 파일만 쓴다).
//   지우기 = 표시만(deleted_at · deleted_by). 한 번에 둘 이상 지우면 '묶음'으로 남는다: 시험지마다 bank.trash 한 줄(kind attempts = 여럿 삭제,
//     records = 학생 기록 비우기)을 만들고 응시 줄의 deleted_batch 가 그 줄을 가리킨다(0034). 하나만 지운 것은 묶음 없이 낱낱.
//   되살리기: 묶음 전체(남은 것 모두 + 비우기가 숨긴 입장 코드) 또는 하나씩. 하나만 되살려도 그 응시의 입장 코드 숨김이 풀리고,
//     묶음의 남은 수(그 묶음을 가리키는 지운 응시 수)가 줄어든다. 마지막 하나가 되살아나면 묶음도 되살린 것으로 닫는다(남은 숨긴 코드도 보이게).
//   권한: 학생 기록 비우기로 생긴 묶음의 응시를 되살리는 일은 비우기와 같은 권한(문제은행 관리 + 성적·온라인 진단 관리) — 더 엄한 쪽.
//   동시에: 지우기·되살리기는 모두 작업공간 하나의 잠금(lockDeletes)을 맨 먼저 잡고, 그 뒤에 시험지(줄 잠금·lockPaper)·응시 줄을 잠근다.
//     묶음 줄을 넣으면 Postgres 가 그 시험지 줄에 외래 키 잠금(FOR KEY SHARE)을 건다 — 그래서 시험지를 먼저 잡고 lockDeletes 를 기다리는 길이 있으면
//     서로 기다리게 된다(검수 Rv282 1). 학생 기록 비우기·되살리기 상자도 이 차례를 따른다(areas/bank/trash.ts).
//     응시 줄을 고치기 전에 그 입장 코드 줄을 먼저 잡는다(학생 제출 = 입장 코드 줄 → 응시 줄 — 검수 Rv285 2). 전체 차례는 lib/diag_locks.ts.
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { fail } from "./util.ts";
import { areaOpen } from "./area_open.ts";
import { BANK, DIAG } from "./bank_data.ts";
import { lockAttempts, lockDeletes, lockSessions } from "./diag_locks.ts";

export { lockDeletes };

export const BATCH_KINDS = ["attempts", "records"] as const;
export type BatchKind = (typeof BATCH_KINDS)[number];

/** 학생 기록(비우기 묶음)을 다룰 권한: 문제은행 관리 + 성적·온라인 진단 관리 */
export async function recordsAdmin(tx: Tx, me: Me, ws: string): Promise<boolean> {
  return !!(await areaOpen(tx, me, ws, BANK, "admin")) && !!(await areaOpen(tx, me, ws, DIAG, "admin"));
}

export interface DeleteOut { at: string; batches: number[] }
/** 응시 여럿 지우기. ids 는 이미 잠근(또는 지울 차례가 정해진) 지운 표시 없는 응시 — 부르는 쪽이 입장 코드 줄 → 응시 줄 차례로 먼저 잠근다. 둘 이상이면(또는 kind 가 records 면) 시험지마다 묶음 한 줄.
 *  extra = 묶음 data 에 더할 것(records: 숨긴 입장 코드 sessions · 폐기한 코드 revoked) · label = 묶음 이름 */
export async function deleteAttempts(tx: Tx, o: { ws: string; ids: number[]; by: string; kind?: BatchKind; label?: string; extra?: Record<string, unknown>; paperId?: number }): Promise<DeleteOut> {
  const [{ at }] = await tx`select now()::text as at`;
  const kind = o.kind ?? "attempts";
  const ids = [...new Set(o.ids)];
  const batches: number[] = [];
  const asBatch = kind === "records" || ids.length >= 2;
  // 시험지마다(묶음 줄은 시험지에 달린다 — 시험지가 없는 옛 응시는 묶지 않음)
  const byPaper = new Map<number | null, number[]>();
  if (ids.length) {
    for (const r of await tx`select a.id::int as id, p.id::int as paper_id from assess.attempts a join assess.assessments s on s.id = a.assessment_id
        left join bank.papers p on p.assessment_id = s.id where a.id = any(${ids}::bigint[]) and s.workspace_id = ${o.ws}`) {
      const k = (r.paper_id as number | null) ?? null;
      byPaper.set(k, [...(byPaper.get(k) ?? []), r.id as number]);
    }
  }
  if (kind === "records" && o.paperId != null && !byPaper.has(o.paperId)) byPaper.set(o.paperId, []); // 응시 없이 코드만 숨기는 비우기도 묶음 한 줄
  for (const [pid, list] of [...byPaper.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    let batch: number | null = null;
    if (asBatch && pid != null) {
      const label = o.label ?? `여럿 삭제 · 응시 ${list.length}건`;
      const [t] = await tx`insert into bank.trash (workspace_id, paper_id, kind, label, data, deleted_by)
        values (${o.ws}, ${pid}, ${kind}, ${label.slice(0, 200)}, ${tx.json({ attempts: list, at, ...(o.extra ?? {}) } as never)}, ${o.by}) returning id::int as id`;
      batch = t.id as number;
      batches.push(batch);
    }
    if (list.length) {
      await tx`update assess.attempts set deleted_at = ${at}::timestamptz, deleted_by = ${o.by}, deleted_batch = ${batch}, ver = ver + 1, updated_by = ${o.by}, updated_at = now()
        where id = any(${list}::bigint[]) and deleted_at is null`;
    }
  }
  return { at, batches };
}

type TrashRow = { id: number; paper_id: number; kind: string; data: { attempts?: number[]; sessions?: number[]; at?: string }; restored_at: string | null };
/** 묶음 줄 읽기(lock 이면 잠금 — 없으면 null) */
async function batchOf(tx: Tx, ws: string, id: number, lock = true): Promise<TrashRow | null> {
  const [t] = await tx`select id::int as id, paper_id::int as paper_id, kind, data, restored_at from bank.trash
    where id = ${id} and workspace_id = ${ws} and kind = any(${[...BATCH_KINDS]}::text[]) ${lock ? tx`for update` : tx``}`;
  return (t as unknown as TrashRow) ?? null;
}
/** 묶음을 닫음: 남은 지운 응시 모두 되살림 + 비우기가 숨긴 입장 코드 다시 보임 + 되살린 것으로 표시. 돌려줌 = 되살린 응시 수 */
async function closeBatch(tx: Tx, t: TrashRow, by: string): Promise<number> {
  const a = await tx`update assess.attempts set deleted_at = null, deleted_by = '', deleted_batch = null, ver = ver + 1, updated_by = ${by}, updated_at = now()
    where deleted_batch = ${t.id} and deleted_at is not null returning id`;
  if (t.kind === "records" && t.data.sessions?.length && t.data.at) {
    await tx`update assess.diag_sessions set cleared_at = null, ver = ver + 1, updated_at = now()
      where paper_id = ${t.paper_id} and id = any(${t.data.sessions}::bigint[]) and cleared_at = ${t.data.at}::timestamptz`;
  }
  await tx`update bank.trash set restored_at = now(), restored_by = ${by} where id = ${t.id}`;
  return a.length;
}
/** 묶음 전체 되살리기: { restored(되살린 응시 수), same(이미 닫힌 묶음) }. 권한은 부르는 쪽이 kindOf 로 먼저 본다 */
export async function restoreBatch(tx: Tx, ws: string, id: number, by: string): Promise<{ restored: number; same: boolean; kind: string }> {
  // 차례: 입장 코드 줄 → 응시 줄 → 묶음 줄(lib/diag_locks.ts 6 → 9 → 11). 묶음 줄은 응시 지우기 잠금(lockDeletes) 아래에서만 바뀌므로 먼저 잠그지 않고 읽어도 된다
  const t0 = await batchOf(tx, ws, id, false);
  if (t0 && !t0.restored_at) {
    const aids = (await tx`select id::int as id from assess.attempts where deleted_batch = ${id} and deleted_at is not null`).map((r) => r.id as number);
    await lockSessions(tx, { ids: t0.kind === "records" ? t0.data.sessions ?? [] : [], attemptIds: aids });
    await lockAttempts(tx, aids);
  }
  const t = await batchOf(tx, ws, id);
  if (!t) fail("없는 묶음입니다. 목록을 다시 불러온 뒤 다시 하세요.", 404, "not_found");
  if (t!.restored_at) return { restored: 0, same: true, kind: t!.kind };
  return { restored: await closeBatch(tx, t!, by), same: false, kind: t!.kind };
}
/** 묶음 종류(권한 보기용, 잠그지 않음) */
export async function batchKind(tx: Tx, ws: string, id: number): Promise<string | null> {
  const [t] = await tx`select kind from bank.trash where id = ${id} and workspace_id = ${ws} and kind = any(${[...BATCH_KINDS]}::text[])`;
  return (t?.kind as string) ?? null;
}
/** 응시 낱낱 되살리기(묶음에 든 것도). 그 응시의 입장 코드 숨김을 풀고, 남은 것이 없어진 묶음은 닫는다. 돌려줌 = 되살린 수 */
/** 되살릴 응시가 든 비우기 묶음이 숨긴 입장 코드 번호(잠그지 않고 읽음). 묶음에 드는 응시·묶음 글은 응시 지우기 잠금(lockDeletes, 1번) 안에서만 바뀌므로
 *  그 잠금을 쥔 쪽에서는 응시 줄(9)을 잠그기 전에 읽어도 같은 값이다 — 입장 코드 줄(6)을 응시 줄보다 먼저 잡으려고(검수 Rv287 L1) */
export async function hiddenSessions(tx: Tx, attemptIds: number[]): Promise<number[]> {
  if (!attemptIds.length) return [];
  const rows = await tx`select t.data->'sessions' as s from bank.trash t
    where t.kind = 'records' and t.id in (select deleted_batch from assess.attempts where id = any(${attemptIds}::bigint[]) and deleted_at is not null)`;
  return rows.flatMap((r) => (Array.isArray(r.s) ? r.s as number[] : []));
}
export async function restoreAttempts(tx: Tx, ws: string, ids: number[], by: string): Promise<number> {
  if (!ids.length) return 0;
  // 차례: 입장 코드 줄(이 응시의 것 + 닫힐 수 있는 비우기 묶음이 숨긴 것) → 응시 줄 → 묶음 줄(lib/diag_locks.ts). 묶음 번호도 응시 줄을 잠그기 전에 읽는다(위 hiddenSessions)
  await lockSessions(tx, { ids: await hiddenSessions(tx, ids), attemptIds: ids });
  const was = await tx`select id::int as id, deleted_batch::int as batch from assess.attempts where id = any(${ids}::bigint[]) and deleted_at is not null`;
  if (!was.length) return 0;
  const got = was.map((r) => r.id as number);
  await lockAttempts(tx, got);
  // 입장 코드 숨김은 그 응시가 든 비우기 묶음이 숨긴 것만 푼다(숨긴 시각 = 묶음 data.at). 따로 지운 뒤 비우기로 숨은 코드는 그 묶음이 닫힐 때 풀린다(검수 Rv282 5).
  //   숨긴 시각은 서버가 값으로 넘겨 쓸 때(cleared_at = ${at}) 밀리초까지만 남는다(postgres.js 가 날짜로 바꿈) — 묶음 글(data.at)은 마이크로초까지라 SQL 안에서 견줄 때는 밀리초로 자른다.
  await tx`update assess.diag_sessions s set cleared_at = null, ver = s.ver + 1, updated_at = now()
    from assess.attempts a join bank.trash t on t.id = a.deleted_batch and t.kind = 'records'
    where a.id = any(${got}::bigint[]) and s.attempt_id = a.id and s.cleared_at = date_trunc('milliseconds', (t.data->>'at')::timestamptz)`;
  await tx`update assess.attempts set deleted_at = null, deleted_by = '', deleted_batch = null, ver = ver + 1, updated_by = ${by}, updated_at = now() where id = any(${got}::bigint[])`;
  for (const b of [...new Set(was.map((r) => r.batch as number | null).filter((x): x is number => x != null))].sort((x, y) => x - y)) {
    const t = await batchOf(tx, ws, b);
    if (!t || t.restored_at) continue;
    const [{ n }] = await tx`select count(*)::int as n from assess.attempts where deleted_batch = ${b} and deleted_at is not null`;
    if (n === 0) await closeBatch(tx, t, by);
  }
  return got.length;
}
/** 고른 응시 가운데 학생 기록 비우기 묶음에 든 것이 있는지(되살리기 권한) */
export async function inRecordsBatch(tx: Tx, ids: number[]): Promise<boolean> {
  if (!ids.length) return false;
  const [{ n }] = await tx`select count(*)::int as n from assess.attempts a join bank.trash t on t.id = a.deleted_batch where a.id = any(${ids}::bigint[]) and t.kind = 'records'`;
  return n > 0;
}
/** 삭제한 기록 목록의 묶음들(아직 닫지 않은 것): 남은 수 · 처음 수 · 시험지 */
export async function batchList(tx: Tx, ws: string, paperId: number | null) {
  return await tx`select t.id::int as id, t.kind, t.label, t.deleted_at, coalesce(u.name, t.deleted_by) as deleted_by_name, t.paper_id::int as paper_id, p.name as paper_title,
      (select count(*)::int from assess.attempts a where a.deleted_batch = t.id and a.deleted_at is not null) as left,
      coalesce(jsonb_array_length(t.data->'attempts'), 0)::int as total,
      (select count(*)::int from assess.diag_sessions s where t.kind = 'records' and s.paper_id = t.paper_id and s.cleared_at = date_trunc('milliseconds', (t.data->>'at')::timestamptz)
        and s.id in (select x::bigint from jsonb_array_elements_text(coalesce(t.data->'sessions', '[]'::jsonb)) x)) as codes
    from bank.trash t join bank.papers p on p.id = t.paper_id left join core.users u on u.email = t.deleted_by
    where t.workspace_id = ${ws} and t.kind = any(${[...BATCH_KINDS]}::text[]) and t.restored_at is null and (${paperId}::bigint is null or t.paper_id = ${paperId})
    order by t.deleted_at desc, t.id desc limit 200`;
}
