// 온라인 진단 옛 자료 옮기기 — 실제 W-HUB DB(0031 표) 어댑터. diag_store.ts 의 DiagStore 를 채워 diag.ts 의 SQL_ADAPTER 에 꽂는다.
//   줄 꼴은 diag_project.ts(0031 이 담는 칸만 — 총괄 결정 B안). 원본도 같은 꼴로 바꾼 뒤 견준다(diag.ts).
//   옮긴 줄 찾기·사람이 고친 줄 알기는 core.migration_rows(0018) 장부: job 'diag_<종류>' · key · wid · fp(넣은 값 지문 md5).
//     지금 W-HUB 줄의 지문이 장부 fp 와 다르면 사람이 고친 것, 장부에 있는데 줄이 없으면 사람이 지운 것(다시 넣지 않음) → touched.
//     사람이 고친(또는 장부 밖에서 사람이 만든) 자식이 있는 부모(시험지·응시·미디어·묶음)도 touched — 되돌리기가 부모를 지워 자식이 같이 지워지지 않게.
//     사람이 학생과 이은 응시(student_id 있음)도 touched — 그 응시의 문항 점수·코멘트·시험지까지 남긴다. 잇기를 풀면 다시 옮긴 그대로로 본다.
//     AI 지시문은 같은 key 에 장부 밖 판(사람이 저장)이 하나라도 있으면 touched — 옮긴 적 없는 key 여도(덮지도 겹치지도 않고 건너뜀으로 셈).
//     성적표 배너도 같다: 옮긴 적이 없는데 그 자리에 배너(원장님이 화면에서 올림)가 있으면 touched — 덮지 않고 건너뜀으로 셈(diag.ts 가 따로 알림).
//   쓰기(upsert·remove)는 모았다가 다음 읽기 전·트랜잭션 끝에 차례대로(넣기: 시험지 → 미디어 → 묶음 → 문항 → 응시 → 상세·코멘트, 지우기: 거꾸로) 쓴다
//     — diag_store.ts 가 14종 차례(문항이 묶음·미디어보다 앞)로 부르기 때문. 끝에 미룬 제약(문항 번호 유일)을 바로 검사해 시험 실행도 같은 결과를 낸다.
//   트랜잭션마다 맨 앞에서 'migrate:diag' 권고 잠금을 잡아 같은 이관은 한 번에 하나만 돈다(Rv272 L1).
//   commit 이 false 면 끝에 되돌린다(rollback). 실서버 안전장치(--live-ok)는 diag.ts 가 접속 전에 본다.
import postgres from "postgres";
import { pgOptions } from "./conn.ts";
import { planDetails, splitLeft } from "./diag_details.ts";
import { parentKey } from "./diag_project.ts";
import { BANNER_KEY, type Kind, KINDS, type Rec } from "./diag_sheet.ts";
import { type Entry, foreignParents, type Ledger, loadLedger, readKind, type Tx } from "./diag_sql_read.ts";
import { fpOf, Writer, WS } from "./diag_sql_write.ts";
import type { DetailImpact, DiagStore, DiagTx } from "./diag_store.ts";
import { assertWhub, type Target } from "./run.ts";

/** 넣는 차례(부모 먼저). 지우기는 거꾸로 */
export const WRITE_ORDER: Kind[] = [
  "settings", "classes", "class_avg", "papers", "deleted_papers", "media", "brand", "banner", "bundles", "questions", "attempts", "item_details", "comments", "prompts",
];
const ROLLBACK = Symbol("rollback");

type Op = { t: "put"; k: Kind; recs: Rec[] } | { t: "del"; k: Kind; keys: string[] };

/** 트랜잭션 하나 안의 DiagTx */
export class SqlTx implements DiagTx {
  private ops: Op[] = [];
  private cache: Map<Kind, Map<string, Record<string, unknown>>> | null = null;
  private touchedAll: Map<Kind, Set<string>> | null = null;
  private constructor(private tx: Tx, private l: Ledger, private w: Writer) {}
  static async open(tx: Tx): Promise<SqlTx> {
    const l = await loadLedger(tx, KINDS);
    return new SqlTx(tx, l, new Writer(tx, l));
  }

  upsert(kind: Kind, recs: Rec[]) { this.ops.push({ t: "put", k: kind, recs }); return Promise.resolve(); }
  remove(kind: Kind, keys: string[]) { this.ops.push({ t: "del", k: kind, keys }); return Promise.resolve(); }

