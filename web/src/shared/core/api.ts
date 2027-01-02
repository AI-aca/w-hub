// 서버 함수 호출. 토큰은 이 브라우저에만 보관한다.
import { currentWs } from "./ws";
import { timeoutSignal } from "../ui/ui";
import { begin, done, fail, isReadAction } from "../ui/net";
import type { Left } from "../ui/net_lost";
import { pressBack, pressSent } from "../ui/leave_wait";
import type { MeResp } from "./types";
const API_URL = import.meta.env.VITE_API_URL;
const PUB_KEY = import.meta.env.VITE_SUPABASE_KEY ?? "";
const TOKEN_KEY = "whub_token";

export class ApiError extends Error {
  /** sent = 거절이지만 앞서 답을 못 받은 저장이 들어간 것은 서버가 확인함(서버 lib/resend.ts sameAsSent 의 sent_changed) */
  constructor(message: string, public code: string, public status: number, public sent = false) { super(message); }
}

/** 로그인이 바뀔 때(로그인·로그아웃·만료) 알림을 받을 곳 — 앞 사람 화면에 남은 보낼 값을 비우게(예: 모의고사 입력 보관) */
const tokenListeners = new Set<() => void>();
const tokenChanged = () => { for (const f of tokenListeners) f(); };
/** 이 탭의 화면을 연 로그인 값(main.ts 가 적음). 저장된 값은 한 브라우저의 탭이 모두 같이 쓰므로, 다른 탭에서 로그인이 바뀌면 달라진다(틀377). 비면 보지 않는다(로그인 화면 · 학생 링크 · 응시 화면)
 *  good = 그 뒤 같은 분의 것으로 확인한 저장된 값(같은 분이 다시 로그인하면 바뀐다) */
let mine = "", good = "";
const stored = (): string => { try { return localStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; } };
const store = (t: string): void => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* 저장 불가 브라우저 */ } };
export const token = {
  /** 이 탭의 로그인. 같은 분이 다시 로그인해도 그대로라, 쓰던 칸에 적어 둔 것(cell_queue.ts stamp 등)과 계속 맞는다 */
  get(): string { return mine || stored(); },
  set(t: string): void { ended.blocked = ""; const old = token.get(); mine = ""; store(t); if (old !== t) tokenChanged(); },
  clear(): void { const old = token.get(); mine = ""; try { localStorage.removeItem(TOKEN_KEY); } catch { /* 무시 */ } if (old) tokenChanged(); },
  onChange(f: () => void): void { tokenListeners.add(f); },
  /** 이 로그인 값으로 화면을 열었다 */
  own(t: string): void { mine = good = t; },
  /** 화면을 연 뒤 다른 탭에서 로그인이 바뀌었는가(로그아웃도) */
  moved(): boolean { return !!mine && stored() !== good; },
  /** 화면을 연 뒤 다른 탭에서 로그아웃했는가 */
  out(): boolean { return !!mine && !stored(); },
  /** 화면을 둔 채 다시 로그인한 값(누구인지는 askUser 로 본다) */
  again(t: string): void { store(t); },
};

type Handler = () => void;
let onExpired: Handler = () => {};
export const setExpiredHandler = (h: Handler) => { onExpired = h; };
/** 마지막 로그인 끝남(401 no_session)의 까닭: blocked = 차단된 계정의 이메일(만료면 빈 글, 새로 로그인하면 token.set 이 비움) — 화면이 만료와 차단을 갈라 알리게 */
export const ended = { blocked: "" };
/** 서버가 403(권한 없음)을 줄 때 — 그사이 원장님이 권한을 바꿨을 수 있어 내 권한을 다시 읽게(shell/permwatch.ts) */
let onForbidden: Handler = () => {};
export const setForbiddenHandler = (h: Handler) => { onForbidden = h; };

