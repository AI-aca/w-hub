// 칸 저장 보관(연결 끊김·서버 오류 때 쓴 값을 버리지 않고 다시 보냄) — 모의고사·내신·수업 성적 입력표가 같이 쓴다(4-B 검수 F·확인 검수 1).
//   보관 칸에는 누가(로그인 토큰)·어느 작업공간·어느 시험인지를 묶는다: 로그인이 바뀌면(로그아웃·다른 분 로그인·만료) 또는 작업공간을 바꾸면
//   보내지 않고 비우고 몇 칸을 버렸는지 알린다(앞 사람 값이 뒷사람 이름으로 저장되지 않게). 다른 시험으로 옮겨도 보관한 시험 번호로 마저 보낸다.
//   연결 끊김은 연결될 때까지 5초마다, 서버 오류(5xx)는 3번까지 저절로 다시 보내고, 그래도 안 되면 값을 화면·보관에 그대로 둔 채 멈추고
//   [다시 보내기]를 기다린다(버리지 않고, '저장됨'으로 보이지도 않게 — PR #80 검수 R-3). 보관 중이거나 보내는 중이면 창 닫기 경고.
//   같은 칸은 한 번에 하나씩 보낸다: 앞 저장이 끝난 뒤 다음 저장(5초 다시 보내기 포함). 그사이 더 새 값을 넣었으면 옛 값은 보내지 않고,
//   늦게 실패한 옛 값이 새 값 대신 다시 보관되지 않는다(검수 R-5). 앞 저장이 성공하면 그 값을 새 값의 '고치기 전 값(before)'으로 넘긴다.
//   답만 잃은 저장(서버에는 들어갔을 수 있음) 뒤에 값을 고쳐 다시 보내면, 서버는 내가 앞서 넣은 값을 '다른 분이 바꾼 값'으로 본다 → 답을 잃은 값을 적어 두었다가
//   겹쳤다는 답이 오면 '고치기 전 값'을 그 값으로 바꿔 다시 보낸다. 서버의 지금 값이 정말 내가 보냈던 값일 때만 들어가고, 다른 분이 바꾼 값이면 또 겹쳐 전처럼 묻는다.
import { ApiError, token } from "../core/api";
import { leavesWs } from "../core/route";
import { currentWs } from "../core/ws";
import { guardLeave } from "./dialog";
import { pressAgain, pressSent } from "./leave_wait";
import { after, bandSaid, errMsg, every, leavingPage, loopAlive, toast } from "./ui";
import { heldSave } from "./net";

/** before = 이 칸을 처음 고칠 때 본 값(서버가 그사이 남이 바꿨는지 보는 '고치기 전 값'). stuck = 서버 오류로 저절로 다시 보내기를 멈춘 칸 */
export interface Held { key: string; label: string; raw: string; tok: string; ws: string; exam: number; fails: number; before?: unknown; stuck?: boolean }
/** ok 저장됨 · offline 보관(저절로 다시 보냄) · stuck 보관(서버 오류 3번, [다시 보내기]를 기다림) · fail 버림 · skip 더 새 값이 있어 이 값은 안 보냄 */
export type Sent = "ok" | "offline" | "stuck" | "fail" | "skip";
export const netDown = (e: unknown) => e instanceof ApiError && (e.code === "network" || e.code === "timeout" || e.status === 0);
export const serverErr = (e: unknown) => e instanceof ApiError && e.status >= 500;
/** 그사이 바뀐 칸이라 넣지 않았다는 답(row_conflict = 일일보고의 한 줄) */
const clashed = (e: unknown) => e instanceof ApiError && (e.code === "cell_conflict" || e.code === "row_conflict");
const MAX_5XX = 3;
/** 못 보내 보관한 칸의 알림 글은 여기 하나(화면마다 다르게 적지 않는다). 보관했다가 저절로 다시 보내는 칸(send 가 "offline" → arm)에서만 부른다. again = [저장 안 됨]을 눌렀는데 또 못 보냄 */
export const sayHeld = (again = false): void => toast(heldText(again), "bad");
const heldText = (again: boolean) => `${again ? "아직 " : ""}저장하지 못했습니다(연결 끊김·서버 오류). 쓴 값은 화면에 남겨 두고, 연결되면 다시 보냅니다.`;
/** 화면마다의 보관(칸 저장 줄 하나에 하나). 알림 글이 같으므로, 저절로 다시 보낼 칸이 어느 줄에도 없을 때만 그 알림을 접는다 — 다시 보내기가 됐는데 '저장하지 못했습니다'가 [닫기]를 누를 때까지 남지 않게 */
const HELD = new Set<Map<string, Held>>();
function heldDone(): void {
  if ([...HELD].some((m) => [...m.values()].some((q) => !q.stuck))) return;
  bandSaid(heldText(false)); bandSaid(heldText(true));
}

