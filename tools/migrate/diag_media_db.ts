// 온라인 진단 미디어 올리기의 DB 쪽(postgres): 짝 표시(core.migration_rows job diagmedia_pair) 읽기·쓰기 · 쓰는 경로(bank.media.storage_path) 읽기 · 옮기기 잠금.
//   diag_media_cli.ts(run --apply · undo)와 diag.ts(run --apply 넣기 전 확인)가 같이 쓴다. 판정 규칙은 diag_media.ts pairVerdict(DB 없이 시험).
//   잠금은 diag_store_sql.ts 의 넣기·되돌리기와 같은 열쇠(hashtext('migrate:diag')) — 미디어 되돌리기가 지우는 동안 DB 줄 넣기가 끼어들지 않게.
import postgres from "postgres";
import { pgOptions } from "./conn.ts";
import { MIGRATED_PATH_RE, type MediaStore, newPairFp, PAIR_DIR, pairVerdict } from "./diag_media.ts";
import { assertWhub, resolveTarget } from "./run.ts";

/** 옮긴 줄 장부(job 'diag_<종류>')와 겹치지 않는 이름 — 'diag\\_%' 로 장부를 세는 곳에 끼지 않게 */
export const PAIR_JOB = "diagmedia_pair";
type Tx = postgres.TransactionSql;

async function session<T>(tRaw: string, write: boolean, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const t = await resolveTarget(tRaw);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    return await sql.begin(async (tx) => {
      if (!write) await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return await fn(tx);
    }) as T;
  } finally {
    await sql.end();
  }
}
const inUseOf = async (tx: Tx) => new Set((await tx`select storage_path from bank.media`).map((r) => String(r.storage_path)));
export const pairOf = async (tx: postgres.Sql | Tx) => ((await tx`select fp from core.migration_rows where job = ${PAIR_JOB} and key = 'pair'`)[0]?.fp as string | undefined) ?? null;

/** DB 쪽: 짝 표시와 쓰는 경로(읽기만) */
export const readDbSide = (tRaw: string) => session(tRaw, false, async (tx) => ({ pair: await pairOf(tx), inUse: await inUseOf(tx) }));

/** 옮기기 잠금을 잡고 쓰는 경로를 다시 읽어 fn 에 넘긴다(fn 이 끝날 때까지 잠금 유지 — undoMedia 의 locked) */
export const lockedInUse = (tRaw: string) => <T>(fn: (inUse: Set<string>) => Promise<T>): Promise<T> =>
  session(tRaw, false, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('migrate:diag'))`;
    return await fn(await inUseOf(tx));
  });

/** 짝 표시 확인. allowCreate(미디어 run --apply)면 양쪽 모두 처음일 때 저장소 → DB 순으로 새로 남긴다(저장소에만 있으면 adopt 가 그 값일 때만 이음). 아니면 양쪽이 같아야 함.
 *  맞지 않으면 멈춤(아무것도 하지 않음). 첫 올리기 둘이 겹쳐 DB 에서 진 쪽은 자기가 방금 남긴 저장소 표시를 지우고 멈춘다(검수 Rv284 A1 — 표시 둘이 남아 영구히 멈추지 않게) */
export async function checkPair(tRaw: string, store: MediaStore, allowCreate: boolean, adopt = ""): Promise<{ fp: string; created: boolean }> {
  const db = await readDbSide(tRaw), st = await store.pairs();
  const fresh = !(await store.list()).length && ![...db.inUse].some((p) => MIGRATED_PATH_RE.test(p));
  const v = pairVerdict(db.pair, st, fresh, allowCreate, adopt);
  if ("stop" in v) throw new Error(`${v.stop} 아무것도 하지 않았습니다.`);
  if ("ok" in v) return { fp: v.fp, created: false };
  const fp = v.fp ?? newPairFp();
  if (!v.fp) await store.pairPut(fp);
  const got = await session(tRaw, true, async (tx) => {
    await tx`insert into core.migration_rows (job, key, fp) values (${PAIR_JOB}, 'pair', ${fp}) on conflict (job, key) do nothing`;
    return await pairOf(tx);
  });
  if (got !== fp) {
    if (!v.fp) await store.remove([`${PAIR_DIR}/${fp}.png`]); // 내가 남긴 저장소 표시만(앞서 있던 표시는 건드리지 않음)
    throw new Error("DB 에 다른 짝 표시가 먼저 적혔습니다(동시에 두 번 올림). 이번에 남긴 저장소 표시는 지웠고 아무것도 올리지 않았습니다. 앞 올리기가 끝난 뒤 다시 돌리세요.");
  }
  return { fp, created: true };
}