/** 다른 탭에서 로그인이 바뀐 뒤: 이 화면을 연 분과 같은 분인가(main.ts 가 가르고, 다른 분이면 화면을 새로 연다) */
let sameUser: (me: MeResp) => boolean = () => true;
export const setSameUser = (f: (me: MeResp) => boolean) => { sameUser = f; };
let asked: { tk: string; p: Promise<boolean> } | null = null;
/** 바뀐 로그인 값이 누구 것인지 서버에 한 번만 묻는다 */
export function askUser(): Promise<boolean> {
  const tk = stored();
  if (asked?.tk !== tk) {
    const p = call<MeResp>("me", {}, new AbortController()).then((me) => sameUser(me));
    asked = { tk, p };
    p.catch(() => { if (asked?.p === p) asked = null; }); // 못 물었으면 다음 부름이 다시 묻는다
  }
  return asked.p;
}
/** 로그인한 사람과 상관없는 부름(묻는 부름 자신 포함) */
const ANYONE = new Set(["me", "config", "login", "brandGet"]);
/** 다른 분의 로그인 값으로는 보내지 않는다(앞 분 화면에서 누른 저장이 뒤 분 이름으로 들어갔다). 같은 분이 다시 로그인한 것이면 그 값으로 이어 쓴다 */
async function sureUser(): Promise<void> {
  const tk = stored();
  if (!tk) { onExpired(); throw new ApiError("다른 탭에서 로그아웃해, 이 화면에서는 저장하거나 불러오지 않습니다.", "other_user", 0); }
  let ok: boolean;
  try { ok = await askUser(); } catch (e) { if (e instanceof ApiError && e.status === 401) onExpired(); throw e; }
  if (!ok) throw new ApiError("다른 탭에서 다른 계정으로 로그인해, 이 화면에서는 저장하거나 불러오지 않습니다.", "other_user", 0);
  good = tk;
}

/** 응답을 기다리는 같은 요청(같은 동작·같은 내용·같은 작업공간) — 두 번 눌러도, 화면이 같은 것을 두 번 불러도 서버에는 한 번만 간다(docs/화면_기준.md 4-10).
 *  합쳐진 호출자들은 같은 응답 객체를 함께 받는다: 받은 응답을 제자리에서 바꾸지(정렬·뒤집기·칸 지우기) 말고 복사해서 바꾼다(#161 검수 낮음 5)
 *  저장이 하나라도 끝난 뒤에 부른 읽기는 그 전에 시작한 같은 읽기에 합치지 않는다 — 저장 전에 시작한 읽기의 답은 그 저장을 담지 못한다
 *  (예: 1지망·2지망을 잇달아 고르면 2지망 저장 뒤의 다시 읽기가 1지망 뒤에 시작한 읽기에 합쳐져 2지망이 빠진 판단을 받았다 — CI 4ac2f2d weekly_c 흔들림) */
const inFlight = new Map<string, { p: Promise<unknown>; gen: number }>();
/** 합치지 않는 요청: 파일을 올릴 자리를 묻는 것(admUploadUrl · admExUploadUrl · admMatUploadUrl · bankMediaUploadUrl …).
 *  파일마다 새 자리를 받아야 하는데 보내는 내용은 크기뿐이라, 크기가 똑같은 두 파일을 함께 올리면 한 자리를 나눠 받아 한 파일이 저장되지 않는다(틀118) */
const EACH = /UploadUrl$/;
/** 끝난 저장(읽기 아닌 동작) 수 — 성공·실패 모두(실패해도 서버에서 일부 바뀌었을 수 있음) */
let savesDone = 0;
/** 끝난 저장 수 — 받아 둔 목록이 그 뒤로 낡았는지 보는 데 쓴다(shell/fresh.ts) */
export const saveCount = (): number => savesDone;

export function api<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  let key = "";
  // 작업공간을 적어 보낸 것과 저절로 붙는 것은 같은 요청이다 — 다르게 보면 한 화면이 같은 목록을 두 번 받는다(틀116)
  const { ws = currentWs(), ...rest } = body;
  try { if (!EACH.test(action)) key = JSON.stringify([action, ws, rest]); } catch { /* 글로 못 바꾸는 값(파일 등)은 합치지 않는다 */ }
  const same = key ? inFlight.get(key) : undefined;
  // '저장이 끝난 뒤에는 합치지 않음'은 읽기에만 — 같은 내용의 저장 둘은 그사이 다른 저장이 끝났어도 합친다(#161 세 번째 확인 검수 L5: 입력 칸 Enter 처럼 누름으로 잡히지 않는 저장이 두 번 나가지 않게)
  if (same && (same.gen === savesDone || !isReadAction(action))) {
    // 함께 쓰는 답에는 먼저 보낸 쪽의 누름만 적혀 있다(net.ts done). 이번에도 누름에서 이어졌으면 그 답 뒤에 이 누름을 되살린다 — 떠나지 않았는데 묻지 않거나, 떠났는데 확인 창이 뜨지 않게(할 일 142번)
    const mine = pressSent(), p = same.p as Promise<T>;
    return mine ? p.then((v) => { pressBack(mine); return v; }, (e: unknown) => { pressBack(mine); throw e; }) : p;
  }
  const p = send<T>(action, body, key);
  // 저장이면 끝날 때 센다 — 부른 쪽의 await 뒤 코드(다시 읽기)보다 먼저 돌도록 여기서 먼저 붙인다
  if (!isReadAction(action)) { const n = () => { savesDone++; }; void p.then(n, n); }
  if (key) {
    const e = { p: p as Promise<unknown>, gen: savesDone };
    inFlight.set(key, e);
    const off = () => { if (inFlight.get(key) === e) inFlight.delete(key); };
    void p.then(off, off);
  }
  return p;
}