export interface CellQueue<Q extends Held> {
  /** 보관 중인 칸 수(멈춘 칸 포함) */
  readonly size: number;
  /** 서버 오류로 다시 보내기를 멈춘 칸 수 */
  readonly stuck: number;
  /** 마지막으로 끝난 저장의 결과(ok 일 때만 '저장됨'을 보이게) */
  readonly last: Sent | null;
  has(key: string): boolean;
  get(key: string): Q | undefined;
  /** 이 칸의 가장 새 값(보내는 중·기다리는 중·보관 중). 새로 고친 값의 before 를 이어받는 데 쓴다 */
  current(key: string): Q | undefined;
  /** 친 값을 보내지 않아도 되는가(칸 저장이 모두 이것 하나로 정한다 — 틀129). 보내는 중인 값이 있으면 화면 자료가 아니라 그 값과 견준다:
   *  화면 자료는 답이 와야 바뀌므로, 2 → 4 를 보내는 사이 2 로 되돌려 친 것을 '바뀐 것 없음'으로 보면 되돌린 값이 말없이 사라지고 4 가 남는다.
   *  shown = 화면 자료의 값과 같은가 · eq = 보내는 중인 글과 같은 값인가 · d = 쓰던 글 보관(보낼 것도 보내는 중인 것도 없으면 지운다) · wait = 아직 줄에 서지 못한 글(새 시험을 만드는 중) */
  skip(key: string, shown: boolean, eq: (raw: string) => boolean, d: { drop(key: string): void }, wait?: string): boolean;
  /** 지금 로그인·작업공간(보관 칸에 묶을 값) */
  stamp(): { tok: string; ws: string };
  /** 한 칸 보내기(같은 칸은 차례로) */
  send(q: Q): Promise<Sent>;
  /** 붙여넣기처럼 여러 칸을 한 번에 넣는 저장(fn)이 도는 동안 친 칸을 세워 두었다가, 끝난 뒤에 보낸다(틀130). 같이 보내면 친 칸이 먼저 들어가
   *  서버가 붙여넣기 전체를 '다른 분이 바꾼 칸'으로 거절하거나, 붙여넣은 값을 다른 분의 값으로 본다. fn 이 되면 세워 둔 칸의 '고치기 전 값'은 방금 넣은 값이다:
   *  mine = 넣은 칸이면 저장된 값, 넣지 않은 칸이면 undefined(그 칸은 칠 때 본 값 그대로 — 정말 다른 분이 바꿨으면 묻는다). fn 이 안 되면 모두 칠 때 본 값 그대로.
   *  sent = 칸마다 넣으려던 값(before 의 꼴): 답을 잃으면 칸 저장과 똑같이 적어 둔다 — 고쳐서 다시 붙이거나 그 칸을 쳐도 내 값을 다른 분의 값으로 보지 않게 */
  hold<T>(fn: () => Promise<T>, mine: (key: string, r: T) => unknown, sent?: ReadonlyMap<string, unknown>): Promise<T>;
  /** 이 칸에 보냈지만 답을 잃은 값들(새것이 앞, 없으면 빈 목록). 붙여넣기가 '고치기 전 값'과 함께 서버에 보낸다(was) */
  tried(key: string): unknown[];
  /** 사람이 누른 [다시 보내기]: 멈춘 칸까지 모두 차례로 다시 보냄(연결이 아직 안 되면 거기서 멈춤) */
  retryNow(): Promise<void>;
  /** 5초마다 다시 보내기를 켬(이미 켜져 있으면 그대로). 멈춘 칸은 저절로 보내지 않는다 */
  arm(after: () => void): void;
  /** 보관을 모두 비움(로그인·작업공간이 바뀔 때). 남은 칸이 있었으면 알림 */
  clear(why: string): void;
}

