// 동시 저장 시험 틀 — 같은 저장 동작(또는 서로 다른 동작 여럿)을 "같은 순간"에 부르고, 여러 번 되풀이하며 결과를 모아 검사한다.
// 두 사람이 같은 순간에 저장할 때 자료가 어긋나는 실수(검수 PR #91·#92 에서 되풀이)를 기계가 매번 잡게 하려는 것.
//
// 쓰는 법(시험 파일 하나에 한 번):
//   import { race, watch } from "./race.ts";
//   const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
// 시험 한 건:
//   await race(["staffSave", "userDelete"], {          ← 이 시험이 동시에 부르는 저장 동작(구조 검사가 이 목록을 tests/server/race_map.json 과 맞춰 본다)
//     rounds: 10,                                      ← 되풀이 횟수(기본 1)
//     setup: async (i) => await 새계정(i),              ← 매 회 시작 전 준비(동시에 돌지 않음). 돌려준 값이 calls·check 에 들어간다
//     calls: [(em) => call({ action: "staffSave", ... }), (em) => call({ action: "userDelete", ... })],
//     statuses: [200, 409],                             ← 매 회 응답 상태 모음(순서 무관). 또는 ok: 1(성공 수)
//     check: async (rs, em, i) => { ... },              ← 매 회 끝난 뒤 불변 조건(남은 줄 수·합계 등) 검사
//   });
// 같은 동작 N 개는 calls: same(3, () => call(...)).
//
// 틀이 늘 막는 것(시험마다 다시 쓰지 않는다):
//   · 응답 5xx(500~599 — 서버 오류·교착 40P01 이 500 으로 나옴) — 한 번이라도 나오면 불합격
//   · 멈춤 — timeoutMs(기본 25초, DB statement_timeout 20초보다 길게) 안에 끝나지 않는 부름
//   · 선언한 동작이 실제로 불리지 않음(watch 가 본 action 이름과 대조) — 목록만 적고 다른 것을 시험하는 일을 막는다
//   · 동작을 하나만 적었는데 그 동작이 한 회에 2번 미만 불림(같은 동작끼리 겹쳐야 동시 시험이다)
//   · watch 를 붙이지 않은 시험 파일
// 동시 출발: 모든 부름을 한 번의 동기 반복문에서 시작한다(같은 이벤트 차례). 서버 DB 연결은 3개(lib/db.ts max: 3)라
//   넷 이상이면 넷째부터는 연결을 기다린다. 처음 여는 연결 때문에 출발이 어긋나지 않게 warm 을 주면 매 회 전에 3번 동시에 불러 연결을 미리 연다.
// 출발 순서: 기본으로 홀수 회는 거꾸로 출발시킨다(flip). 결과 배열은 늘 calls 순서다.
// 흔들림: 경합은 확률이라 "한 번 통과"가 "결함 없음"을 뜻하지 않는다. rounds 를 정할 때 시험 머리 주석에 근거를 적는다.
import { ok as assert } from "node:assert";

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
export interface Res { status: number; json: J }
type Handle = (req: Request) => Promise<Response>;

let watched = false;
let seen: Map<string, number> | null = null;

/** 시험 파일의 handle 을 감싼다: 동시 시험 중 실제로 불린 action 이름과 횟수를 센다(그 밖에는 그대로 넘김). */
export function watch(h: Handle): Handle {
  watched = true;
  return async (req: Request) => {
    if (seen) {
      const s = seen;
      let a = "(형식 오류)";
      try { a = String((await req.clone().json()).action ?? ""); } catch (_) { /* 형식 오류 그대로 센다 */ }
      s.set(a, (s.get(a) ?? 0) + 1);
    }
    return await h(req);
  };
}

/** 같은 부름 n 개 */
export const same = <S>(n: number, f: (s: S, k: number) => Promise<Res>): ((s: S, k: number) => Promise<Res>)[] =>
  Array.from({ length: n }, () => f);

export interface RaceOpts<S> {
  /** 동시에 부를 것들. 매 회 setup 이 돌려준 값과 자기 차례 번호(0부터)를 받는다. */
  calls: ((s: S, k: number) => Promise<Res>)[];
  /** 되풀이 횟수(기본 1) */
  rounds?: number;
  /** 매 회 시작 전 준비(동시 아님) */
  setup?: (round: number) => Promise<S> | S;
  /** 매 회 전에 이것을 3번 동시에 불러 DB 연결을 미리 연다(결과는 보지 않음) */
  warm?: () => Promise<unknown>;
  /** 매 회 응답 상태 모음(순서 무관), 예: [200, 409] */
  statuses?: number[];
  /** 매 회 HTTP 200 수(200 { conflict: true } 포함 — 충돌 여부는 check 에서 본다). 숫자면 정확히, [최소, 최대] 면 범위 */
  ok?: number | [number, number];
  /** 매 회 끝난 뒤 불변 조건 검사 */
  check?: (rs: Res[], s: S, round: number) => Promise<void> | void;
  /** 출발 순서를 홀수 회마다 뒤집기(기본 true) */
  flip?: boolean;
  /** 부름 하나가 이 시간(ms) 안에 끝나지 않으면 멈춤으로 본다(기본 25000) */
  timeoutMs?: number;
}

