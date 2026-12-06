// 예상 못 한 오류(500)를 서버 기록(Supabase 함수 로그)에 남기는 모양. handler.ts 가 쓴다.
// 남기는 것: 어디서(action·config) · 오류 종류(name) · 오류 번호(code) · DB 표·제약·칸 이름(값 아님) · 스택의 위치 줄(파일:줄:칸만).
// 남기지 않는 것: 오류 글(message)·detail·hint·함수 이름 — DB 오류 글에는 칸 값(학생 이름 등)이 들어갈 수 있다.
// 옮기기 도구의 '값은 떼고 상태 코드·표·제약 이름만'(문서 51 H-1)과 같은 방식.

export interface ErrInfo {
  where: string;
  kind: string;
  code: string;
  table: string;
  constraint: string;
  column: string;
  at: string[];
}

const name = (v: unknown): string => (typeof v === "string" && /^[A-Za-z0-9_.$-]{1,80}$/.test(v) ? v : "");

/** 스택에서 위치(파일:줄:칸)만. 'at …' 줄이 아닌 줄(첫 줄 = 오류 글)은 버리고, 파일은 마지막 두 마디만. */
export function stackAt(stack: unknown, max = 6): string[] {
  if (typeof stack !== "string") return [];
  const out: string[] = [];
  for (const line of stack.split("\n")) {
    if (!/^\s*at\s/.test(line)) continue;
    const m = line.match(/([^\s()]+):(\d+):(\d+)\)?\s*$/);
    if (!m) continue;
    const file = m[1].split(/[\\/]/).filter(Boolean).slice(-2).join("/");
    out.push(`${file}:${m[2]}:${m[3]}`);
    if (out.length >= max) break;
  }
  return out;
}

export function errInfo(where: string, e: unknown): ErrInfo {
  const o = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
  return {
    where: name(where) || "?",
    kind: e instanceof Error ? name(e.name) || "Error" : typeof e,
    code: name(o.code),
    table: name(o.table_name),
    constraint: name(o.constraint_name),
    column: name(o.column_name),
    at: stackAt(o.stack),
  };
}

export function errLog(where: string, e: unknown): void {
  console.error("api 오류", JSON.stringify(errInfo(where, e)));
}