  /** 문항별상세를 쓰면 바뀌는 줄 수(읽기만) · 이 트랜잭션에서 실제로 바뀐 줄 수(모은 쓰기를 먼저 씀) */
  detailPlan(put: Rec[], del: string[]) { return planDetails(this.tx, this.l, put, del); }
  splitLeft(put: Rec[], del: string[], skip: Rec[], now: DetailImpact) { return splitLeft(this.tx, this.l, put, del, skip, now); }
  async detailDone() { await this.flush(); return { ...this.w.det.done }; }

  /** 모은 쓰기를 차례대로 */
  async flush() {
    if (!this.ops.length) return;
    const ops = this.ops;
    this.ops = [];
    this.cache = null;
    this.touchedAll = null;
    for (const k of WRITE_ORDER) for (const o of ops) if (o.t === "put" && o.k === k) await this.w.upsert(k, o.recs);
    for (const k of [...WRITE_ORDER].reverse()) for (const o of ops) if (o.t === "del" && o.k === k) await this.w.remove(k, o.keys);
  }

  /** 지금 옮긴 줄 전부. 모은 넣기가 있으면 먼저 쓴다. 지우기만 모였으면 쓰지 않고 두었다가 끝에 거꾸로 차례대로
   *  (diag_store 의 되돌리기는 종류마다 읽고 지우기를 번갈아 하므로 — 읽을 때마다 쓰면 미디어가 문항보다 먼저 지워져 막힌다) */
  private async all(): Promise<Map<Kind, Map<string, Record<string, unknown>>>> {
    if (this.ops.some((o) => o.t === "put")) await this.flush();
    if (!this.cache) {
      this.cache = new Map();
      for (const k of KINDS) this.cache.set(k, await readKind(this.tx, this.l, k));
    }
    return this.cache;
  }

  async read(kind: Kind): Promise<Rec[]> {
    const m = (await this.all()).get(kind)!;
    const gone = new Set(this.ops.flatMap((o) => (o.t === "del" && o.k === kind ? o.keys : [])));
    return [...m].filter(([key]) => !gone.has(key)).map(([key, data]) => ({ key, data: structuredClone(data) }));
  }

  async touched(kind: Kind): Promise<Set<string>> {
    const cur = await this.all();
    if (!this.touchedAll) this.touchedAll = await this.computeTouched(cur);
    return new Set(this.touchedAll.get(kind)!);
  }

