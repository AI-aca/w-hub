// 8단계 온라인 진단 옛 자료(원장님이 옛 진단 루트 폴더를 통째로 내려받은 것) → 옮길 줄. 설계 Dg8 4-4·4-5, 대조표 55 7-1·7-2·10.
// 순수 함수만 둔다(DB·파일·구글 접근 없음). 엑셀은 web/src/shared/core/xlsx_read.ts 의 readXlsx 결과(ReadSheet[])로 받는다.
// JSON 으로 받은 시트는 sheetFromJson 으로 같은 꼴로 바꾼다. 파일(이미지·오디오·로고)은 이름·크기·sha256 만 받는다(읽기는 명령 줄 몫).
//   parseDiag(받은 것) → 14종 옮길 줄(KINDS) + 일부러 다름(intentional) + 원본 불일치(mismatches) + 설정 키 목록(settingKeys) + 알림 개수(notes).
//   14종: 설정·학급·학급 평균·시험지·지운 시험지(백업 폴더)·문항·묶음·미디어·로고/배너·성적표 배너·응시 줄·문항별상세·코멘트·AI 지시문.
//   성적표 배너(banner): 루트 academy_banner.* 가 로고 자리 규칙(lib/brand_rules.ts — PNG·WebP · 400KB · 가로세로 1~4000)에 맞으면 core.brand_assets 의 banner 자리(0036)로
//     옮길 줄 하나(내용은 base64). 맞지 않으면(JPEG·큰 그림·둘 이상) 줄을 만들지 않고 notes 로 알린다(그 그림은 로고·배너 미디어로는 그대로 옮김 — 원장님이 화면에서 올림).
// 비밀값 규칙: adminCode·masterCode·geminiKey 와 이름이 코드·키·비밀번호 꼴인 설정은 값을 읽지 않는다(키 이름만 목록에).
//   GAS 주소·폴더 링크(masterUrl·mainServerLink·시험지 targetFolderUrl)도 옮기지 않는다.
// 멈추는 경우(throw)는 원본 짜임이 설계와 다를 때뿐이고, 메시지에는 시트 이름·줄 번호·칸 이름만 넣는다(학생 이름·점수 값 없음).
import { createHash } from "node:crypto";
import type { ReadSheet } from "../../web/src/shared/core/xlsx_read.ts";
import { MAX_BYTES as BANNER_MAX, sniff as brandSniff } from "../../supabase/functions/api/lib/brand_rules.ts";
import { parseBank } from "./diag_sheet_bank.ts";
import { parseStudents } from "./diag_sheet_attempts.ts";

export type Cell = string | number | boolean;
export const KINDS = [
  "settings", "classes", "class_avg", "papers", "deleted_papers", "questions", "bundles",
  "media", "brand", "banner", "attempts", "item_details", "comments", "prompts",
] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = {
  settings: "설정", classes: "학급", class_avg: "학급 평균", papers: "시험지", deleted_papers: "지운 시험지(백업)",
  questions: "문항", bundles: "묶음", media: "미디어", brand: "로고·배너", banner: "성적표 배너", attempts: "응시 줄",
  item_details: "문항별상세", comments: "코멘트", prompts: "AI 지시문",
};
/** 옮길 줄 하나. key 는 다시 돌려도 같은 값(옛 ID·시트 행 번호로 만듦, 이름·점수를 넣지 않음) */
export interface Rec { key: string; data: Record<string, unknown> }
export type Records = Record<Kind, Rec[]>;
/** 받은 파일 하나(이미지·오디오·로고). 내용은 받지 않고 지문만 */
/** 옛 줄 이름(학생ID·문항번호) → key 조각. 시트 줄 번호는 앞줄을 지우면 밀리므로 쓰지 않는다(옛 사이트도 응시는 학생ID, 문항은 문항번호로 줄을 찾음).
 *  영숫자·_·- 만이면 그대로, 아니면(한글·':' 등) 지문 — key 는 화면·장부에 나가므로 이름 같은 글자를 넣지 않는다 */