/** what = 알림에 쓸 이름(예: '모의고사', '내신 성적'). put = 실제 저장(실패하면 던짐, 성공하면 서버가 저장한 값을 돌려주면 다음 저장의 before 로 씀).
 *  dropped = 보관을 버릴 때(쓰던 글 지우기 등). e = 서버가 거절한 까닭(로그인·작업공간이 바뀌어 비울 때는 없음). skipped = 더 새 값이 있어 보내지 않은 옛 값(쓰던 글 보관 정리).
 *  failed = 다시 보내지 않고 버린 칸의 오류(충돌이면 새로 받기 등). quiet = 그 오류는 failed 가 창으로 알리니 알림(toast)을 띄우지 않을지.
 *  busy = 보관 말고도 창 닫기 경고가 필요한지(보내는 중). cleared = 보관을 비운 뒤. */
export function cellQueue<Q extends Held>(o: {
  what: string; put: (q: Q) => Promise<unknown>; dropped: (q: Q, e?: unknown) => void; skipped?: (q: Q) => void;
  failed?: (q: Q, e: unknown) => Promise<void> | void; quiet?: (e: unknown, q: Q) => boolean; busy?: () => boolean;
  /** 답을 잃은 저장이 서버에 넣었을 값을 '고치기 전 값(before)'의 꼴로(주지 않으면 raw 글 그대로). undefined = 적지 않음(그 칸은 제 길이 따로 있음) */
  was?: (q: Q) => unknown;
  /** 화면 안의 안내 줄이 보관한 수를 늘 보이는 화면(일일보고) — 같은 말을 알림으로 겹치지 않는다 */
  line?: boolean;
  /** 보관을 비운 뒤(남은 칸이 있었을 때) — 저장 상태 글자 지우기 등 */
  cleared?: () => void;
}): CellQueue<Q> {
  const m = new Map<string, Q>(); // 보관(못 보낸 칸)
  HELD.add(m);
  const stuckSaid = new Map<string, string>(); // 서버 오류로 멈춘 칸 → 그때 알린 글(그 칸이 끝나면 접는다)
  const unsay = (key: string) => { const t = stuckSaid.get(key); stuckSaid.delete(key); if (t) bandSaid(t); heldDone(); };
  const latest = new Map<string, Q>(); // 칸마다 가장 새로 넣은 값(보내는 중·기다리는 중 포함)
  const lines = new Map<string, Promise<Sent>>(); // 칸마다 저장 줄
  const flying = new Set<Q>(); // 서버로 보내 답을 기다리는 값
  const lost = new Map<string, unknown[]>(); // 칸마다 보냈지만 답을 잃은 값(새것이 앞). 그 칸의 저장이 끝나면 지운다
  let gate: Promise<void> | null = null; // 여러 칸 저장이 도는 중(hold)
  const late = new Set<Q>(); // 그동안 친 칸
  let stop: null | (() => void) = null, last: Sent | null = null;
  addEventListener("beforeunload", (e) => { if (!leavingPage() && (m.size || latest.size || o.busy?.())) { e.preventDefault(); e.returnValue = ""; } });
  /** 답이 아직 안 온 칸이 있는가(보내는 중 · 그 뒤에 줄 선 값). 비운 뒤에는 없음 */
  const going = (): boolean => [...latest.keys()].some((k) => lines.has(k));
  /** 보내는 중인 칸이 모두 끝날 때까지. 서버가 거절해 버린 칸이 있으면 false(까닭은 이미 알림) — 못 보내 보관한 칸은 옮기기 전 물음(dirty)이 맡는다 */
  const settle = async (): Promise<boolean> => {
    let ok = true;
    while (going()) if ((await Promise.all(lines.values())).includes("fail")) ok = false;
    return ok;
  };
  /** 아직 한 번도 보내지 않은 값(같은 칸의 앞 저장을 기다리는 중) */
  const waiting = (): number => [...latest.values()].filter((q) => !m.has(q.key) && !flying.has(q)).length;
  const empty = (): number => {
    stop?.(); stop = null;
    latest.clear(); lost.clear();
    const n = m.size;
    if (!n) return 0;
    for (const q of m.values()) o.dropped(q);
    m.clear();
    for (const k of [...stuckSaid.keys()]) unsay(k);
    heldDone();
    o.cleared?.();
    return n;
  };
  // 작업공간을 바꾸거나 로그아웃하면 못 보낸 칸이 사라지므로 옮기기 전에 묻는다(틀120 — 전에는 묻지 않고 버린 뒤 알리기만 했다). 다른 시험 · 화면으로 옮기는 것은 제 시험으로 마저 보내므로 묻지 않는다
  //   아직 보내지 않은 값이 있으면 묻지 않고 다 보낼 때까지 기다린다(leave_wait.ts). 이미 보낸 값만 있으면 기다리지 않고 옮긴다 — 끊겨도 보관했다가 돌아오면 다시 보낸다(ask_before_move.spec). 같은 칸을 두 번 고친 직후 옮기면, 앞 값의 답을 기다리던 둘째 값이 작업공간이 바뀐 뒤에 차례가 와 말없이 사라졌다
  guardLeave({ dirty: () => m.size > 0, saving: () => (waiting() ? settle() : null), leaves: (old, now) => leavesWs(old, now, [...m.values(), ...latest.values()].map((q) => q.ws)), discard: () => clear("화면을 옮겨", true), msg: () => {
    const l = [...m.values()].map((q) => `${q.label} ${q.raw || "빈칸"}`);
    return !l.length ? "" : `보내지 못한 ${o.what} 칸이 ${l.length}개 있습니다: ${l.slice(0, 5).join(" · ")}${l.length > 5 ? ` 외 ${l.length - 5}개` : ""}. 옮기면 쓴 값이 없어집니다.`;
  } });
  /** asked = 못 보낸 칸은 이미 묻고 버리는 것이라 다시 알리지 않는다(아직 보내지 않은 값만 알림) */
  const clear = (why: string, asked = false) => {
    const w = waiting(), n = w + (asked ? (empty(), 0) : empty());
    if (n) toast(`${why} 보내지 못한 ${o.what} 칸 ${n}개를 버렸습니다(저장되지 않음).`, "bad");
  };
  token.onChange(() => clear("로그인이 바뀌어"));
  const noteLost = (key: string, v: unknown) => {
    const l = lost.get(key) ?? [], t = JSON.stringify(v);
    if (v !== undefined && !l.some((x) => JSON.stringify(x) === t)) lost.set(key, [v, ...l]);
  };
  /** 보내기. 겹쳤다는 답이면 답을 잃었던 내 값들을 '고치기 전 값'으로 하나씩 다시 물어본다. 모두 아니면(다른 분이 바꿈) 처음 겹침 그대로 던진다 */
  const put = async (q: Q): Promise<unknown> => {
    const was = q.before;
    try { return await o.put(q); } catch (e) {
      for (const v of clashed(e) ? lost.get(q.key) ?? [] : []) {
        q.before = v;
        try { return await o.put(q); } catch (x) { q.before = was; if (!clashed(x)) throw x; }
      }
      throw e;
    }
  };
  const done = (q: Q) => { if (latest.get(q.key) === q) { latest.delete(q.key); if (m.delete(q.key)) unsay(q.key); } };
  const once = async (q: Q): Promise<Sent> => {
    while (gate) await gate;
    if (latest.get(q.key) !== q) { o.skipped?.(q); return "skip"; }
    if (q.tok !== token.get() || q.ws !== currentWs()) { clear("로그인·작업공간이 바뀌어"); return "fail"; }
    try {
      // 칸 저장은 누른 칸에 묶지 않고, 보관할 실패에는 공용 실패 띠를 겹치지 않는다(net.ts heldSave): 고르기 칸 · 체크 칸을 바꾼 저장이 그 칸에 묶여, 저장 뒤 다시 읽기(표 · 옆 경보)가 끝날 때까지 그 칸만 옅게 보이던 것
      //   (주간 기록 출결: 방금 고른 줄의 '출석'만 흐림 — 뜻 없는 표시). 띠 · 8초 안내 · 끝 알림은 그대로(quietly 로 하면 오래 걸린 저장 안내까지 사라짐 — net_state N1)
      flying.add(q);
      const v = await heldSave(() => put(q)).finally(() => flying.delete(q));
      const newer = latest.get(q.key);
      if (newer && newer !== q && v !== undefined) newer.before = v; // 내가 방금 저장한 값이 다음 값의 '고치기 전 값'
      lost.delete(q.key);
      done(q);
      return (last = "ok");
    } catch (e) {
      // 로그인 만료: 보관은 로그인이 바뀔 때(token.onChange) 이미 비우고 알렸다 — 알림을 겹치지 않는다(검수 R-9)
      if (e instanceof ApiError && e.status === 401) { done(q); return (last = "fail"); }
      if (netDown(e) || serverErr(e)) noteLost(q.key, o.was ? o.was(q) : q.raw); else lost.delete(q.key);
      if (latest.get(q.key) !== q) { o.skipped?.(q); return "skip"; } // 더 새 값이 줄 서 있음 → 옛 값은 다시 보관하지 않는다(검수 R-5)
      if (netDown(e) || (serverErr(e) && ++q.fails < MAX_5XX)) { m.set(q.key, q); return (last = "offline"); }
      if (serverErr(e)) {
        q.stuck = true; m.set(q.key, q);
        unsay(q.key);
        const t = `서버 오류로 ${MAX_5XX}번 실패해 아직 저장하지 못했습니다: ${q.label} ${q.raw || "빈칸"}. 값은 화면에 남겨 두었습니다. 잠시 뒤 다시 보내기 단추를 눌러 주세요.`;
        stuckSaid.set(q.key, t); toast(t, "bad");
        return (last = "stuck");
      }
      done(q); o.dropped(q, e);
      if (!o.quiet?.(e, q)) toast(errMsg(e), "bad");
      last = "fail";
      await o.failed?.(q, e);
      return "fail";
    }
  };
  /** 같은 칸 줄에 세운다. fresh = 새로 넣은 값(가장 새 값으로 표시). 다시 보내기는 가장 새 값일 때만 */
  const queue = (q: Q, fresh: boolean): Promise<Sent> => {
    if (fresh && gate) late.add(q);
    if (fresh) latest.set(q.key, q);
    else if (latest.get(q.key) !== q) { if (!latest.has(q.key)) latest.set(q.key, q); else return Promise.resolve("skip"); }
    const p = (lines.get(q.key) ?? Promise.resolve()).then(() => once(q), () => once(q));
    lines.set(q.key, p);
    void p.finally(() => { if (lines.get(q.key) === p) lines.delete(q.key); });
    return p;
  };
  const auto = async () => {
    for (const q of [...m.values()]) { if (q.stuck) continue; if ((await queue(q, false)) === "offline") break; }
  };
  let after: (() => void) | null = null; // 5초 다시 보내기 뒤 부를 화면 다시 그리기(마지막으로 켠 화면 것)
  const arm = (fn: () => void) => {
    after = fn;
    if (loopAlive(stop)) return; // stopLoops 로 멈춘 손잡이면 다시 켬
    stop = every(5000, async () => {
      await auto(); after?.();
      if ([...m.values()].some((q) => !q.stuck)) return true;
      stop = null; return false;
    });
  };
  const retryNow = async () => {
    // 먼저 모든 칸의 멈춤을 푼 뒤 차례로 보낸다: 보내다가 연결이 끊겨 멈춰도 뒤 칸이 '멈춤'에 남지 않고 5초 다시 보내기를 탄다(PR #82 검수 G-1)
    const all = [...m.values()];
    for (const q of all) { q.stuck = false; q.fails = 0; }
    for (const q of all) { if ((await queue(q, false)) === "offline") break; }
    // 멈춘 칸을 손으로 풀어 보냈는데 또 못 보냈으면(연결 끊김 등) 5초 다시 보내기를 다시 켠다.
    // 모든 칸이 멈춰 타이머가 꺼진 뒤라면 켜 주지 않으면 '연결되면 다시 보냅니다'라고 하고는 보내지 않는다(PR #80 고침 확인 검수 F-2)
    if (after && [...m.values()].some((q) => !q.stuck)) { arm(after); if (!o.line) sayHeld(true); }
  };
  return {
    get size() { return m.size; },
    get stuck() { return [...m.values()].filter((q) => q.stuck).length; },
    get last() { return last; },
    has: (k) => m.has(k),
    get: (k) => m.get(k),
    current: (k) => latest.get(k),
    skip: (k, shown, eq, d, wait) => {
      if (m.has(k) || gate) return false; // 못 보내 보관 중인 칸은 늘 다시 보낸다. 붙여넣는 중이면 화면 자료가 곧 바뀌므로 견주지 않고 보낸다
      const going = latest.get(k)?.raw ?? wait;
      if (going !== undefined) return eq(going);
      if (shown) d.drop(k);
      return shown;
    },
    stamp: () => ({ tok: token.get(), ws: currentWs() }),
    send: (q) => queue(q, true),
    tried: (k) => lost.get(k) ?? [],
    hold: async (fn, mine, sent = new Map()) => {
      while (gate) await gate;
      let open = () => {};
      gate = new Promise<void>((ok) => { open = ok; });
      try {
        const r = await fn();
        for (const q of late) { const v = mine(q.key, r); if (v !== undefined) q.before = v; }
        for (const k of sent.keys()) lost.delete(k);
        return r;
      } catch (e) {
        if (netDown(e) || serverErr(e)) for (const [k, v] of sent) noteLost(k, v);
        else if (clashed(e)) for (const k of sent.keys()) lost.delete(k); // 정말 다른 분이 바꿈 → 화면이 새로 받는다
        throw e;
      } finally { late.clear(); gate = null; open(); }
    },
    retryNow, clear, arm,
  };
}