async function send<T>(action: string, body: Record<string, unknown>, key: string): Promise<T> {
  // 그만두기([그만두기], net.ts) 또는 60초 시간 넘김으로 끊는다
  const stop = new AbortController();
  const net = begin(() => stop.abort(), action, false, key), at = performance.now();
  try {
    const r = await call<T>(action, body, stop);
    done(net, notSaved(r as Record<string, unknown>), lookedUp(r as Record<string, unknown>), { id: key, at, left: (r ?? {}) as Left });
    return r;
  } catch (e) {
    fail(net, e instanceof Error ? e.message : String(e), e instanceof ApiError ? e.code : "", e instanceof ApiError ? e.status : 0, e instanceof ApiError && e.sent);
    throw e;
  }
}

/** 앞서 답을 못 받은 저장이 어떻게 됐는지까지 아는 답인가: 저장했거나, 앞 것을 찾아본 뒤 같은 학생인지 되물음(학생 등록의 same — 서버는 앞 열쇠를 먼저 찾는다), 또는 쓰지 않고 되물음(need_ack — 서버는 앞 것이 들어갔는지 본 뒤에 묻는다) */
const lookedUp = (d: Record<string, unknown> | null | undefined): boolean => !notSaved(d) || d?.need_ack === true || Array.isArray(d?.results) && d.results.length > 0 && d.results.every((x: { result?: string }) => x.result === "same");
/** 200 이지만 "저장하지 않음"인 답(#161 확인 검수 N2) — 여기 한 곳에서 판정한다. 서버 동작 전부의 return 칸에서 뽑음(2026-12-15):
 *  · conflict(참 또는 내용) — 그사이 다른 분이 고쳐 저장하지 않음(33곳 + 자소서 저장의 ok:false·conflict 2곳)
 *  · ok: false(오류 글 없이) — 받지 않음(로그인 대기·막힘, 자소서 제출 조건)
 *  · taking(1 이상) — 학생이 풀고 있는 시험지라 저장하지 않고 다시 물음(문제은행 — areas/diag/bank/taking.ts)
 *  · too_big — 백업이 커서 만들지 않음 · disabled — 기능이 꺼져 하지 않음
 *  · errors(비지 않음)인데 쓴 수(added·saved·changed·created·updated)가 하나도 없음 — 틀린 줄이 있어 아무것도 넣지 않음(일일보고 붙여넣기 dailyEntryPaste 의 added 0 + errors, #161 두 번째 확인 검수 낮음 2).
 *    서버 전체의 ok:true 응답 가운데 '하나도 쓰지 않음'을 수(added·saved·updated·count·changed 0 류)와 errors·skipped 로 다시 훑음(2026-12-16):
 *    added 0 + errors 는 위 한 곳. mockImportCheck 의 errors 는 읽기(미리보기)라 여기 오지 않음. saved 0(예상질문 고친 것 없음)·changed 0(바꿀 칸 없음)·created false(이미 있음)는
 *    값이 이미 원하는 대로라 저장으로 봄. skipped(합격 사례 추출)·advice failed/skipped(진단 뒤 조언)는 본 저장은 됐고 일부만 빠진 것이라 저장으로 보고 화면이 따로 알림.
 *  · results(줄마다 답 — 학생 등록 studentBulkSave)가 모두 failed · same(같은 학생이라 물음) · no_name — 등록한 줄이 없음(2027-01-01)
 *  · need_ack — 확인할 것이 남아 확정하지 않음(AI 검수 [확정 저장] anaAiConfirm 하나, 2027-01-01)
 *  저장한 것으로 보는 것(값이 이미 원하는 대로 있음): same · unchanged · changed: false · exists(같은 client_key 의 앞 요청이 이미 만듦) · again · removed */