export const keyPart = (id: string): string => (/^[A-Za-z0-9_-]{1,60}$/.test(id) ? id : `~${hash16(id)}`);
export const hash16 = (t: string): string => createHash("sha256").update(t).digest("hex").slice(0, 16);

/** mime = 머리 바이트로 본 실제 종류가 그 자리에 허용되면 그것(diag_media.ts realMime). 없으면 이름 확장자로 */
export interface MediaFile { name: string; drive_id: string; bytes: number; sha256: string; mime?: string; /** 로고·배너 파일의 내용(성적표 배너 자리용, 400KB 이하만) */ data?: Uint8Array }
/** 시험지 폴더 하나({A|B}_{이름} 또는 백업/ 안의 지운 시험지 폴더) */
export interface PaperFolder { folder: string; bank: ReadSheet[] | null; students: ReadSheet[] | null; images: MediaFile[]; audios: MediaFile[] }
export interface DiagSource {
  /** 설정 시트(중앙관리) — 첫 탭: A 설정키 · B 설정값 */
  settings: ReadSheet[];
  /** ClassAverageConfig 시트(없으면 null) */
  classAvg: ReadSheet[] | null;
  /** 루트의 시험지 폴더들 */
  folders: PaperFolder[];
  /** 백업/ 폴더 안 지운 시험지 폴더들 */
  backups: PaperFolder[];
  /** 루트 academy_logo·academy_banner */
  brand: MediaFile[];
  /** AI 지시문(옛 코드에서 글자 그대로 떼어 온 것) */
  prompts: { key: string; text: string }[];
}
/** AI 지시문 key 4개(8-B lib/diag_ai.ts 가 읽는 것)와 옛 출처(옛 화면 코드 안 글이 있던 함수) 짝. --prompts 의 key 는 둘 중 하나로 쓴다.
 *  옛 출처에는 저장된 글이 없어 사람이 W-HUB 모양으로 고쳐 쓴 글을 넣는다(옛 출처 → key 짝은 8-B 지시문 화면 PR 의 표). 문항 만들기 도우미 등 다른 key 는 멈춤 */
export const PROMPT_KEYS = ["common", "grade", "overall", "section"] as const;
const PROMPT_FROM: Record<string, (typeof PROMPT_KEYS)[number]> = {
  getGradeTone: "common", gradeWithAI: "grade", generateOverallComment: "overall", generateSectionComments: "section",
};
/** 답 모양 이름(8-B 지시문 화면의 저장 규칙과 같음 — 없으면 AI 답을 읽지 못함) */
const PROMPT_NEEDS: Partial<Record<string, string>> = { grade: "score", overall: "comment", section: "comments" };
function promptKey(k: string): string {
  if ((PROMPT_KEYS as readonly string[]).includes(k)) return k;
  const to = PROMPT_FROM[k];
  if (!to) throw new Error(`AI 지시문 '${k}': key 는 ${PROMPT_KEYS.join("·")} 또는 옛 출처 ${Object.keys(PROMPT_FROM).join("·")} 가운데 하나여야 합니다.`);
  return to;
}
/** 성적표 배너 key(작업공간마다 하나) */
export const BANNER_KEY = "banner";
const b64 = (b: Uint8Array) => { let t = ""; for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(t); };
/** 루트 academy_banner.* → 성적표 배너 줄(core.brand_assets banner 자리). 로고 자리 규칙에 맞지 않으면 줄 없이 notes 로 */
function parseBanner(brand: MediaFile[], ctx: Ctx, out: Records) {
  const list = brand.filter((m) => /^academy_banner\./i.test(m.name));
  if (!list.length) return;
  if (list.length > 1) { ctx.note("성적표 배너 파일이 둘 이상(배너 자리에 넣지 않음 — 원장님이 화면에서 올림)"); return; }
  const m = list[0];
  if (!m.data) { ctx.note(`성적표 배너가 ${BANNER_MAX / 1024}KB 를 넘거나 읽지 않음(배너 자리에 넣지 않음 — 원장님이 화면에서 올림)`); return; }
  const k = m.data.length <= BANNER_MAX ? brandSniff(m.data) : null;
  if (!k) { ctx.note(`성적표 배너가 PNG·WebP ${BANNER_MAX / 1024}KB 이하가 아님(배너 자리에 넣지 않음 — 원장님이 화면에서 올림)`); return; }
  if (k.w < 1 || k.h < 1 || k.w > 4000 || k.h > 4000) { ctx.note("성적표 배너 가로·세로를 읽지 못함(배너 자리에 넣지 않음 — 원장님이 화면에서 올림)"); return; }
  out.banner.push({ key: BANNER_KEY, data: { mime: k.mime, width: k.w, height: k.h, bytes: m.data.length, sha256: m.sha256, b64: b64(m.data) } });
}

