// 실전특강 다시 짜기 — 칸 저장 장부(주간 기록·복습 테스트·진도·시간표 칸이 같이 씀): 보일 값 · 서버 값 · 저장 중 · 그사이 바뀜(충돌) · 되돌리기.
// 순수 장부 — 서버는 부르지 않고 '보낼 요청(Req)'을 돌려준다. 화면이 보내고, 받은 결과를 outcome() 으로 바꿔 settle() 에 넣는다.
//   (연결 끊김 때 다시 보내기·창 닫기 경고는 지금처럼 shared/ui/cell_queue 가 맡는다 — 이 장부는 그 앞뒤의 값 판단만)
// 규칙
//   - 보낼 때 from = 내가 본 서버 값. 같은 칸은 한 번에 하나: 저장 중에 또 고치면 마지막 값만 기다렸다가 앞 저장이 끝나면 보낸다.
//   - 충돌: 서버가 지금 값을 주면(진도·복습·시간표) 두 값을 남겨 고르게 하고(mine/theirs), 값 없이 거절하면(주간 기록 409) 표를 다시 받게 한다(reload).
//   - 되돌리기: 내가 이 화면에서 저장한 칸만, 마지막 것부터. 그사이 그 칸을 다른 분이 바꿨으면 되돌리지 않는다(남의 값을 덮지 않음).

export interface Req<V> { key: string; value: V; from: V; undo?: boolean }
export type Outcome<V> =
  | { kind: "ok"; value: V; ver: number }
  | { kind: "conflict"; theirs?: V; ver?: number }
  | { kind: "fail"; msg: string; offline: boolean };
export interface Cell<V> {
  server: V; ver: number; shown: V; pending: boolean;
  /** 그사이 다른 분이 바꿈: mine = 내가 넣으려던 값, theirs = 지금 서버 값(모르면 없음 → reload) */
  conflict: { mine: V; theirs?: V } | null;
  /** 보내지 못한 값(연결 끊김) — 화면은 '저장 안 됨' */
  held: boolean; err: string;
}

export const sameVal = (a: unknown, b: unknown): boolean => {
  const n = (x: unknown) => (x === undefined || x === "" ? null : x);
  return JSON.stringify(n(a)) === JSON.stringify(n(b));
};

/** 서버 응답·오류 → Outcome. pick = 응답에서 저장된 값 꺼내기. 오류는 모양만 본다(ApiError 를 가져오지 않음: code·status·message) */
export async function outcome<R extends { ver: number; conflict?: true }, V>(p: Promise<R>, pick: (r: R) => V): Promise<Outcome<V>> {
  try {
    const r = await p;
    return r.conflict ? { kind: "conflict", theirs: pick(r), ver: r.ver } : { kind: "ok", value: pick(r), ver: r.ver };
  } catch (e) {
    const x = (e ?? {}) as { code?: string; status?: number; message?: string };
    if (x.code === "cell_conflict" || x.code === "conflict") return { kind: "conflict" };
    const offline = x.code === "network" || x.code === "timeout" || x.status === 0;
    return { kind: "fail", msg: x.message ?? String(e), offline };
  }
}

export class CellBook<V> {
  private m = new Map<string, Cell<V>>();
  private wait = new Map<string, V>(); // 저장 중에 또 고친 값(마지막 것만)
  private undos: { key: string; before: V; after: V }[] = [];
  /** 마지막 되돌리기를 못 한 까닭(화면 알림용) */
  why = "";
  private blank: V;
  private eq: (a: unknown, b: unknown) => boolean;
  /** blank = 줄이 없는 칸의 값(보통 null), eq = 같은 값 판단 */
  constructor(blank: V, eq: (a: unknown, b: unknown) => boolean = sameVal) { this.blank = blank; this.eq = eq; }

