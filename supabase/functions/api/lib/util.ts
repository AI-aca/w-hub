// 공용 도구: 오류, 입력 정리, 해시, 토큰
export class Fail extends Error {
  /** extra = 거절 응답에 덧붙일 값(화면이 쉬운 말을 쓰게 — 예: 그날 반 이름). ok·error·code 는 덮지 못함 */
  constructor(message: string, public status = 400, public code = "bad_request", public extra?: Record<string, unknown>) {
    super(message);
  }
}
export const fail = (msg: string, status = 400, code = "bad_request"): never => {
  throw new Fail(msg, status, code);
};

/** 번호 인자 하나 검사(새 [내신] 메뉴 동작이 모두 이것으로 — 검수 Z7mK 낮음-3): 정수(숫자 또는 숫자만 있는 글자)이고 min 이상.
 *  참·거짓·배열·객체·소수·숫자 아닌 글자는 400(Number(false) = 0 · Number([5]) = 5 처럼 번호로 잘못 읽히지 않게).
 *  없어도 되는 인자는 numOpt(null·undefined·'' 이면 null). */
export function numIn(v: unknown, what: string, min = 1): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*-?\d+\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n) || n < min) fail(`${what}이(가) 올바르지 않습니다.`);
  return n;
}
export const numOpt = (v: unknown, what: string, min = 1): number | null => (v == null || v === "" ? null : numIn(v, what, min));

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** UUID 인자 하나 검사(학생·강사 번호): 글자이고 UUID 모양. 아니면 400(DB 가 22P02 로 500 을 내지 않게 — PR #90 검수 중간-1). 소문자로 돌려준다.
 *  없어도 되는 인자는 uuidOpt(null·undefined·'' 이면 null). */
export function uuidIn(v: unknown, what: string): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!UUID_RE.test(s)) fail(`${what}이(가) 올바르지 않습니다.`);
  return s.toLowerCase();
}
export const uuidOpt = (v: unknown, what: string): string | null => (v == null || v === "" ? null : uuidIn(v, what));

/** 숫자 값(점수·만점·커트라인) 모양 검사: 숫자 또는 글자만 Number 로 읽는다. 참·거짓·배열·객체는 msg 로 400(Number(true) = 1 · Number([]) = 0 처럼
 *  숫자로 잘못 읽히지 않게 — PR #90 검수 낮음-3). 범위는 부르는 쪽이 본다(읽은 값이 NaN 이면 그쪽 범위 검사가 거절). */
export function numVal(v: unknown, msg: string): number {
  if (typeof v === "number") return v;
  if (typeof v !== "string" || !v.trim()) fail(msg);
  return Number(v);
}
/** 번호 인자 검사의 오류 글을 옛 글 그대로 두고 싶을 때: numIn 과 같은 규칙(min 이상 정수), 틀리면 msg 로 400 */
export function numMsg(v: unknown, msg: string, min = 1): number {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*-?\d+\s*$/.test(v) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n) || n < min) fail(msg);
  return n;
}

export function str(v: unknown, max: number): string {
  if (v == null) return "";
  // deno-lint-ignore no-control-regex
  return String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
}

/** 낱말 + 은/는: 끝 글자에 받침이 있으면 은(문항 내용은), 없으면 는(비고는). 한글로 끝나지 않으면 은(는) */
export function eun(w: string): string {
  const c = w.charCodeAt(w.length - 1) - 0xac00;
  return w + (c < 0 || c > 11171 ? "은(는)" : c % 28 ? "은" : "는");
}

/** 글자 수: 한글 자모 나뉨(맥 NFD)을 합친 뒤 코드포인트로 센다 — DB length() 와 같은 수(이모지 😀 = 1자, PR #80 검수 R-10) */
export const chars = (s: string): number => [...s].length;

/** str 처럼 정리하되(한글은 NFC 로 합침), 한도를 넘으면 자르지 않고 쉬운 말로 거절한다(알림 없이 잘려 저장되지 않게 — 품질 97 재검수 6-6).
 *  what 은 조사까지 붙여 준다(예: "이름은", "센터 이름은").
 *  old = 지금 DB 에 있는 값: 그 값 그대로면 한도를 넘어도 받아 준다(예전에 들어간 긴 값 때문에 막기·끄기 같은 다른 칸 고치기가 막히지 않게 — 검수 R-4). */
export function strIn(v: unknown, max: number, what: string, old?: string | null): string {
  const s = str(v, Infinity).normalize("NFC");
  if (old != null && (s === old || s === String(old).normalize("NFC").trim())) return old;
  const n = chars(s);
  if (n > max) fail(`${what} ${max.toLocaleString()}자까지입니다(지금 ${n.toLocaleString()}자). 줄여서 다시 저장해 주세요.`);
  return s;
}

export function email(v: unknown): string {
  const e = strIn(v, 200, "이메일은").toLowerCase(); // 200자를 넘으면 잘라서 다른 주소로 저장하지 않고 거절(검수 R-10)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail("이메일 형식이 올바르지 않습니다.");
  return e;
}

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