/** 일부러 다름: 정규화 규칙마다 바뀐 줄 key 목록(값은 넣지 않음) */
export interface Intentional { rule: string; kind: Kind; keys: string[] }
/** 원본 불일치: 원본 안에서 이미 안 맞는 것(원본값을 그대로 옮기고 따로 보고) */
export interface Mismatch { what: string; kind: Kind; key: string }
export interface SettingKey { key: string; moved: boolean; why: string }
export interface DiagParsed {
  records: Records; intentional: Intentional[]; mismatches: Mismatch[]; settingKeys: SettingKey[]; notes: Record<string, number>;
  /** 시험지마다 학생ID 중복 수(0 이 아닌 것만) */
  dupIds: Record<string, number>;
  /** 시험지 목록(설정 categories)에 없어 옮기지 않은 폴더 이름(시험지 이름 — 학생 정보 아님, 원장님 확인용) */
  unlisted: string[];
}

/** 값을 읽지 않는 설정 키(대조표 55 7-2) */
export const SECRET_KEYS = ["adminCode", "masterCode", "geminiKey"];
/** 옮기지 않는 주소 키(GAS 주소·폴더 링크) */
export const URL_KEYS = ["masterUrl", "mainServerLink"];
/** 이름이 비밀 꼴인 키(알려지지 않은 키도 값을 읽지 않게). 끝이 아니라 어디에 들어 있어도(geminiApiKeys·adminPassword1 등).
 *  넓게 막는 쪽이 안전하다(막힌 키는 이름만 설정 키 목록에 '옮기지 않음'으로 남는다) */
export const isSecretKey = (k: string) => SECRET_KEYS.includes(k) || /(code|key|password|passwd|secret|token|pw)|pin(?![a-z])/i.test(k);
const CLASS_AVG_HEAD = ["grade", "className", "listening", "reading", "writing", "vocab", "grammar", "total"] as const;

/** 칸 → 글자(앞뒤 공백 그대로). 불 값 칸(엑셀 t="b")은 시트에 보이던 'TRUE'·'FALSE' 로(FALSE 가 빈칸으로 사라지지 않게) */
export const cellText = (v: Cell | undefined | null): string => (v == null ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v));
export const s = (v: Cell | undefined | null): string => cellText(v).trim();
const hnorm = (v: Cell | undefined) => s(v).replace(/\s+/g, "").toLowerCase();
export const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

/** 변환 중 모으는 것(여러 파일이 같이 씀) */
export class Ctx {
  intentional = new Map<string, Intentional>();
  mismatches: Mismatch[] = [];
  notes: Record<string, number> = {};
  dupIds: Record<string, number> = {};
  /** 일부러 다름 한 건 */
  diff(kind: Kind, rule: string, key: string) {
    const id = `${kind}\u0000${rule}`;
    const it = this.intentional.get(id) ?? { rule, kind, keys: [] };
    it.keys.push(key);
    this.intentional.set(id, it);
  }
  bad(kind: Kind, what: string, key: string) { this.mismatches.push({ what, kind, key }); }
  note(k: string, n = 1) { bump(this.notes, k, n); }
}