  /** 종류마다 사람이 고친 key(지문 다름 · 사람이 지움 · 사람이 손댄 자식이 있는 부모) */
  private async computeTouched(cur: Map<Kind, Map<string, Record<string, unknown>>>): Promise<Map<Kind, Set<string>>> {
    const t = new Map<Kind, Set<string>>(KINDS.map((k) => [k, new Set<string>()]));
    for (const k of KINDS) {
      const now = cur.get(k)!;
      for (const [key, e] of this.l.get(k)! as Map<string, Entry>) {
        const d = now.get(key);
        if (!d || fpOf(d) !== e.fp) t.get(k)!.add(key);
      }
    }
    // 장부 밖 자식이 붙은 부모
    const f = await foreignParents(this.tx, this.l);
    const add = (k: Kind, wids: Set<number>) => { for (const [key, e] of this.l.get(k)!) if (wids.has(e.wid)) t.get(k)!.add(key); };
    add("papers", f.papers); add("deleted_papers", f.papers); add("attempts", f.attempts); add("item_details", f.attempts);
    // 학생과 이은 응시(관리 › 같은 학생 확인): 지문에는 학생 칸이 없어 따로 본다. 그 응시의 문항 점수·코멘트도 함께 남긴다
    add("attempts", f.linked); add("item_details", f.linked);
    const linked = new Set([...this.l.get("attempts")!].filter(([, e]) => f.linked.has(e.wid)).map(([key]) => key));
    for (const key of this.l.get("comments")!.keys()) if (linked.has(parentKey("comments", key) ?? "")) t.get("comments")!.add(key);
    add("media", f.media); add("brand", f.media); add("bundles", f.bundles); add("questions", f.questions);
    // 고친 문항·묶음이 가리키는 미디어·묶음 → 고친 자식(상세·코멘트)이 있는 응시 → 고친 자식(문항·묶음·미디어·응시)이 있는 시험지
    for (const k of ["questions", "bundles"] as const) {
      for (const key of t.get(k)!) {
        const d = cur.get(k)!.get(key);
        if (!d) continue;
        for (const [box, ref] of [["image", d.image], ["audio", d.audio]] as const) {
          if (typeof ref === "string" && ref.startsWith("drive:")) t.get("media")!.add(`m:${d.paper}:${box}:${ref.slice(6)}`);
        }
        if (k === "questions" && d.set_id) t.get("bundles")!.add(`b:${d.paper}:${d.set_id}`);
      }
    }
    for (const k of ["item_details", "comments"] as const) for (const key of t.get(k)!) { const p = parentKey(k, key); if (p) t.get("attempts")!.add(p); }
    for (const k of ["questions", "bundles", "media", "attempts"] as const) {
      for (const key of t.get(k)!) {
        const p = parentKey(k, key);
        if (p) t.get(p.startsWith("bak:") ? "deleted_papers" : "papers")!.add(p);
      }
    }
    for (const k of KINDS) for (const key of [...t.get(k)!]) if (!this.l.get(k)!.has(key)) t.get(k)!.delete(key); // 옮긴 줄만
    // AI 지시문: 같은 key 에 옮긴 것이 아닌 판(사람이 지시문 화면에서 저장)이 있으면 그 key 는 넣지도 고치지도 지우지도 않음(옮긴 적 없는 key 도 — 건너뜀으로 셈)
    const mine = [...this.l.get("prompts")!.values()].map((e) => e.wid);
    for (const r of await this.tx`select distinct key from ai.prompts where workspace_id = ${WS} and area = 'diag' and not (id = any(${mine}::bigint[]))`) {
      t.get("prompts")!.add(`prompt:${r.key}`);
    }
    // 성적표 배너: 장부에 없는데 자리에 배너가 있으면(화면에서 올림) 넣지 않고 건너뜀
    if (!this.l.get("banner")!.size && (await this.tx`select 1 from core.brand_assets where workspace_id = ${WS} and slot = 'banner' and center_id is null`).length) {
      t.get("banner")!.add(BANNER_KEY);
    }
    return t;
  }

  /** 끝: 남은 쓰기 · 미룬 제약 검사 */
  async finish() {
    await this.flush();
    await this.tx`set constraints all immediate`;
  }
}

/** 대상(주소 글자 또는 임시 로그인 역할) → DiagStore. 트랜잭션마다 연결 하나를 열고 닫는다.
 *  opt.inLock: 옮기기 잠금을 잡은 바로 뒤에 부른다(던지면 통째로 되돌림) — diag.ts 넣기가 잠금 밖에서 본 짝 표시·파일을 잠금 안에서 다시 보는 자리(검수 Rv284 B) */
export function sqlStore(target: Target, timeoutMin = 60, opt: { inLock?: (tx: postgres.TransactionSql) => Promise<void> } = {}): DiagStore {
  return {
    async transaction<T>(fn: (tx: DiagTx) => Promise<T>, commit: boolean): Promise<T> {
      const [url, o] = pgOptions(target);
      const sql = url ? postgres(url, o) : postgres(o);
      let out: T | undefined;
      try {
        await sql.begin(async (tx) => {
          if (typeof target !== "string") await tx.unsafe(`set local role ${target.role}`);
          await tx.unsafe(`set local statement_timeout = '${Math.max(1, Math.min(240, Math.round(timeoutMin)))}min'`);
          await assertWhub(tx);
          // 같은 이관 둘이 겹치지 않게(검수 Rv272 L1): 뒤의 것은 앞 것이 끝날 때까지 기다렸다가 그 결과(장부)를 읽고 시작한다.
          //   잠금 없이 겹치면 이미 옮긴 시험지에 새 응시를 더하는 다시 돌리기 둘이 응시 줄을 두 벌 넣고, 한 벌은 장부 밖 줄이 된다.
          await tx`select pg_advisory_xact_lock(hashtext('migrate:diag'))`;
          if (opt.inLock) await opt.inLock(tx);
          const st = await SqlTx.open(tx);
          out = await fn(st);
          await st.finish();
          if (!commit) throw ROLLBACK;
        });
      } catch (e) {
        if (e !== ROLLBACK) throw e;
      } finally {
        await sql.end({ timeout: 5 });
      }
      return out as T;
    },
  };
}