const WROTE = ["added", "saved", "changed", "created", "updated"] as const;
export function notSaved(d: Record<string, unknown> | null | undefined): boolean {
  if (!d || typeof d !== "object") return false;
  if (d.ok === false || (d.conflict != null && d.conflict !== false) || d.too_big === true || d.disabled === true || d.need_ack === true || Number(d.taking) > 0) return true;
  if (Array.isArray(d.results) && d.results.length > 0 && d.results.every((x: { result?: string }) => x.result === "failed" || x.result === "same" || x.result === "no_name")) return true;
  const wrote = WROTE.some((k) => (typeof d[k] === "number" && (d[k] as number) > 0) || d[k] === true);
  return Array.isArray(d.errors) && d.errors.length > 0 && !wrote;
}

async function call<T>(action: string, body: Record<string, unknown>, stop: AbortController): Promise<T> {
  while (token.moved() && !ANYONE.has(action)) await sureUser();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (PUB_KEY) { headers.apikey = PUB_KEY; headers.Authorization = "Bearer " + PUB_KEY; }
  let res: Response;
  // 응답이 오지 않으면 60초 뒤 끊고 알린다(그렇지 않으면 대화상자가 아무 알림 없이 열린 채 남는다). 어느 브라우저에서도 같게(ui.ts timeoutSignal)
  const limit = timeoutSignal(60_000);
  limit.signal.addEventListener("abort", () => stop.abort());
  try {
    res = await fetch(API_URL, { method: "POST", headers, signal: stop.signal, body: JSON.stringify({ ...body, action, token: stored(), ...(currentWs() && !("ws" in body) ? { ws: currentWs() } : {}) }) });
  } catch {
    limit.clear();
    // 시간 초과여도 서버에는 저장됐을 수 있다: 다시 눌러 두 개가 생기지 않게 새로 고침해 확인하라고 알린다
    if (stop.signal.aborted && !limit.fired()) throw new ApiError("기다리기를 그만두었습니다.", "cancel", 0);
    if (limit.fired()) throw new ApiError("서버가 60초 동안 응답하지 않았습니다. 저장됐을 수 있으니 새로 고침해 확인한 뒤 다시 해 주세요.", "timeout", 0);
    throw new ApiError("서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.", "network", 0);
  }
  // 몸 읽기도 같은 60초 안에서(#161 확인 검수 N5): 머리만 오고 몸이 멈추면 끊고 '시간 넘김'(저장됐는지 모름 → [다시 불러오기])
  let data: Record<string, unknown> = {};
  let text = "";
  try { text = await res.text(); } catch {
    if (stop.signal.aborted && !limit.fired()) { limit.clear(); throw new ApiError("기다리기를 그만두었습니다.", "cancel", 0); }
    if (limit.fired()) throw new ApiError("서버가 60초 동안 응답을 끝내지 않았습니다. 저장됐을 수 있으니 새로 고침해 확인한 뒤 다시 해 주세요.", "timeout", 0);
    // 몸을 받는 중 연결이 끊김 등: 빈 몸(읽기는 됐고 글자 없음)과 다르다 — 200 이어도 성공으로 넘기지 않는다(저장됐는지 모름).
    //   실패 응답(4xx·5xx)이면 '저장됐을 수 있음'이 아니므로 던지지 않고 빈 몸으로 아래 오류 처리에 넘긴다(401 이면 로그아웃 길 — PR #195 검수 3)
    if (!res.ok) text = "";
    else throw new ApiError("서버 응답을 끝까지 받지 못했습니다. 저장됐을 수 있으니 새로 고침해 확인한 뒤 다시 해 주세요.", "bad_body", res.status);
  } finally {
    limit.clear();
  }
  // 빈 몸은 예전처럼 빈 값(서버 handler.ts 의 out(200, 결과) 는 결과가 없으면 빈 몸을 보낸다 — 그 동작은 그대로).
  // 몸이 있는데 JSON 이 아니면(중간 장치의 HTML 오류 쪽 등) 200 이어도 성공으로 넘기지 않는다: 저장이 된 듯 보이고 쓴 글이 지워질 수 있음(항목 117)
  if (text.trim()) {
    try { data = JSON.parse(text); } catch {
      if (res.ok) throw new ApiError("서버 응답을 읽지 못했습니다. 저장됐을 수 있으니 새로 고침해 확인한 뒤 다시 해 주세요.", "bad_body", res.status);
    }
    if (data === null || typeof data !== "object") {
      if (res.ok) throw new ApiError("서버 응답을 읽지 못했습니다. 저장됐을 수 있으니 새로 고침해 확인한 뒤 다시 해 주세요.", "bad_body", res.status);
      data = {};
    }
  }
  if (!res.ok || data.ok === false && data.error) {
    // 401 인데 몸을 못 읽었으면 세션 만료로 본다(서버의 401 은 로그인 확인 google_invalid 와 세션 no_session 둘뿐 — lib/auth.ts)
    const code = String(data.code ?? (res.status === 401 && action !== "login" ? "no_session" : ""));
    const err = new ApiError(String(data.error ?? `요청에 실패했습니다 (${res.status})`), code, res.status, data.sent_changed === true);
    if (res.status === 401 && err.code === "no_session") { ended.blocked = String(data.blocked ?? ""); if (action !== "me") onExpired(); }
    if (res.status === 403 && action !== "me") onForbidden();
    throw err;
  }
  return data as T;
}