/** 머리 줄에서 칸 자리를 찾는다. 머리 이름은 별칭 중 하나(띄어쓰기·대소문자 무시). 필수 칸이 없으면 멈춤 */
export function headCols<K extends string>(rows: Cell[][], want: Record<K, string[]>, optional: readonly string[], where: string): { row: number; col: Record<K, number> } {
  const names = Object.keys(want) as K[];
  let best: K[] | null = null;
  for (let r = 0; r < Math.min(rows.length, 5); r++) {
    const hs = rows[r].map(hnorm);
    const col = Object.fromEntries(names.map((k) => [k, hs.findIndex((h) => want[k].some((a) => hnorm(a) === h))])) as Record<K, number>;
    const missing = names.filter((k) => col[k] < 0 && !optional.includes(k));
    if (missing.length === 0) return { row: r, col };
    if (!best || missing.length < best.length) best = missing;
  }
  if (!best) throw new Error(`${where}: 머리 줄이 없습니다.`);
  throw new Error(`${where}: 머리 칸(${best.map((k) => want[k][0]).join("·")})을 찾지 못했습니다.`);
}

/** 머리 줄에서 도구가 모르는 칸을 이름으로 알린다 — 없어도 되는 칸(코멘트 등)의 머리글이 조금 다를 때 말없이 빠지지 않게 */
export function strangers(head: Cell[], col: Record<string, number>, where: string, ctx: Ctx) {
  const known = new Set(Object.values(col));
  head.forEach((h, i) => { if (s(h) !== "" && !known.has(i)) ctx.note(`${where} 모르는 머리 칸(읽지 않음): ${s(h)}`); });
}

/** 숫자 칸: 숫자 그대로 · '12' '85.5%' 같은 글자는 숫자로 · 빈칸 null · 그 밖은 멈춤 */
export function num(v: Cell | undefined, where: string): number | null {
  if (typeof v === "number") { if (!Number.isFinite(v)) throw new Error(`${where}: 숫자가 아닙니다.`); return v; }
  const t = s(v).replace(/[,%\s]/g, "");
  if (t === "") return null;
  if (!/^-?\d+(\.\d+)?$/.test(t)) throw new Error(`${where}: 숫자로 읽지 못했습니다.`);
  return Number(t);
}

/** JSON 으로 받은 시트 → ReadSheet. { name, rows } · 줄 배열 · 객체 배열(첫 객체의 키가 머리) 세 꼴 */
export function sheetFromJson(name: string, v: unknown): ReadSheet {
  const cell = (x: unknown): Cell => (typeof x === "number" || typeof x === "boolean" ? x : x == null ? "" : typeof x === "string" ? x : JSON.stringify(x));
  if (v && typeof v === "object" && !Array.isArray(v) && Array.isArray((v as { rows?: unknown }).rows)) {
    return sheetFromJson(s((v as { name?: string }).name ?? name) || name, (v as { rows: unknown[] }).rows);
  }
  if (!Array.isArray(v)) throw new Error(`JSON 시트 '${name}': 배열이 아닙니다.`);
  if (v.every((r) => Array.isArray(r))) return { name, rows: (v as unknown[][]).map((r) => r.map(cell)) };
  if (v.every((r) => r && typeof r === "object")) {
    const head = Object.keys(v[0] ?? {});
    return { name, rows: [head, ...v.map((o) => head.map((h) => cell((o as Record<string, unknown>)[h])))] };
  }
  throw new Error(`JSON 시트 '${name}': 줄 짜임을 읽지 못했습니다.`);
}

