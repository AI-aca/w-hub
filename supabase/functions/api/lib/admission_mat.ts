// 입학요강·기출 자료(admission.materials) — 저장소 규칙과 등록(브라우저가 저장소에 올린 뒤 서버가 크기를 확인하고 줄을 넣음). 6-8.
//   원본(옛 과학고 저장소 eb11e38)은 공개 버킷의 파일 목록을 그대로 보였다. W-HUB 는 비공개 저장소 + 줄(학교·파일 이름)을 두고, 보기는 10분 주소(52번 4-8 S-8).
import { db } from "./db.ts";
import { log } from "./audit.ts";
import { AREA } from "./admission_scope.ts";
import type { MatKind } from "./admission_sci.ts";

/** 20MB = 옛 과학고 사이트의 올리기 한도(script.js 2465줄)와 같게 */
export const MAT_BUCKET = { id: "materials", maxBytes: 20 * 1024 * 1024, mime: ["application/pdf"] };
/** 저장소 위치: '<종류>/<시각>_<난수12>.pdf' (서버가 만든 모양만 받음) */
export const MAT_PATH_RE = /^(guide|exam)\/\d{10,16}_[0-9a-f]{12}\.pdf$/;
export const matPath = (kind: MatKind): string =>
  `${kind}/${Date.now()}_${Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => x.toString(16).padStart(2, "0")).join("")}.pdf`;

/** 등록(같은 위치를 다시 등록하면 = 응답만 끊긴 경우, 새 줄 없이 앞 줄 번호) */
export async function registerMaterial(ws: string, by: string, p: { kind: MatKind; path: string; file_name: string; school: string; size: number }) {
  return await db(async (tx) => {
    const [had] = await tx`select id::int as id from admission.materials where storage_bucket = ${MAT_BUCKET.id} and storage_path = ${p.path}`;
    if (had) return { id: had.id as number, again: true };
    const [r] = await tx`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by)
      values (${ws}, ${p.kind}, ${p.school}, ${p.file_name}, ${MAT_BUCKET.id}, ${p.path}, ${p.size}, ${by}) returning id::int as id`;
    await log(tx, by, "입시 자료 올리기", { id: r.id, kind: p.kind, size: p.size }, ws, AREA);
    return { id: r.id as number, again: false };
  });
}
