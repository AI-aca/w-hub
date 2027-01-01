// 입시 › 입학요강·기출 자료 — 원본(옛 과학고 저장소 eb11e38) '입학요강 목록'·'기출문제 목록'. 6-8.
//   목록·보기 = 열람 이상, 내려받기 = 입력(원본 '교사') 이상, 올리기·이름 고치기·숨기기 = 관리(원본 삭제 대신 숨기기, 52번 4-8 S-9).
//   올리기는 6-3·6-6 과 같은 방식: ① admMatUploadUrl(위치·올릴 주소) → ② 브라우저가 비공개 저장소(materials)에 바로 올림 → ③ admMatAdd(서버가 크기 확인 → 줄).
//   학교는 파일 이름에서 찾아 미리 채우고(lib admission_sci matSchoolOf) 올리기 전·뒤에 고칠 수 있다. 연도 거르기는 파일 이름의 20xx(원본과 같음, 화면).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import type { Tx } from "../../lib/db.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { fail, str, strIn } from "../../lib/util.ts";
import { seenVals } from "../../lib/seen.ts";
import { download, ensureBucket, fileSize, safePath, signUpload, signView } from "../../lib/storage.ts";
import { admWideOnly, admWs, AREA, isForeign, VIEW_SECONDS } from "../../lib/admission_scope.ts";
import { notPurging } from "../../lib/admission_purge.ts";
import { pdfHeadOk } from "../../lib/exam_ai_store.ts";
import { UNASSIGNED } from "../../lib/admission_essaysave.ts";
import { MAT_KIND_KO, MAT_SCHOOLS, type MatKind } from "../../lib/admission_sci.ts";
import { MAT_BUCKET, MAT_PATH_RE, matPath, registerMaterial } from "../../lib/admission_mat.ts";

/** 자료 종류. 작업공간 B(외고·국제고)는 입학요강만(기출문제 없음, 54번 E-12) */
const kindIn = (v: unknown, ws: string): MatKind => {
  const k = String(v ?? "");
  if (!(k in MAT_KIND_KO)) fail("입학요강·지난 입학시험 중에서 고르세요.");
  if (k === "exam" && isForeign(ws)) fail("외고·국제고 입시에는 기출문제 자료가 없습니다. 입학요강만 올릴 수 있습니다.", 404, "not_found");
  return k as MatKind;
};
/** 파일 이름(보이는 이름): 경로 글자·못 쓰는 글자 빼고 1~200자, '.pdf' 로 끝나게. 넘으면 자르지 않고 거절(틀96). old = 지금 저장된 이름(그대로면 받음) */
const nameIn = (v: unknown, old?: string): string => {
  const n = strIn(v, 200, "파일 이름은", old).replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim();
  if (/\.pdf$/i.test(n) ? n.length < 5 : !n) fail("파일 이름을 넣으세요.");
  return /\.pdf$/i.test(n) ? n : strIn(`${n}.pdf`, 200, "파일 이름은 끝에 붙는 .pdf 까지 더해", old);
};
const schoolIn = (v: unknown, old?: string): string => strIn(v, 60, "학교 이름은", old);
async function matOf(tx: Tx, ws: string, id: unknown, lock = false) {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0) fail("파일을 고르세요.");
  const [m] = await tx`select id::int as id, kind, school_name, file_name, storage_bucket, storage_path, status from admission.materials where id = ${n} and workspace_id = ${ws} ${lock ? tx`for update` : tx``}`;
  if (!m) fail("없는 파일입니다.", 404, "not_found");
  kindIn(m.kind, ws); // 작업공간 B 에 기출 줄이 있어도(옮기기 등) 보기·고치기·숨기기 모두 404(검수 L-3)
  return m;
}