/** 늦게 온 응답 막기(4-B 검수 E): 받기 요청 번호, 내 저장 번호(저장 시작·끝마다 +1), 저장 중인 수, 저장이 끝나면 다시 받기.
 *  받는 사이에 내 저장이 있었거나 저장 중이면 그 응답은 옛 값일 수 있어 버리고, 저장이 끝난 뒤 한 번 더 받는다. */
export interface SyncGuard {
  readonly inflight: number;
  /** 받기 시작: 표를 돌려받아 끝날 때 fresh() 로 확인 */
  begin(): { fresh(keep: boolean): "use" | "stale" | "later" };
  /** 내 저장을 감싼다. 끝난 뒤 미뤄 둔 다시 받기가 있으면 reload 를 부른다 */
  saving<T>(fn: () => Promise<T>, reload: () => void): Promise<T>;
}
/** 붙여넣기 전에 부른다: 내 칸 저장의 답이 오는 중이면 끝날 때까지 기다린다. 기다리지 않으면 화면의 '고치기 전 값'이 옛 값이라,
 *  서버가 내가 방금 고친 칸을 다른 분이 바꾼 칸으로 보고 붙여넣기 전체를 거절한다(틀67). 가는 저장이 없으면 바로 돌아온다 */
export async function mySaves(pend: () => number): Promise<void> {
  if (!(pend() > 0)) return;
  const from = pressSent(); // 기다리는 사이 화면을 옮기면 뒤의 확인 창을 띄우지 않게 누름을 이어 준다(할 일 142번). 그사이 온 다른 답이 적어 둔 누름이 있어도 내 누름으로
  while (pend() > 0) await new Promise<void>((ok) => { after(50, ok); });
  pressAgain(from);
}
export function syncGuard(): SyncGuard {
  let loadSeq = 0, editSeq = 0, inflight = 0, again = false;
  return {
    get inflight() { return inflight; },
    begin() {
      const seq = ++loadSeq, e0 = editSeq, busy0 = inflight > 0;
      return {
        fresh(keep) {
          if (seq !== loadSeq) return "stale";
          if (keep && (busy0 || inflight > 0 || editSeq !== e0)) { if (inflight > 0) { again = true; return "stale"; } return "later"; }
          return "use";
        },
      };
    },
    async saving(fn, reload) {
      inflight++; editSeq++;
      try { return await fn(); } finally {
        inflight--; editSeq++;
        if (!inflight && again) { again = false; reload(); }
      }
    },
  };
}
