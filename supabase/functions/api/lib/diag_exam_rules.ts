// 온라인 진단 응시 격리 순수 규칙(8-B, 설계 Dg8 4-3 · 2-2·2-3). DB·네트워크·시계에 닿지 않는다 — 지금 시각(now)과 무작위 바이트는 받아서 쓴다.
//   응시 액션(lib/diag_exam.ts · areas/diag/exam.ts, 뒤 PR)이 이 판정만 부르고, 표(assess.diag_sessions · attempts)에 쓰는 일은 그쪽이 한다.
//   ① 1회용 입장 코드: 8자리, 헷갈리는 글자(O·0·I·1) 뺀 32글자. DB 에는 sha256 만.  ② 응시 세션 토큰: 24자(144비트), sha256 만.
//   ③ 오입력 5회면 그 코드 폐기(코드별) · 같은 곳(IP 등)에서 잇단 오입력도 5회면 잠시 막음(선생님 로그인 실패 칸과 따로).
//   ④ 시간: 서버 시각 기준. 제한 시간을 넘겨도 제출은 받고 초과(is_overtime)로 적는다(원장님 결정 Q-05).
//   ⑤ 듣기: 묶음마다 최대 재생 횟수(원본 기본 1) — 서버 기록으로 센다. 응시 화면을 새로 열면(이어하기 · 새로 고침) 비운다(Q-06, 원장님 결정 12-28).
//   ⑥ 제출 뒤에는 같은 세션·코드로 다시 들어오지 못한다.  ⑦ 학생에게 가는 응답에서 정답·모범답안·배점·점수·코멘트 칸을 깊이 지운다.
import { sha256 } from "./util.ts";

// ── ① ② 코드·토큰 ──────────────────────────────────────────────
/** 입장 코드 글자(32개 — O·0·I·1 뺌). 256 이 32 의 배수라 바이트 & 31 이 고르게 뽑힌다 */
export const ENTRY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ENTRY_LEN = 8;
export const SESSION_TOKEN_LEN = 24;
const SESSION_RE = /^[A-Za-z0-9_-]{24}$/;
type Rand = (n: number) => Uint8Array;
const cryptoRand: Rand = (n) => crypto.getRandomValues(new Uint8Array(n));

/** 새 1회용 입장 코드(8자리). rand 는 시험에서만 바꾼다 */
export function newEntryCode(rand: Rand = cryptoRand): string {
  const b = rand(ENTRY_LEN);
  if (b.length !== ENTRY_LEN) throw new Error("rand length");
  return Array.from(b, (x) => ENTRY_ALPHABET[x & 31]).join("");
}

/** 학생이 친 글자 → 코드(전각·소문자·띄어쓰기·하이픈 허용). 꼴이 틀리면 null(헷갈리는 글자 O·0·I·1 이 들어 있어도 null — 고쳐 맞히지 않는다) */
export function normalizeEntryCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 64) return null;
  const s = input.normalize("NFKC").toUpperCase().replace(/[\s\-_.]/g, "");
  if (s.length !== ENTRY_LEN) return null;
  for (const c of s) if (!ENTRY_ALPHABET.includes(c)) return null;
  return s;
}

/** 입장 코드 지문(DB 에 넣는 값). 꼴이 틀리면 null — DB 를 찾지 않고 오입력으로 센다 */
export async function entryCodeHash(input: unknown): Promise<string | null> {
  const c = normalizeEntryCode(input);
  return c ? await sha256(`diag-entry:${c}`) : null;
}

/** 새 응시 세션 토큰(24자, 18바이트 = 144비트, base64url) */
export function newSessionToken(rand: Rand = cryptoRand): string {
  const b = rand(18);
  if (b.length !== 18) throw new Error("rand length");
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_");
}

/** 시작의 답을 잃고 같은 브라우저가 다시 보낼 때 같은 세션으로 이어지게: 화면의 열쇠(start_key) + 그 입장 코드로 정해지는 세션 토큰.
 *  코드가 다르면(다른 응시 · 이어하기 코드) 다른 토큰이고, 열쇠를 모르는 다른 기기는 만들 수 없다. 열쇠가 없거나 꼴이 틀리면 null(늘 새 토큰) */
export async function startToken(codeHash: string, key: unknown): Promise<string | null> {
  if (typeof key !== "string" || !/^[A-Za-z0-9_-]{20,64}$/.test(key)) return null;
  const h = await sha256(`diag-start:${codeHash}:${key}`);
  return newSessionToken((n) => Uint8Array.from({ length: n }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16)));
}