/** 설정 시트 → 설정 줄·키 목록·categories·classes 원문 */
function parseSettings(sheets: ReadSheet[], out: Records, keys: SettingKey[]): { categories: string; classes: string } {
  const sh = sheets[0];
  if (!sh) throw new Error("설정 시트에 탭이 없습니다.");
  let categories = "", classes = "";
  const seen = new Set<string>();
  sh.rows.forEach((row, r) => {
    const k = s(row[0]);
    if (k === "" || (r === 0 && ["설정키", "key", "키"].includes(k.toLowerCase()))) return;
    if (seen.has(k)) throw new Error(`설정 시트 ${r + 1}행: 같은 설정 키가 두 번 있습니다.`);
    seen.add(k);
    if (isSecretKey(k)) { keys.push({ key: k, moved: false, why: "비밀값(값을 읽지 않음)" }); return; }
    if (URL_KEYS.includes(k)) { keys.push({ key: k, moved: false, why: "GAS 주소·폴더 링크(옮기지 않음)" }); return; }
    const v = s(row[1]);
    if (k === "categories") { categories = v; keys.push({ key: k, moved: true, why: "시험지 목록 → 시험지" }); return; }
    if (k === "classes") { classes = v; keys.push({ key: k, moved: true, why: "학급 목록 → 학급" }); return; }
    // 원본 대조용으로 설정 줄은 읽지만 W-HUB 로는 옮기지 않는다(총괄 결정 B안 — diag_project.ts EXCLUDED 'settings', 검수 Rv272 L4)
    keys.push({ key: k, moved: false, why: "설정 값 — 0031 에 담을 표 없음(B안, 옮기지 않음)" });
    out.settings.push({ key: `set:${k}`, data: { key: k, value: v } });
  });
  return { categories, classes };
}

const parseJson = (t: string, where: string): unknown => {
  try { return JSON.parse(t); } catch { throw new Error(`${where}: JSON 으로 읽지 못했습니다.`); }
};

/** 설정 categories → 시험지 줄. 폴더 링크(targetFolderUrl)는 버린다 */
function parseCategories(text: string, ctx: Ctx, out: Records): { key: string; folder: string }[] {
  if (text === "") { ctx.note("설정 categories 빈칸(시험지 0)"); return []; }
  const arr = parseJson(text, "설정 categories");
  if (!Array.isArray(arr)) throw new Error("설정 categories: 배열이 아닙니다.");
  const seen = new Set<string>(), res: { key: string; folder: string }[] = [];
  arr.forEach((c, i) => {
    const o = (c ?? {}) as Record<string, unknown>, where = `설정 categories ${i + 1}번째`;
    const id = s(o.id as Cell), name = s(o.name as Cell), cls = s(o.classification as Cell) || "A";
    if (id === "" || name === "") throw new Error(`${where}: id 또는 name 이 비었습니다.`);
    if (seen.has(id)) throw new Error(`${where}: 같은 id 가 두 번 있습니다.`);
    if (cls !== "A" && cls !== "B") throw new Error(`${where}: classification 이 A·B 가 아닙니다.`);
    seen.add(id);
    const key = `paper:${id}`;
    if (s(o.classification as Cell) === "") ctx.diff("papers", "분류 빈칸 → A(옛 화면 기본값)", key);
    if (s(o.targetFolderUrl as Cell) !== "") ctx.diff("papers", "폴더 링크(targetFolderUrl) 옮기지 않음", key);
    const tl = num(o.timeLimit as Cell, `${where} timeLimit`);
    if (typeof o.timeLimit === "string" && tl != null) ctx.diff("papers", "권장 시간 글자 → 숫자(분)", key);
    out.papers.push({ key, data: { name, classification: cls, target_grade: s(o.targetGrade as Cell), time_limit_min: tl, sort: i, created_date: s(o.createdDate as Cell), deleted: false } });
    res.push({ key, folder: `${cls}_${name}` });
  });
  return res;
}

