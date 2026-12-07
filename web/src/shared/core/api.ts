// 서버 함수 호출. 토큰은 이 브라우저에만 보관한다.
import { currentWs } from "./ws";
import { timeoutSignal } from "../ui/ui";
const API_URL = import.meta.env.VITE_API_URL;
const PUB_KEY = import.meta.env.VITE_SUPABASE_KEY ?? "";
const TOKEN_KEY = "whub_token";

export class ApiError extends Error {
  constructor(message: string, public code: string, public status: number) { super(message); }
}

/** 로그인이 바뀔 때(로그인·로그아웃·만료) 알림을 받을 곳 — 앞 사람 화면에 남은 보낼 값을 비우게(예: 모의고사 입력 보관) */
const tokenListeners = new Set<() => void>();
const tokenChanged = () => { for (const f of tokenListeners) f(); };
export const token = {
  get(): string { try { return localStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; } },
  set(t: string): void { const old = token.get(); try { localStorage.setItem(TOKEN_KEY, t); } catch { /* 저장 불가 브라우저 */ } if (old !== t) tokenChanged(); },
  clear(): void { const old = token.get(); try { localStorage.removeItem(TOKEN_KEY); } catch { /* 무시 */ } if (old) tokenChanged(); },
  onChange(f: () => void): void { tokenListeners.add(f); },
};

type Handler = () => void;
let onExpired: Handler = () => {};
export const setExpiredHandler = (h: Handler) => { onExpired = h; };

export async function api<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (PUB_KEY) { headers.apikey = PUB_KEY; headers.Authorization = "Bearer " + PUB_KEY; }
  let res: Response;
  // 응답이 오지 않으면 60초 뒤 끊고 알린다(그렇지 않으면 대화상자가 아무 알림 없이 열린 채 남는다). 어느 브라우저에서도 같게(ui.ts timeoutSignal)
  const limit = timeoutSignal(60_000);
  try {
    res = await fetch(API_URL, { method: "POST", headers, signal: limit.signal, body: JSON.stringify({ ...body, action, token: token.get(), ...(currentWs() && !("ws" in body) ? { ws: currentWs() } : {}) }) });
  } catch {
    // 시간 초과여도 서버에는 저장됐을 수 있다: 다시 눌러 두 개가 생기지 않게 새로 고침해 확인하라고 알린다
    if (limit.fired()) throw new ApiError("서버가 60초 동안 응답하지 않았습니다. 저장됐을 수 있으니 새로 고침해 확인한 뒤 다시 해 주세요.", "timeout", 0);
    throw new ApiError("서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.", "network", 0);
  } finally {
    limit.clear();
  }
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* 빈 응답 */ }
  if (!res.ok || data.ok === false && data.error) {
    const err = new ApiError(String(data.error ?? `요청에 실패했습니다 (${res.status})`), String(data.code ?? ""), res.status);
    if (res.status === 401 && err.code === "no_session" && action !== "me") onExpired();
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
  await res.body?.cancel();
  if (!res.ok) throw new ApiError(`파일을 올리지 못했습니다(${res.status}). 다시 올려 주세요.`, "upload", res.status);
}