/** 세션 토큰 지문. 꼴이 틀리면 null */
export async function sessionTokenHash(input: unknown): Promise<string | null> {
  return typeof input === "string" && SESSION_RE.test(input) ? await sha256(`diag-session:${input}`) : null;
}

// ── ③ 오입력 ──────────────────────────────────────────────────
export const MAX_ENTRY_FAILS = 5;
/** 같은 곳(IP 등) 잇단 오입력을 세는 시간(이 시간이 지나면 0부터). 설계에 숫자가 없어 정한 값 — 총괄 확인 대상 */
export const FAIL_WINDOW_MIN = 15;

export interface FailCount { count: number; since: Date | null }
/** 오입력 한 번 더. windowMin 이 null 이면 끝없이 센다(코드별 — 코드는 폐기되면 끝). blocked = 이번으로 상한에 닿음 */
export function addFail(prev: FailCount | null, now: Date, windowMin: number | null = FAIL_WINDOW_MIN, max = MAX_ENTRY_FAILS): FailCount & { blocked: boolean } {
  const fresh = !prev || !prev.since || (windowMin != null && now.getTime() - prev.since.getTime() >= windowMin * 60_000);
  const count = fresh ? 1 : Math.max(0, prev!.count) + 1;
  return { count, since: fresh ? now : prev!.since, blocked: count >= max };
}

/** 같은 곳이 지금 막혀 있는지(창 안에서 상한 이상) */
export function failBlocked(f: FailCount | null, now: Date, windowMin: number | null = FAIL_WINDOW_MIN, max = MAX_ENTRY_FAILS): boolean {
  if (!f || !f.since || f.count < max) return false;
  return windowMin == null || now.getTime() - f.since.getTime() < windowMin * 60_000;
}

// ── 입장 · 시작 · 다시 들어오기 판정 ─────────────────────────────
/** diag_sessions 한 줄의 상태: open(코드 발급됨) · active(시작함, 코드 소진) · locked(제출함) · revoked(폐기 — 오입력 5회·선생님) */
export type SessionStatus = "open" | "active" | "locked" | "revoked";
export interface SessionRow { status: SessionStatus; fails: number; code_expires_at: Date | null; attempt_status?: string | null; submitted_at?: Date | null }
export type Deny = "none" | "expired" | "used" | "revoked" | "submitted" | "blocked";
export type Verdict = { ok: true } | { ok: false; why: Deny };

/** 학생에게 보이는 말(어떤 까닭인지 자세히 알리지 않는다 — 대입하는 사람에게 힌트가 되지 않게. 제출만 따로) */
export const ENTRY_FAIL = "입장 코드를 확인할 수 없습니다. 선생님께 새 코드를 받아 주세요.";
export const SUBMITTED_MSG = "이미 제출한 시험입니다. 다시 들어갈 수 없습니다.";
export const denyMessage = (why: Deny): string => (why === "submitted" ? SUBMITTED_MSG : ENTRY_FAIL);

const submitted = (r: SessionRow) => r.status === "locked" || r.submitted_at != null || r.attempt_status === "submitted";

/** 입장 코드로 들어오기(diagEnter · diagStart): 코드가 open 이고 만료 전이고 오입력 상한 아래일 때만 */
export function entryVerdict(r: SessionRow | null, now: Date): Verdict {
  if (!r) return { ok: false, why: "none" };
  if (submitted(r)) return { ok: false, why: "submitted" };
  if (r.status === "revoked" || r.fails >= MAX_ENTRY_FAILS) return { ok: false, why: "revoked" };
  if (r.status !== "open") return { ok: false, why: "used" };
  if (!r.code_expires_at || r.code_expires_at.getTime() <= now.getTime()) return { ok: false, why: "expired" };
  return { ok: true };
}

/** 세션 토큰으로 계속하기(diagLoad · diagSave · diagAudioPlay · diagSubmit): active 이고 제출 전일 때만. 제출 뒤 다시 들어오기는 여기서 막힌다 */
export function sessionVerdict(r: SessionRow | null): Verdict {
  if (!r) return { ok: false, why: "none" };
  if (submitted(r)) return { ok: false, why: "submitted" };
  if (r.status === "revoked") return { ok: false, why: "revoked" };
  if (r.status !== "active") return { ok: false, why: "none" };
  return { ok: true };
}