/** 설정 classes → 학급 줄. 짜임: [{grade, name|className|cls}] 또는 {학년: [이름…]}(실제 짜임 미확인 — 다르면 멈춤) */
function parseClasses(text: string, ctx: Ctx, out: Records) {
  if (text === "") { ctx.note("설정 classes 빈칸(학급 0)"); return; }
  const v = parseJson(text, "설정 classes");
  const list: { grade: string; name: string }[] = [];
  if (Array.isArray(v)) {
    v.forEach((c, i) => {
      const o = (c ?? {}) as Record<string, unknown>;
      const grade = s(o.grade as Cell), name = s((o.name ?? o.className ?? o.cls) as Cell);
      if (grade === "" || name === "") throw new Error(`설정 classes ${i + 1}번째: grade 또는 학급 이름이 비었습니다.`);
      list.push({ grade, name });
    });
  } else if (v && typeof v === "object") {
    for (const [grade, names] of Object.entries(v as Record<string, unknown>)) {
      if (!Array.isArray(names)) throw new Error(`설정 classes '${grade}': 학급 이름 배열이 아닙니다.`);
      for (const n of names) list.push({ grade: s(grade), name: s(n as Cell) });
    }
  } else throw new Error("설정 classes: 짜임을 읽지 못했습니다.");
  const seen = new Set<string>();
  list.forEach(({ grade, name }, i) => {
    const key = `class:${grade}:${name}`;
    if (seen.has(key)) throw new Error(`설정 classes ${i + 1}번째: 같은 학년·학급이 두 번 있습니다.`);
    seen.add(key);
    const below = name.includes("미달");
    if (below) ctx.diff("classes", "미달반: 이름 글자 규칙 → is_below 칸(D-11)", key);
    out.classes.push({ key, data: { grade, name, sort: i, is_below: below } });
  });
}

/** ClassAverageConfig → 학급 평균 줄. Total 은 다시 계산하지 않는다(영역 합과 다르면 원본 불일치로 보고만) */
function parseClassAvg(sheets: ReadSheet[] | null, ctx: Ctx, out: Records) {
  if (!sheets?.[0]) { ctx.note("학급 평균 시트 없음"); return; }
  const rows = sheets[0].rows;
  const want = Object.fromEntries(CLASS_AVG_HEAD.map((h) => [h, [h]])) as Record<(typeof CLASS_AVG_HEAD)[number], string[]>;
  const { row: hr, col } = headCols(rows, want, [], "학급 평균 시트");
  for (let r = hr + 1; r < rows.length; r++) {
    const at = (h: (typeof CLASS_AVG_HEAD)[number]) => rows[r][col[h]];
    const grade = s(at("grade")), name = s(at("className"));
    if (grade === "" && name === "") { if (rows[r].some((x) => s(x) !== "")) ctx.note("학급 평균 학년·학급 빈 줄(건너뜀)"); continue; }
    const key = `avg:${grade}:${name}`;
    if (out.class_avg.some((x) => x.key === key)) throw new Error(`학급 평균 시트 ${r + 1}행: 같은 학년·학급이 두 번 있습니다.`);
    const data: Record<string, unknown> = { grade, class_name: name, legacy_row: r + 1 };
    let blank = false;
    for (const h of CLASS_AVG_HEAD.slice(2)) {
      const n = num(at(h), `학급 평균 시트 ${r + 1}행 ${h}`);
      if (n == null) blank = true;
      data[h] = n ?? 0;
    }
    if (blank) ctx.diff("class_avg", "빈 칸 → 0(옛 parseFloat 저장과 같음)", key);
    const sum = ["listening", "reading", "writing", "vocab", "grammar"].reduce((a, h) => a + (data[h] as number), 0);
    if (Math.abs(sum - (data.total as number)) > 1e-9) ctx.bad("class_avg", "Total ≠ 영역 합(Total 그대로 옮김)", key);
    out.class_avg.push({ key, data });
  }
}

/** 백업 폴더 이름 '{A|B}_{이름}_백업_yyyyMMdd_HHmmss' → 지운 시험지 줄 */
/** 로고·배너 줄 key: 파일 이름 대신 이름 지문(화면 출력·대조·멈춤 글에 이름이 나오지 않게 — 검수 Rv284 6). NFC 이름의 FNV-1a 32비트 */
export function brandKey(name: string): string {
  let h = 0x811c9dc5;
  for (const ch of new TextEncoder().encode(name.normalize("NFC"))) { h ^= ch; h = Math.imul(h, 0x01000193) >>> 0; }
  return `brand:n-${h.toString(16).padStart(8, "0")}`;
}