export default [
  defineAction({
    // 목록(최근 올린 것부터 — 원본은 저장소 이름 내림차순 = 올린 시각 순). archived = 숨긴 파일(관리만)
    name: "admMatList", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, access, body: b }) => {
      admWs(ws);
      const kind = kindIn(b.kind, ws), archived = b.archived === true;
      if (archived && ROLE_RANK[access!.role] < ROLE_RANK.admin) fail("숨긴 파일은 관리 권한이 있어야 볼 수 있습니다.", 403, "forbidden");
      const rows = await tx`select m.id::int as id, m.school_name, m.file_name, m.file_size::float8 as file_size, m.created_at, coalesce(u.name, '') as by_name
        from admission.materials m left join core.users u on u.email = m.created_by
        where m.workspace_id = ${ws} and m.kind = ${kind} and m.status = ${archived ? "archived" : "active"} order by m.created_at desc, m.id desc`;
      // 작업공간 B: 파일 이름에서 학교를 찾을 학교 목록(코드에 적지 않고 설정의 학교별 문항 학교 이름 — lib admission_sci matSchoolOf 의 schools)
      const schools = isForeign(ws) ? (await tx`select school_name as n from admission.essay_schools where workspace_id = ${ws} group by school_name order by min(sort), school_name`)
        .map((r) => r.n as string).filter((n) => n !== UNASSIGNED) : undefined;
      // 작업공간 A: 영재학교 학교 목록(과학고 21개 뒤에 붙임) — 코드에 적지 않고 학생 입시 정보의 '영재학교 지원학교' 이름 + 이미 그 이름으로 올린 자료의 학교
      const gifted = schools ? undefined : (await tx`select n from (
          select trim(p.gifted_school) as n from admission.profiles p join people.student_tracks t on t.id = p.track_id join people.students s on s.id = t.student_id
            where s.workspace_id = ${ws} and t.track = 'sci'
          union select trim(m.school_name) from admission.materials m where m.workspace_id = ${ws}) x
        where n <> '' and not (n = any(${[...MAT_SCHOOLS]}::text[])) order by n`).map((r) => r.n as string);
      return { ok: true, rows, ...(schools ? { schools } : { gifted }) };
    },
  }),

  defineAction({
    name: "admMatUploadUrl", who: { area: AREA, need: "admin" },
    run: ({ ws, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "입학요강·지난 입학시험");
      const kind = kindIn(b.kind, ws), size = Number(b.size);
      if (!Number.isFinite(size) || size <= 0) fail("PDF 파일을 고르세요.");
      if (size > MAT_BUCKET.maxBytes) fail("파일이 20MB를 넘습니다. 용량을 줄여 주세요.");
      return Promise.resolve({ path: matPath(kind) });
    },
    after: async (prep) => {
      const p = prep as { path: string };
      await ensureBucket(MAT_BUCKET);
      return { ok: true, path: p.path, url: await signUpload(MAT_BUCKET.id, p.path) };
    },
  }),

  defineAction({
    name: "admMatAdd", who: { area: AREA, need: "admin" },
    run: ({ ws, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "입학요강·지난 입학시험");
      const kind = kindIn(b.kind, ws), path = str(b.path, 300);
      if (!safePath(path) || !MAT_PATH_RE.test(path) || !path.startsWith(`${kind}/`)) fail("파일 위치가 올바르지 않습니다. 다시 올려 주세요.");
      return Promise.resolve({ kind, path, file_name: nameIn(b.file_name), school: schoolIn(b.school) });
    },
    after: async (prep, { ws, me }) => {
      const p = prep as { kind: MatKind; path: string; file_name: string; school: string };
      const size = await fileSize(MAT_BUCKET.id, p.path);
      if (size == null) fail("올린 파일을 찾지 못했습니다. 다시 올려 주세요.", 404, "not_found");
      if (size! > MAT_BUCKET.maxBytes) fail("파일이 20MB를 넘습니다. 용량을 줄여 주세요.");
      // 내용이 정말 PDF 인지(이름만 .pdf 인 파일이 '완료'로 들어가 학생 화면 목록에 나오고 열리지 않았다)
      if (!pdfHeadOk(await download(MAT_BUCKET.id, p.path, MAT_BUCKET.maxBytes))) fail("올린 파일이 PDF가 아닙니다. PDF 파일을 다시 올려 주세요.");
      return { ok: true, ...(await registerMaterial(ws, me.email, { ...p, size: size! })) };
    },
  }),

  defineAction({
    // 보기·내려받기(10분 주소). 내려받기는 입력 이상(원본 교사·관리자만 내려받기 단추)
    name: "admMatUrl", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, access, body: b }) => {
      admWs(ws);
      const m = await matOf(tx, ws, b.id);
      const dl = b.download === true;
      if (dl && ROLE_RANK[access!.role] < ROLE_RANK.editor) fail("내려받기는 입력 권한이 있어야 합니다.", 403, "forbidden");
      if (m.status !== "active" && ROLE_RANK[access!.role] < ROLE_RANK.admin) fail("없는 파일입니다.", 404, "not_found");
      return { bucket: m.storage_bucket, path: m.storage_path, name: dl ? m.file_name : "" };
    },
    after: async (prep) => {
      const p = prep as { bucket: string; path: string; name: string };
      return { ok: true, url: await signView(p.bucket, p.path, VIEW_SECONDS, p.name), seconds: VIEW_SECONDS };
    },
  }),

  defineAction({
    // seen = 창을 연 때의 이름 · 학교(보낸 때만 견줌). 다르면 409 — 이름만 고친 저장이 그사이 다른 분이 바꾼 학교를 되돌리지 않게(목록 98번)
    name: "admMatSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "입학요강·지난 입학시험");
      const m = await matOf(tx, ws, b.id, true);
      const file_name = nameIn(b.file_name, m.file_name), school = schoolIn(b.school, m.school_name);
      if (file_name === m.file_name && school === m.school_name) return { ok: true, unchanged: true, file_name, school };
      seenVals({ file_name: m.file_name, school: m.school_name }, b.seen, "그사이 다른 분이 이 파일의 이름이나 학교를 바꿨습니다. 저장하지 않았습니다.");
      await tx`update admission.materials set file_name = ${file_name}, school_name = ${school} where id = ${m.id}`;
      await log(tx, me.email, "입시 자료 고치기", { id: m.id }, ws, AREA);
      return { ok: true, file_name, school };
    },
  }),

  defineAction({
    // 숨기기·다시 보이기(원본은 영구 삭제 — W-HUB 는 지우지 않음)
    name: "admMatArchive", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "입학요강·지난 입학시험");
      const m = await matOf(tx, ws, b.id);
      const to = b.archived === true ? "archived" : "active";
      if (m.status === to) return { ok: true, unchanged: true };
      await tx`update admission.materials set status = ${to} where id = ${m.id}`;
      if (to === "active") await notPurging(tx, "mat", Number(m.id)); // 줄을 잡은 뒤에 봐야 같은 순간의 완전히 삭제가 보임
      await log(tx, me.email, to === "archived" ? "입시 자료 숨기기" : "입시 자료 다시 보이기", { id: m.id }, ws, AREA);
      return { ok: true };
    },
  }),
];