/** 코드가 맞았지만 확인(미리 적은 이름·학년)이 틀린 때 등 코드별 오입력: 상한이면 폐기 */
export function codeFail(r: SessionRow): { fails: number; status: SessionStatus } {
  const fails = Math.max(0, r.fails) + 1;
  return { fails, status: fails >= MAX_ENTRY_FAILS && r.status === "open" ? "revoked" : r.status };
}

/** 코드 유효 시간(시간). 기본 2시간, 15분~72시간 사이로 자름 */
export const DEFAULT_CODE_HOURS = 2;
export function codeExpiresAt(now: Date, hours: unknown = DEFAULT_CODE_HOURS): Date {
  const h = typeof hours === "number" && Number.isFinite(hours) ? hours : DEFAULT_CODE_HOURS;
  return new Date(now.getTime() + Math.min(72, Math.max(0.25, h)) * 3_600_000);
}

// ── ④ 시간 ────────────────────────────────────────────────────
/** 제한 시간(분) 정리: 양의 정수(1~600)만, 아니면 null(제한 없음) */
export function timeLimitMin(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 600 ? n : null;
}

export interface Clock { deadline: Date | null; remaining_sec: number | null; overtime: boolean; overtime_sec: number }
/** 서버 시각으로 남은 시간·초과. submitted_at 이 있으면 그 때를 기준으로(제출 뒤 시각이 흘러도 바뀌지 않음) */
export function examClock(started_at: Date, limitMin: number | null, now: Date, submitted_at: Date | null = null): Clock {
  if (limitMin == null) return { deadline: null, remaining_sec: null, overtime: false, overtime_sec: 0 };
  const deadline = new Date(started_at.getTime() + limitMin * 60_000);
  const at = (submitted_at ?? now).getTime(), diff = Math.floor((deadline.getTime() - at) / 1000);
  return { deadline, remaining_sec: Math.max(0, diff), overtime: diff < 0, overtime_sec: Math.max(0, -diff) };
}

/** 제출 때 is_overtime 에 적을 값(제출은 받는다 — Q-05) */
export const isOvertime = (started_at: Date, limitMin: number | null, submitted_at: Date): boolean =>
  examClock(started_at, limitMin, submitted_at, submitted_at).overtime;

/** 학생이 보낸 시각·남은 시간은 쓰지 않는다 — 요청 본문에서 시간 칸을 빼고 받는다 */
export const CLIENT_TIME_KEYS = ["started_at", "submitted_at", "time_limit_min", "deadline", "remaining_sec", "is_overtime", "now"] as const;

// ── ⑤ 듣기 ────────────────────────────────────────────────────
export const DEFAULT_MAX_PLAYS = 1;
/** 묶음의 최대 재생 횟수 정리: 1~20 정수, 아니면 기본 1(원본 기본) */
export function maxPlays(v: unknown): number {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 20 ? n : DEFAULT_MAX_PLAYS;
}

export type Plays = Record<string, number>;
/** 서버 기록(attempts.audio_plays, {묶음 id: 횟수})에서 이상한 값은 버림 */
export function cleanPlays(plays: unknown): Plays {
  const cur: Plays = {};
  if (plays && typeof plays === "object" && !Array.isArray(plays)) {
    for (const [k, v] of Object.entries(plays)) if (typeof v === "number" && Number.isInteger(v) && v >= 0) cur[k] = v;
  }
  return cur;
}
/** 서버 기록(attempts.audio_plays)에서 한 번 더 듣기: 남았으면 새 기록, 아니면 거절(기록 그대로). 원본 기록은 바꾸지 않는다.
 *  heard = 화면이 소리를 받은 횟수. 서버 기록이 그보다 딱 하나 많으면 앞 누름의 답을 화면이 못 받은 것이라 같은 누름으로 다시 준다(횟수 그대로) */
export function audioPlay(plays: unknown, bundleId: string, max: unknown, heard?: unknown): { ok: boolean; plays: Plays; used: number; left: number } {
  const cur = cleanPlays(plays), m = maxPlays(max), used = cur[bundleId] ?? 0;
  if (used > 0 && heard === used - 1) return { ok: true, plays: cur, used, left: Math.max(0, m - used) };
  if (used >= m) return { ok: false, plays: cur, used, left: 0 };
  const next = { ...cur, [bundleId]: used + 1 };
  return { ok: true, plays: next, used: used + 1, left: m - used - 1 };
}

