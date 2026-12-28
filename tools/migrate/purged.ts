// W-HUB 화면에서 [완전히 삭제]한 생기부 · 합격 사례 원본 · 입학요강/기출은 옮기기를 다시 돌려도 되살리지 않는다(원장님 12-28).
//   표시 = 삭제를 시작할 때 남긴 변경 기록(core.audit_log, 서버 lib/admission_purge.ts startLog)의 legacy_key. DB 구조는 그대로.
//   옮기기의 지문(core.migration_rows)만으로는 모자란다: 지문이 없는 옛 줄 · 지문을 적지 않는 입학요강 · 글자 없이 PDF 만 있던 과학고/외고 생기부는 '새 줄'로 보여 다시 들어왔다.
//   PDF 복사(record_files_copy)는 줄을 따라가므로 줄이 없으면 짝도 없고, 남은 줄의 자리 'purged/<번호>'는 짝에서 뺀다.
import type postgres from "postgres";

const FROM = "from core.audit_log where area = 'admission' and action like '%완전히 삭제 시작' and detail->>'legacy_key' is not null";
/** SQL 조건: 이 열쇠(legacy_key)의 줄을 W-HUB 에서 완전히 삭제했는지 */
export const PURGED = (key: string) => String.raw`(${key} in (select detail->>'legacy_key' ${FROM}))`;
/** 전수 대조가 쓰는 열쇠 모음(읽기만) */
export const purgedKeys = async (sql: postgres.Sql | postgres.TransactionSql): Promise<Set<string>> =>
  new Set((await sql.unsafe(`select distinct detail->>'legacy_key' as k ${FROM}`)).map((r) => String(r.k)));