/** 파일을 서버가 만든 짧은 올리기 주소(비공개 저장소)로 바로 올린다(입시 생기부 PDF 18MB — 서버 함수는 1MB 까지라 거치지 않음). 느린 줄을 생각해 5분까지 기다린다 */
export async function putFile(url: string, file: File): Promise<void> {
  const limit = timeoutSignal(300_000);
  let res: Response;
  try {
    res = await fetch(url, { method: "PUT", signal: limit.signal, headers: { "content-type": file.type || "application/pdf", "x-upsert": "false" }, body: file });
  } catch {
    if (limit.fired()) throw new ApiError("파일을 5분 동안 다 올리지 못했습니다. 인터넷 연결을 확인하고 다시 올려 주세요.", "timeout", 0);
    throw new ApiError("파일을 올리지 못했습니다. 인터넷 연결을 확인해 주세요.", "network", 0);
  } finally {
    limit.clear();
  }
  if (res.ok) { await res.body?.cancel(); return; }
  const text = await res.text().catch(() => "");
  if (dupUpload(res.status, text)) throw new ApiError("이미 올라간 파일입니다.", "exists", res.status);
  throw new ApiError(`파일을 올리지 못했습니다(${res.status}). 다시 올려 주세요.`, "upload", res.status);
}

/** 같은 경로에 이미 파일이 있어 저장소가 거절한 것(덮어쓰기 끔). Supabase Storage 는 HTTP 409 또는 HTTP 400 + 본문 statusCode "409"·"Duplicate" 로 준다 */
export function dupUpload(status: number, body: string): boolean {
  if (status === 409) return true;
  return status === 400 && /"statusCode"\s*:\s*"?409\b|\bDuplicate\b|already exists/i.test(body.slice(0, 2000));
}
/** putFile 이 '이미 올라간 파일'로 거절했는지 */
export const isDupUpload = (e: unknown): boolean => e instanceof ApiError && e.code === "exists";

/** 서버가 만든 짧은 보기 주소(비공개 저장소)에서 파일을 미리 받아 둔다(응시 화면 듣기 미리 받기). 1분까지 기다리고, 못 받으면 오류 */
export async function getFile(url: string): Promise<Blob> {
  const limit = timeoutSignal(60_000);
  try {
    const res = await fetch(url, { signal: limit.signal });
    if (!res.ok) { await res.body?.cancel(); throw new ApiError(`파일을 받지 못했습니다(${res.status}).`, "download", res.status); }
    return await res.blob();
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(limit.fired() ? "파일을 1분 동안 다 받지 못했습니다." : "파일을 받지 못했습니다. 인터넷 연결을 확인해 주세요.", limit.fired() ? "timeout" : "network", 0);
  } finally {
    limit.clear();
  }
}