// ── ⑦ 학생 응답에서 비밀 칸 지우기 ─────────────────────────────────
//   학년(grade)은 학생에게 보이는 칸이라 넣지 않는다(입장 때 등록 학년 목록을 보냄).
/** 학생에게 가면 안 되는 칸(이름을 소문자로, _·-·띄어쓰기 없이 비교). 학생 자기 답은 response(s) 칸으로만 보낸다.
 *  ROOT 낱말이 이름 어디에 들어 있어도 지운다(score_total · maxScore · ai_feedback …). EXACT 는 이름이 그 낱말 그대로일 때만(checkpoint 등 오지움 막기) */
const ROOT = ["answer", "score", "feedback", "comment", "explanation", "solution", "rubric", "keyword", "정답", "모범", "배점", "점수", "코멘트", "해설", "채점"];
const EXACT = new Set(["correct", "iscorrect", "point", "points", "maxpoint", "maxpoints", "weight", "gradestatus", "aigraded", "aifailed", "legacyrow", "legacyref"]);
const keyOf = (k: string) => k.normalize("NFKC").toLowerCase().replace(/[\s_\-]/g, "");
export const isSecretKey = (k: string): boolean => { const n = keyOf(k); return EXACT.has(n) || ROOT.some((r) => n.includes(r)); };

/** 깊이 복사하며 비밀 칸을 지운다(원본은 그대로). 배열·객체 안쪽까지. 함수·심볼 등은 버린다 */
export function stripSecrets<T>(v: T): T {
  const walk = (x: unknown, depth: number): unknown => {
    if (depth > 32) throw new Error("응답이 너무 깊습니다.");
    if (Array.isArray(x)) return x.map((y) => walk(y, depth + 1));
    if (x instanceof Date) return new Date(x.getTime());
    if (x && typeof x === "object") {
      const o: Record<string, unknown> = {};
      for (const [k, y] of Object.entries(x)) if (!isSecretKey(k) && typeof y !== "function" && typeof y !== "symbol") o[k] = walk(y, depth + 1);
      return o;
    }
    return typeof x === "function" || typeof x === "symbol" ? undefined : x;
  };
  return walk(v, 0) as T;
}

/** 남은 비밀 칸 경로(없으면 빈 배열) — 응시 액션 시험이 응답 전체에 부른다 */
export function secretPaths(v: unknown, path = "$"): string[] {
  if (Array.isArray(v)) return v.flatMap((y, i) => secretPaths(y, `${path}[${i}]`));
  if (v && typeof v === "object" && !(v instanceof Date)) {
    return Object.entries(v).flatMap(([k, y]) => (isSecretKey(k) ? [`${path}.${k}`] : secretPaths(y, `${path}.${k}`)));
  }
  return [];
}

/** diagLoad 응답: 시험지 내용(비밀 칸 지움) + 학생 자기 답(response) + 서버 시각 기준 시간 + 듣기 남은 횟수 */
export function examPayload(a: {
  paper: Record<string, unknown>; bundles: Record<string, unknown>[]; questions: Record<string, unknown>[];
  responses: Record<string, string>; clock: Clock; plays: unknown; maxPlaysOf: Record<string, unknown>;
}) {
  const used = cleanPlays(a.plays);
  const audio_left = Object.fromEntries(Object.entries(a.maxPlaysOf).map(([id, m]) => [id, Math.max(0, maxPlays(m) - (used[id] ?? 0))]));
  const responses: Record<string, string> = {};
  for (const [k, v] of Object.entries(a.responses ?? {})) if (typeof v === "string") responses[k] = v;
  return {
    paper: stripSecrets(a.paper), bundles: stripSecrets(a.bundles), questions: stripSecrets(a.questions), responses,
    remaining_sec: a.clock.remaining_sec, overtime: a.clock.overtime, audio_left,
  };
}

/** diagSubmit 응답: 점수·채점 결과 없이 이것만(Q-03·Q-13). not_saved = 시간이 끝난 뒤에 닿아 쓰지 않은 답의 문항 번호(있을 때만 — 화면이 학생에게 알림) */
/** again = 앞서 이미 제출된 것이라 이번에 보낸 답은 쓰지 않았음(화면이 그 사실을 알린다 — 틀245) */
export const submitReply = (submitted_at: Date, not_saved: number[] = [], again = false) => ({ ok: true as const, submitted_at: submitted_at.toISOString(), ...(not_saved.length ? { not_saved } : {}), ...(again ? { again } : {}) });
