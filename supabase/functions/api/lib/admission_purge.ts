// 입시 '완전히 삭제'의 공통 걸음: ① 시작 기록 → ② 저장소 파일 → ③ 글자 · 줄. 무엇을 삭제할지는 areas/admission/purge.ts.
//   시작 기록은 ①(숨김으로 바꾸기)과 같은 거래에서 남긴다 — 저장소 파일이 없어진 뒤 ③이 실패해도 누가 · 언제 · 무엇을 삭제했는지 남게.
//   시작 기록이 있는 줄은 다시 보이게 할 수 없다(파일이 없어지는 사이 다른 관리자가 되살려 진단을 시작하지 않게 — notPurging).
//   legacy_key = 옛 자료에서 옮긴 줄의 열쇠. 줄까지 삭제하면 이 기록에만 남는다(옮기기를 다시 돌릴 때 되살리지 않을 표시).
import { AREA } from "./admission_scope.ts";
import { type Claim, startStep } from "./admission_job.ts";
import { log } from "./audit.ts";
import { db, type Tx } from "./db.ts";
import { fileSize, removeFile } from "./storage.ts";
import { Fail, fail } from "./util.ts";

/** 종류마다 기록 이름 · 기록에서 번호가 든 칸 */
export const PURGE = { record: ["생기부 원본 완전히 삭제", "record_file_id"], ex: ["합격 사례 원본 완전히 삭제", "file_id"], mat: ["입시 자료 완전히 삭제", "id"] } as const;
export type PurgeKind = keyof typeof PURGE;
export interface PurgePlan { kind: PurgeKind; id: number; bucket: string; path: string | null }

/** 이 줄의 시작 기록 수 */
async function starts(tx: Tx, kind: PurgeKind, id: number): Promise<number> {
  const [name, key] = PURGE[kind];
  return (await tx`select count(*)::int as n from core.audit_log where area = ${AREA} and action = ${`${name} 시작`} and detail->>${key} = ${String(id)}`)[0].n;
}
/** 다시 보이기를 막는다(숨기기 · 다시 보이기 세 곳이 부름) */
export async function notPurging(tx: Tx, kind: PurgeKind, id: number): Promise<void> {
  if (await starts(tx, kind, id)) fail("완전히 삭제를 시작한 파일이라 다시 보이게 할 수 없습니다. [완전히 삭제]를 다시 눌러 끝내 주세요.", 409, "purging");
}
/** ①의 기록 */
export async function startLog(tx: Tx, kind: PurgeKind, id: number, by: string, ws: string, detail: Record<string, unknown>): Promise<void> {
  const [name, key] = PURGE[kind];
  await log(tx, by, `${name} 시작`, { ...detail, [key]: id }, ws, AREA);
}

/** ② 저장소 → ③ 줄. 어디서 멈췄는지 알 수 있는 글로 바꿔 돌려준다. rows 가 돌려준 작업은 거래가 끝난 뒤 시작한다 */
export async function finishPurge(p: PurgePlan, rows: (tx: Tx) => Promise<Claim[] | void>): Promise<{ ok: true }> {
  if (p.path) {
    let gone = 0, left = false;
    try {
      gone = await removeFile(p.bucket, p.path);
      if (!gone) left = await fileSize(p.bucket, p.path) !== null;
    } catch (e) {
      console.error("purge storage", e instanceof Fail ? e.message : e);
      left = true;
    }
    if (left) fail("저장소에서 파일을 삭제하지 못했습니다. 파일과 바꾼 글자는 숨긴 채로 남아 있습니다. [완전히 삭제]를 다시 누르면 이어서 삭제합니다.", 502, "purge_file");
    // 지운 파일이 없음: 두 번째 누름(시작 기록이 둘 이상 — 다른 창이 같은 순간에 먼저 지운 경우도)이면 지나가고, 처음이면 위치가 틀렸을 수 있어 알린다
    if (!gone && await db((tx) => starts(tx, p.kind, p.id)) < 2) fail("저장소에서 이 파일을 찾지 못해 삭제된 파일이 없습니다. 목록 줄과 바꾼 글자는 숨긴 채로 남아 있습니다. 이미 없어진 파일이면 [완전히 삭제]를 다시 눌러 마저 삭제하세요.", 502, "purge_missing");
  }
  let claims: Claim[] = [];
  try { claims = await db(rows) ?? []; } catch (e) {
    console.error("purge rows", e);
    fail("원본 파일은 삭제했지만 목록 줄과 바꾼 글자를 삭제하지 못했습니다(숨긴 채로 남아 있습니다). [완전히 삭제]를 다시 누르면 이어서 삭제합니다.", 500, "purge_rows");
  }
  for (const c of claims) void startStep(c);
  return { ok: true };
}