export function backupKey(folder: string): { key: string; classification: string; name: string; at: string } {
  const m = folder.trim().normalize("NFC").match(/^([AB])_(.+)_백업_(\d{8})_(\d{6})$/); // 맥에서 받은 폴더 이름(NFD)도 같은 글자로(검수 Rv284 N1)
  if (!m) throw new Error("백업 폴더 이름이 '{A|B}_{이름}_백업_yyyyMMdd_HHmmss' 꼴이 아닙니다.");
  return { key: `bak:${m[3]}_${m[4]}`, classification: m[1], name: m[2], at: `${m[3]}_${m[4]}` };
}

const emptyRecords = (): Records => Object.fromEntries(KINDS.map((k) => [k, []])) as unknown as Records;

/** 받은 것 전부 → 14종 옮길 줄 */
export function parseDiag(src: DiagSource): DiagParsed {
  const ctx = new Ctx(), out = emptyRecords(), settingKeys: SettingKey[] = [];
  const { categories, classes } = parseSettings(src.settings, out, settingKeys);
  const papers = parseCategories(categories, ctx, out);
  parseClasses(classes, ctx, out);
  parseClassAvg(src.classAvg, ctx, out);
  const byFolder = new Map<string, PaperFolder>();
  // 시트의 시험지 이름과 받은 폴더 이름은 NFC 로 맞춰 견준다(맥에서 받은 폴더는 NFD — 검수 Rv284 5)
  for (const f of src.folders) {
    const n = f.folder.trim().normalize("NFC");
    if (byFolder.has(n)) throw new Error("같은 이름의 시험지 폴더가 두 개 있습니다(어느 것을 읽을지 모름).");
    byFolder.set(n, f);
  }
  for (const p of papers) {
    const pf = p.folder.normalize("NFC"), f = byFolder.get(pf);
    if (!f) { ctx.note("폴더 없는 시험지(문항·응시 0)"); continue; }
    byFolder.delete(pf);
    parseFolder(p.key, f, ctx, out);
  }
  if (byFolder.size) ctx.note("시험지 목록에 없는 폴더(옮기지 않음 — 원장님 확인)", byFolder.size);
  const unlisted = [...byFolder.keys()].sort();
  for (const f of src.backups) {
    const b = backupKey(f.folder);
    if (out.deleted_papers.some((x) => x.key === b.key)) throw new Error("같은 시각의 백업 폴더가 두 개 있습니다.");
    out.deleted_papers.push({ key: b.key, data: { name: b.name, classification: b.classification, deleted_at_legacy: b.at, deleted: true } });
    parseFolder(b.key, f, ctx, out);
  }
  for (const m of src.brand) out.brand.push({ key: brandKey(m.name), data: { name: m.name, drive_id: m.drive_id, bytes: m.bytes, sha256: m.sha256, ...(m.mime ? { mime: m.mime } : {}) } });
  parseBanner(src.brand, ctx, out);
  for (const p of src.prompts) {
    const k = promptKey(p.key), need = PROMPT_NEEDS[k];
    if (out.prompts.some((x) => x.key === `prompt:${k}`)) throw new Error(`AI 지시문 '${p.key}': 같은 키(${k})가 두 번 있습니다.`);
    if (!p.text.trim()) throw new Error(`AI 지시문 '${p.key}': 글이 비어 있습니다.`);
    if (need && !p.text.includes(need)) throw new Error(`AI 지시문 '${p.key}': 답 모양의 이름 ${need} 가 없습니다(서버가 AI 답에서 이 이름을 읽음).`);
    out.prompts.push({ key: `prompt:${k}`, data: { text: p.text } });
  }
  return {
    records: out, intentional: [...ctx.intentional.values()], mismatches: ctx.mismatches, settingKeys, notes: ctx.notes, dupIds: ctx.dupIds, unlisted,
  };
}

function parseFolder(paperKey: string, f: PaperFolder, ctx: Ctx, out: Records) {
  const qs = parseBank(paperKey, f, ctx, out);
  if (f.students?.[0]) parseStudents(paperKey, f.students[0], qs, ctx, out);
  else ctx.note("학생DB 없는 시험지 폴더");
}