export interface RaceReport {
  rounds: Res[][];
  /** 마지막 회 응답(calls 순서) — 한 번만 돌릴 때 const [a, b] = (await race(...)).last */
  last: Res[];
  /** 모든 회 합계. ok = 200 이면서 conflict 아님 · conflict = 409 또는 200 { conflict: true }(다른 창이 먼저 바꿔 쓰지 않음) · refused = 409 밖의 4xx. 셋은 겹치지 않는다. */
  count: { ok: number; conflict: number; refused: number };
}

const show = (rs: Res[]) => rs.map((r) => `${r.status}${r.json?.code ? "/" + r.json.code : ""}`).join(", ");

async function within(p: Promise<Res>, ms: number, label: string): Promise<Res> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const stop = new Promise<never>((_, no) => { t = setTimeout(() => no(new Error(`${label}: ${ms}ms 안에 끝나지 않음(멈춤·교착 의심)`)), ms); });
  try { return await Promise.race([p, stop]); } finally { clearTimeout(t); }
}

/** 동시 저장 시험 한 건. 어긋나면 어느 회·어떤 응답이었는지와 함께 던진다. */
export async function race<S = undefined>(actions: string[], o: RaceOpts<S>): Promise<RaceReport> {
  assert(watched, "동시 시험 틀: 시험 파일이 handle 을 watch() 로 감싸지 않았습니다 → const handle = watch((await import(\".../handler.ts\")).handle)");
  assert(actions.length > 0 && o.calls.length >= 2, "동시 시험 틀: 동작 이름 1개 이상, 부름 2개 이상이 필요합니다");
  const name = actions.join("×");
  const n = o.rounds ?? 1, ms = o.timeoutMs ?? 25000;
  const out: RaceReport = { rounds: [], last: [], count: { ok: 0, conflict: 0, refused: 0 } };
  for (let i = 0; i < n; i++) {
    const s = (await o.setup?.(i)) as S;
    if (o.warm) await Promise.all([o.warm(), o.warm(), o.warm()]);
    const order = o.calls.map((_, k) => k);
    if ((o.flip ?? true) && i % 2) order.reverse();
    const mine = new Map<string, number>();
    seen = mine;
    let rs: Res[];
    try {
      const ps: Promise<Res>[] = new Array(o.calls.length);
      for (const k of order) ps[k] = within(o.calls[k](s, k), ms, `${name} ${i + 1}회 ${k + 1}번째`); // 한 반복문 안에서 모두 출발
      rs = await Promise.all(ps);
    } finally { seen = null; }
    const where = `동시 시험 ${name} ${i + 1}/${n}회 [${show(rs)}]`;
    for (const r of rs) assert(r.status < 500, `${where}: 서버 오류 ${r.status}(5xx · 교착 40P01 포함) — ${JSON.stringify(r.json)}`);
    const saw = [...mine].map(([a, c]) => `${a}×${c}`).join(", ") || "없음";
    for (const a of actions) assert(mine.has(a), `${where}: '${a}' 를 선언했지만 이번 회에 불리지 않았습니다(본 것: ${saw})`);
    // 동작 하나만 적었으면 그 동작끼리 겹쳐야 한다: 같은 회에 2번 이상 불려야 한다(race(["foo"], [foo, 읽기]) 로 '있음'을 채우는 일을 막음)
    if (actions.length === 1) assert((mine.get(actions[0]) ?? 0) >= 2, `${where}: '${actions[0]}' 하나만 적었는데 이번 회에 ${mine.get(actions[0]) ?? 0}번만 불렸습니다(같은 동작끼리 2번 이상 겹쳐야 함, 본 것: ${saw})`);
    if (o.statuses) assert(JSON.stringify(rs.map((r) => r.status).sort()) === JSON.stringify([...o.statuses].sort()), `${where}: 상태 기대 [${[...o.statuses].sort()}]`);
    const okN = rs.filter((r) => r.status === 200).length;
    if (o.ok !== undefined) {
      const [lo, hi] = typeof o.ok === "number" ? [o.ok, o.ok] : o.ok;
      assert(okN >= lo && okN <= hi, `${where}: 성공 ${okN}건, 기대 ${lo === hi ? lo : `${lo}~${hi}`}건`);
    }
    if (o.check) {
      try { await o.check(rs, s, i); } catch (e) { throw new Error(`${where}: 불변 조건 실패 — ${e instanceof Error ? e.message : String(e)}`, { cause: e }); }
    }
    out.rounds.push(rs);
    out.last = rs;
    const clash = (r: Res) => r.status === 409 || (r.status === 200 && r.json?.conflict === true);
    out.count.ok += rs.filter((r) => r.status === 200 && !clash(r)).length;
    out.count.conflict += rs.filter(clash).length;
    out.count.refused += rs.filter((r) => r.status >= 400 && r.status < 500 && r.status !== 409).length;
  }
  return out;
}
