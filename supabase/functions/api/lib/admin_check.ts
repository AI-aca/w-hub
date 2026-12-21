// 관리(admin) 액션 입력 검사 및 동시 수정 지문 도구
import { fail, sha256, str } from "./util.ts";

export const INT32_MAX = 2_147_483_647;
export const SORT_MIN = -10_000;
export const SORT_MAX = 100_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 양의 정수(기본 32비트 상한). 불리언·배열·객체·소수·비숫자·범위 밖은 400 거절 */
export function posInt(v: unknown, label: string, max = INT32_MAX): number {
  let n: number;
  if (typeof v === "number") {
    if (!Number.isInteger(v)) return fail(`${label} 형식이 올바르지 않습니다.`);
    n = v;
  } else if (typeof v === "string") {
    const s = v.trim();
    if (!/^\d+$/.test(s)) return fail(`${label} 형식이 올바르지 않습니다.`);
    n = Number(s);
  } else {
    return fail(`${label} 형식이 올바르지 않습니다.`);
  }
  if (!Number.isSafeInteger(n) || n < 1 || n > max) return fail(`${label} 범위가 올바르지 않습니다.`);
  return n;
}

/** 선택 양의 정수(미전달·null·빈 문자열이면 null) */
export function optPosInt(v: unknown, label: string): number | null {
  if (v === undefined || v === null || v === "") return null;
  return posInt(v, label);
}

/** 순서(sort) 정수: 미전달·null·빈 문자열이면 0, 그 외는 -10,000 ~ 100,000 정수만 허용 */
export function sortInt(v: unknown): number {
  if (v === undefined || v === null || v === "") return 0;
  let n: number;
  if (typeof v === "number") {
    if (!Number.isInteger(v)) return fail("순서는 정수여야 합니다.");
    n = v;
  } else if (typeof v === "string") {
    const s = v.trim();
    if (s === "") return 0;
    if (!/^[+-]?\d+$/.test(s)) return fail("순서는 정수여야 합니다.");
    n = Number(s);
  } else {
    return fail("순서는 정수여야 합니다.");
  }
  if (!Number.isSafeInteger(n) || n < SORT_MIN || n > SORT_MAX) {
    return fail(`순서는 ${SORT_MIN.toLocaleString()}~${SORT_MAX.toLocaleString()} 사이의 정수여야 합니다.`);
  }
  return n;
}

/** UUID 형식 검사(강사 ID 등). PG 22P02 500 방지 */
export function uuidIn(v: unknown, label: string): string {
  if (typeof v !== "string") return fail(`${label} 형식이 올바르지 않습니다.`);
  const s = v.trim();
  if (!UUID_RE.test(s)) return fail(`${label} 형식이 올바르지 않습니다.`);
  return s.toLowerCase();
}

/** 선택 문자열: 미전달·null 은 undefined, 문자열 외 타입은 400 거절 */
export function strOpt(v: unknown, label: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") return fail(`${label} 형식이 올바르지 않습니다.`);
  return v;
}

/** 선택 불리언: 미전달은 기본값, boolean 외 타입은 400 거절 */
export function boolOpt(v: unknown, def: boolean, label: string): boolean {
  if (v === undefined) return def;
  if (typeof v !== "boolean") return fail(`${label} 형식이 올바르지 않습니다.`);
  return v;
}

/** 선택 stamp: 미전달은 undefined, 문자열 외 타입은 400 거절 */
export function stampOpt(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string") return fail("수정 확인 값 형식이 올바르지 않습니다. 화면을 새로 열고 다시 해 주세요.");
  return v;
}

/** 선택 날짜(YYYY-MM-DD): 미전달·null·빈 문자열이면 null, 형식·달력 오류는 400 거절 */
export function ymdOpt(v: unknown, label: string): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") return fail(`${label} 형식이 올바르지 않습니다.`);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return fail(`${label}은 YYYY-MM-DD 형식이어야 합니다.`);
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== mo || dt.getUTCDate() !== d) {
    return fail(`${label}이 올바른 날짜가 아닙니다.`);
  }
  return v;
}

/** 선택 검색어 목록(최대 12개, 문자열 배열만 허용) */
export function termsOpt(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) return fail("검색어 목록 형식이 올바르지 않습니다.");
  if (v.length > 12) return fail("검색어는 최대 12개까지 지정할 수 있습니다.");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of v) {
    if (typeof item !== "string") return fail("검색어 형식이 올바르지 않습니다.");
    const s = str(item, 60);
    if (s && !seen.has(s)) { seen.add(s); out.push(s); }
  }
  return out;
}

/** ILIKE 패턴 이스케이프 */
export const escLike = (s: string): string => "%" + s.replace(/[\\%_]/g, (m) => "\\" + m) + "%";

/** 센터 내용 지문(동시 수정 보호, DB 컬럼 추가 없이 userStamp 와 동일 방식) */
export async function centerStamp(c: { name: string; sort: number; active: boolean; kind?: string }): Promise<string> {
  return (await sha256(JSON.stringify([c.name, Number(c.sort), c.active === true, c.kind ?? "current"]))).slice(0, 24);
}

/** 학교 내용 지문(동시 수정 보호) */
export async function schoolStamp(s: { center_id: number | null; name: string; level: string; sort: number; active: boolean }): Promise<string> {
  return (await sha256(JSON.stringify([s.center_id == null ? null : Number(s.center_id), s.name, s.level, Number(s.sort), s.active === true]))).slice(0, 24);
}

/** 강사 내용 지문(동시 수정 보호) */
export async function staffStamp(s: {
  name: string; email: string | null; phone: string; subjects: unknown; memo: string; active: boolean; center_id: number | null; title?: string;
}): Promise<string> {
  const subs = Array.isArray(s.subjects) ? s.subjects.map(String) : [];
  return (await sha256(JSON.stringify([
    s.name, s.email ?? null, s.phone ?? "", subs, s.memo ?? "", s.active === true, s.center_id == null ? null : Number(s.center_id), s.title ?? "",
  ]))).slice(0, 24);
}
