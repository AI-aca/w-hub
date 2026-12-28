// 입시 '완전히 삭제'의 뒤 두 걸음(② 저장소 파일 → ③ 글자 · 줄). 앞 걸음(① 숨김으로 바꾸기)과 무엇을 삭제할지는 areas/admission/purge.ts.
import { db, type Tx } from "./db.ts";
import { removeFile } from "./storage.ts";
import { Fail, fail } from "./util.ts";

export interface PurgePlan { id: number; bucket: string; path: string | null }
/** ② 저장소 → ③ 줄. 어디서 멈췄는지 알 수 있는 글로 바꿔 돌려준다 */
export async function finishPurge(p: PurgePlan, rows: (tx: Tx) => Promise<void>): Promise<{ ok: true }> {
  if (p.path) {
    try { await removeFile(p.bucket, p.path); } catch (e) {
      console.error("purge storage", e instanceof Fail ? e.message : e);
      fail("저장소에서 파일을 삭제하지 못했습니다. 파일과 바꾼 글자는 숨긴 채로 남아 있습니다. [완전히 삭제]를 다시 누르면 이어서 삭제합니다.", 502, "purge_file");
    }
  }
  try { await db(rows); } catch (e) {
    console.error("purge rows", e);
    fail("원본 파일은 삭제했지만 목록 줄과 바꾼 글자를 삭제하지 못했습니다(숨긴 채로 남아 있습니다). [완전히 삭제]를 다시 누르면 이어서 삭제합니다.", 500, "purge_rows");
  }
  return { ok: true };
}