  get(key: string): Cell<V> {
    return this.m.get(key) ?? { server: this.blank, ver: 0, shown: this.blank, pending: false, conflict: null, held: false, err: "" };
  }
  /** 표를 새로 받았을 때. 저장 중·못 보낸 칸은 보이는 값을 그대로 두고 서버 값만 바꾼다. 충돌은 새 서버 값으로 풀린다(theirs 를 받은 셈) */
  load(rows: [key: string, value: V, ver: number][]): void {
    for (const [key, value, ver] of rows) {
      const c = this.get(key);
      const keep = c.pending || c.held;
      this.m.set(key, { ...c, server: value, ver, shown: keep ? c.shown : value, conflict: keep ? c.conflict : null });
    }
  }
  /** 칸을 고침 → 지금 보낼 요청(저장 중이면 기다렸다 보냄 → null, 서버 값과 같으면 null) */
  edit(key: string, value: V): Req<V> | null {
    const c = this.get(key);
    if (c.pending) { this.wait.set(key, value); this.m.set(key, { ...c, shown: value }); return null; }
    if (this.eq(value, c.server) && !c.held) { this.m.set(key, { ...c, shown: value, conflict: null, err: "" }); return null; }
    this.m.set(key, { ...c, shown: value, pending: true, conflict: null, err: "" });
    return { key, value, from: c.server };
  }
  /** 보낸 요청의 결과. 기다리던 값이 있으면 그다음 요청을 돌려준다 */
  settle(req: Req<V>, out: Outcome<V>): Req<V> | null {
    const c = this.get(req.key), waited = this.wait.has(req.key), next = this.wait.get(req.key) as V;
    this.wait.delete(req.key);
    if (out.kind === "ok") {
      if (!req.undo && !this.eq(req.from, out.value)) this.undos.push({ key: req.key, before: req.from, after: out.value });
      this.m.set(req.key, { ...c, server: out.value, ver: out.ver, shown: waited ? next : out.value, pending: false, conflict: null, held: false, err: "" });
      return waited ? this.edit(req.key, next) : null;
    }
    const mine = waited ? next : req.value;
    if (out.kind === "conflict") {
      const server = out.theirs !== undefined ? out.theirs : c.server;
      this.m.set(req.key, { ...c, server, ver: out.ver ?? c.ver, shown: mine, pending: false, conflict: { mine, ...(out.theirs !== undefined ? { theirs: out.theirs } : {}) }, held: false, err: "" });
      return null;
    }
    // 실패: 연결 끊김은 값을 남겨 다시 보낼 수 있게, 틀린 값 등은 서버 값으로 돌림
    this.m.set(req.key, out.offline ? { ...c, shown: mine, pending: false, held: true, err: out.msg } : { ...c, shown: c.server, pending: false, held: false, err: out.msg });
    return null;
  }
  /** 충돌 고르기: theirs = 다른 분 값을 둠(보내지 않음), mine = 내 값으로 덮음(지금 서버 값을 from 으로). 서버 값을 모르면 null(표를 다시 받아야 함) */
  resolve(key: string, keep: "mine" | "theirs"): Req<V> | null {
    const c = this.get(key);
    if (!c.conflict) return null;
    if (c.conflict.theirs === undefined) return null;
    if (keep === "theirs") { this.m.set(key, { ...c, shown: c.server, conflict: null }); return null; }
    this.m.set(key, { ...c, conflict: null });
    return this.edit(key, c.conflict.mine);
  }
  /** 못 보낸 칸 다시 보내기 */
  retry(key: string): Req<V> | null {
    const c = this.get(key);
    if (!c.held || c.pending) return null;
    this.m.set(key, { ...c, pending: true, err: "" });
    return { key, value: c.shown, from: c.server };
  }
  get canUndo(): boolean { return this.undos.length > 0; }
  /** 마지막으로 내가 저장한 칸을 앞 값으로. 못 하면 null + why */
  undo(): Req<V> | null {
    const u = this.undos.pop();
    if (!u) { this.why = "되돌릴 저장이 없습니다."; return null; }
    const c = this.get(u.key);
    if (c.pending) { this.undos.push(u); this.why = "그 칸을 저장하는 중입니다. 잠시 뒤 다시 누르세요."; return null; }
    if (!this.eq(c.server, u.after)) { this.why = "그사이 다른 분이 그 칸을 바꿔 되돌리지 않았습니다."; return null; }
    this.why = "";
    this.m.set(u.key, { ...c, shown: u.before, pending: true, conflict: null, err: "" });
    return { key: u.key, value: u.before, from: u.after, undo: true };
  }
  /** 저장 중이거나 못 보낸 칸 수(창 닫기 경고·저장 표시) */
  get busy(): number { return [...this.m.values()].filter((c) => c.pending || c.held).length; }
  /** 못 보낸 칸 열쇠(다시 보내기) */
  heldKeys(): string[] { return [...this.m].filter(([, c]) => c.held && !c.pending).map(([k]) => k); }
}
