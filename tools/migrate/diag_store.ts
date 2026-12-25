// 온라인 진단 옛 자료 → W-HUB 넣기·되돌리기의 핵심(DB 를 모름). 설계 Dg8 4-5, 대조표 55 15절.
//   DB 는 어댑터(DiagStore)로만 만난다: 8-A 표(bank·diag 스키마)가 생긴 뒤 SQL 어댑터 하나만 꽂으면 diag.ts 의 plan · run · undo 가 그대로 돈다.
//   시험은 memoryStore(가상 메모리 DB)로 한다.
// 줄은 diag_sheet.ts 의 14종 Records(key = 옛 ID(시험지·학생ID·문항번호·세트번호 등)로 만든 값, 시트에서 줄이 밀려도 다시 돌려도 같음). 대상 쪽도 같은 꼴로 읽는다(SQL 어댑터가 옮긴 줄만 그 꼴로 되돌려 읽음).
//   plan  : 원본 ↔ 대상(옮긴 줄) 비교 → 종류마다 넣기·고치기·같음·지우기(원본에서 없어진 옮긴 줄)·건너뜀(옮긴 뒤 사람이 고친 줄). 쓰지 않음.
//   run   : 한 트랜잭션에서 plan 대로 쓰고 → 다시 읽어 전수 대조(diag_compare.ts) → 사람이 고친 줄 말고 차이가 하나라도 있으면 멈춤(되돌려짐).
//           apply 가 아니면 대조까지 하고 되돌린다(시험 실행). 다시 돌리면 넣기·고치기·지우기 0(멱등).
//   undo  : 옮긴 줄 가운데 사람이 고치지 않은 것만 지운다(고친 줄은 남기고 개수로). 남긴 시험지는 그 아래 옮긴 문항·묶음·미디어도 같이 남긴다
//           (시험지 단위 — 번호 빈틈·운영 응시의 문제은행 연결 끊김 방지). apply 가 아니면 되돌린다.
// 결과에는 개수와 줄 key 만(학생 이름·점수·코멘트 글 없음).
import { compareDiag, type DiagCompareReport, fingerprints } from "./diag_compare.ts";
import { parentKey } from "./diag_project.ts";
import { type Kind, KIND_LABEL, KINDS, type Rec, type Records } from "./diag_sheet.ts";

/** 문항별상세를 쓰면 바뀌는 줄 수. items_* = 문항 줄(assess.items), scores_* = 응시의 문항 점수 줄(assess.item_scores) */
export interface DetailImpact {
  /** 점수 줄을 다른 문항 줄로 옮겨 이음(지우지 않음) */ scores_relinked: number;
  /** 점수·답·맞음·피드백 값이 바뀜 */ scores_changed: number;
  scores_inserted: number; scores_deleted: number;
  items_inserted: number;
  /** 점수 줄이 하나도 없어 지우는 문항 줄(점수 줄을 다른 문항 줄로 옮겨 이어 합쳐진 것 포함) */ items_deleted: number;
}
/** 건너뛰는 응시 때문에 고쳐지지 않고 남는 것: 응시 수(그 가운데 학생과 이은 것) · 옛 문항 줄에 남는 점수 줄 · 지우지 못하는 겹친 문항 줄 */
export interface SplitLeft { attempts: number; linked: number; scores: number; items: number }
/** 한 트랜잭션 안에서 대상 DB 를 만나는 일(SQL 어댑터가 채운다) */
export interface DiagTx {
  /** 이 종류의 옮긴 줄(옮긴 표시가 있는 줄만, diag_sheet 꼴로) */
  read(kind: Kind): Promise<Rec[]>;
  /** 옮긴 뒤 사람이 고친 줄 key(넣기·고치기·지우기·되돌리기에서 건드리지 않는다) */
  touched(kind: Kind): Promise<Set<string>>;
  /** 넣거나 고치기(key 로 찾음, 옮긴 표시를 남김) */
  upsert(kind: Kind, recs: Rec[]): Promise<void>;
  /** 옮긴 줄 지우기 */
  remove(kind: Kind, keys: string[]): Promise<void>;
  /** 문항별상세를 이렇게 쓰면 문항 줄·점수 줄이 몇 개 바뀌는지(읽기만). 메모리 DB 에는 그 줄이 없어 비움 */
  detailPlan?(put: Rec[], del: string[]): Promise<DetailImpact>;
  /** 건너뛰는 상세(skip) 때문에 문항이 두 줄로 남는 수(읽기만). now = detailPlan 의 결과 */
  splitLeft?(put: Rec[], del: string[], skip: Rec[], now: DetailImpact): Promise<SplitLeft>;
  /** 이 트랜잭션에서 실제로 바뀐 수 */
  detailDone?(): Promise<DetailImpact>;
}
/** 대상 DB. transaction(fn, commit): fn 이 끝나면 commit 이 true 일 때만 반영, 아니면 되돌림. fn 이 던지면 늘 되돌림 */
export interface DiagStore {
  transaction<T>(fn: (tx: DiagTx) => Promise<T>, commit: boolean): Promise<T>;
}

const MAX_KEYS = 50;
export interface KindPlan { kind: Kind; label: string; source: number; target: number; insert: number; update: number; same: number; remove: number; skip: number; skip_keys: string[] }
export interface DiagPlan { kinds: KindPlan[]; total: { insert: number; update: number; same: number; remove: number; skip: number }; /** 문항별상세가 바꾸는 문항 줄·점수 줄 수(diag_details.ts) */ details?: DetailImpact; /** 건너뛰는 응시 때문에 문항이 두 줄로 남는 수 */ left_split?: SplitLeft }
interface Work { plan: KindPlan; put: Rec[]; del: string[]; /** 건너뛰는 줄(원본에 있는 것) */ skipped: Rec[]; touched: Set<string> }

async function work(tx: DiagTx, kind: Kind, src: Rec[]): Promise<Work> {
  const [tgt, touched] = [await tx.read(kind), await tx.touched(kind)];
  const sf = await fingerprints(src, kind), tf = await fingerprints(tgt, kind);
  const put: Rec[] = [], del: string[] = [], skip: string[] = [], skipped: Rec[] = [];
  let insert = 0, update = 0, same = 0;
  for (const r of src) {
    const t = tf.get(r.key);
    if (t === sf.get(r.key)) { same++; continue; }
    if (touched.has(r.key)) { skip.push(r.key); skipped.push(r); continue; }
    put.push(r);
    if (t === undefined) insert++; else update++;
  }
  for (const k of tf.keys()) {
    if (sf.has(k)) continue;
    if (touched.has(k)) skip.push(k); else del.push(k);
  }
  skip.sort();
  return {
    plan: { kind, label: KIND_LABEL[kind], source: src.length, target: tgt.length, insert, update, same, remove: del.length, skip: skip.length, skip_keys: skip.slice(0, MAX_KEYS) },
    put, del, skipped, touched,
  };
}
const totalOf = (ks: KindPlan[]) => ({
  insert: ks.reduce((a, k) => a + k.insert, 0), update: ks.reduce((a, k) => a + k.update, 0), same: ks.reduce((a, k) => a + k.same, 0),
  remove: ks.reduce((a, k) => a + k.remove, 0), skip: ks.reduce((a, k) => a + k.skip, 0),
});
async function works(tx: DiagTx, src: Records): Promise<Work[]> {
  const out: Work[] = [];
  for (const kind of KINDS) out.push(await work(tx, kind, src[kind]));
  return out;
}

/** 문항별상세 셈: 바뀌는 줄 수(details) · 건너뛰어 두 줄로 남는 수(left_split). 메모리 DB 에는 그 줄이 없어 둘 다 비움 */
async function detailsOf(tx: DiagTx, ws: Work[]): Promise<{ details?: DetailImpact; left_split?: SplitLeft }> {
  const w = ws.find((x) => x.plan.kind === "item_details")!, details = await tx.detailPlan?.(w.put, w.del);
  const left_split = details && await tx.splitLeft?.(w.put, w.del, w.skipped, details);
  return { ...(details ? { details } : {}), ...(left_split ? { left_split } : {}) };
}

/** 미리 보기(쓰지 않음 — 읽기만 하고 늘 되돌림) */
export function planDiag(store: DiagStore, src: Records): Promise<DiagPlan> {
  return store.transaction(async (tx) => {
    const ws = await works(tx, src), ks = ws.map((w) => w.plan);
    return { kinds: ks, total: totalOf(ks), ...await detailsOf(tx, ws) };
  }, false);
}

export interface DiagRun { applied: boolean; plan: DiagPlan; compare: DiagCompareReport; /** 사람이 고쳐 건너뛴 줄 때문에만 다른 key 수(이것 말고 차이가 있으면 멈춤) */ skipped_diff: number }

/** 대조에서 사람이 고친 줄 말고 남은 차이 수 */
async function leftDiff(src: Records, after: Records, ws: Work[]): Promise<{ left: number; skipped: number }> {
  let left = 0, skipped = 0;
  for (const [i, kind] of KINDS.entries()) {
    const sf = await fingerprints(src[kind], kind), tf = await fingerprints(after[kind], kind);
    for (const k of new Set([...sf.keys(), ...tf.keys()])) {
      if (sf.get(k) === tf.get(k)) continue;
      if (ws[i].touched.has(k)) skipped++; else left++;
    }
  }
  return { left, skipped };
}

/** 넣기: plan 대로 쓰고 다시 읽어 전수 대조. 사람이 고친 줄 말고 차이가 있으면 멈춤(되돌려짐). apply 가 아니면 대조까지 하고 되돌림 */
export function runDiag(store: DiagStore, src: Records, apply: boolean): Promise<DiagRun> {
  return store.transaction(async (tx) => {
    const ws = await works(tx, src), det = await detailsOf(tx, ws), details = det.details;
    for (const w of ws) if (w.put.length) await tx.upsert(w.plan.kind, w.put);
    for (const w of [...ws].reverse()) if (w.del.length) await tx.remove(w.plan.kind, w.del);
    // 미리보기에서 알린 수와 실제로 바뀐 수가 다르면(문항 점수 줄이 뜻밖에 지워지는 일 등) 멈추고 되돌린다
    const done = await tx.detailDone?.();
    if (details && JSON.stringify(done) !== JSON.stringify(details)) throw new Error(`문항별상세가 바꾼 줄 수가 미리보기와 달라 멈췄습니다(아무것도 넣지 않음). 미리보기 ${JSON.stringify(details)} · 실제 ${JSON.stringify(done)}`);
    const after = {} as Records;
    for (const kind of KINDS) after[kind] = await tx.read(kind);
    const compare = await compareDiag(src, after);
    const { left, skipped } = await leftDiff(src, after, ws);
    if (left) throw new Error(`넣은 뒤 전수 대조가 맞지 않아 멈췄습니다(차이 ${left}줄 — 아무것도 넣지 않음). ${compare.summary}`);
    const ks = ws.map((w) => w.plan);
    return { applied: apply, plan: { kinds: ks, total: totalOf(ks), ...det }, compare, skipped_diff: skipped };
  }, apply);
}

export interface DiagUndo {
  applied: boolean; removed: Record<string, number>; kept_touched: Record<string, number>;
  /** 남긴 시험지(사람이 고친 것)에 딸린 옮긴 문항·묶음·미디어 — 시험지 단위로 남긴다 */
  kept_with_paper: Record<string, number>; kept_keys: string[];
}
/** 시험지를 남기면 같이 남기는 자식 종류(문항 번호 빈틈·묶음 연결·미디어 연결이 깨지지 않게). 응시는 학생마다 따로라 지운다 */
const PAPER_BODY: readonly Kind[] = ["questions", "bundles", "media"];
/** 되돌리기: 옮긴 줄 가운데 사람이 고치지 않은 것만 지움(뒤 종류부터). 남긴 시험지의 문항·묶음·미디어는 같이 남긴다. apply 가 아니면 되돌림 */
export function undoDiag(store: DiagStore, apply: boolean): Promise<DiagUndo> {
  return store.transaction(async (tx) => {
    const removed: Record<string, number> = {}, kept: Record<string, number> = {}, withPaper: Record<string, number> = {}, keys: string[] = [];
    const keptPapers = new Set([...await tx.touched("papers"), ...await tx.touched("deleted_papers")]);
    for (const kind of [...KINDS].reverse()) {
      const touched = await tx.touched(kind), rows = await tx.read(kind);
      const body = (k: string) => PAPER_BODY.includes(kind) && !touched.has(k) && keptPapers.has(parentKey(kind, k) ?? "");
      const del = rows.map((r) => r.key).filter((k) => !touched.has(k) && !body(k)), keep = rows.map((r) => r.key).filter((k) => touched.has(k));
      const sib = rows.map((r) => r.key).filter(body);
      if (del.length) await tx.remove(kind, del);
      if (del.length) removed[KIND_LABEL[kind]] = del.length;
      if (keep.length) { kept[KIND_LABEL[kind]] = keep.length; keys.push(...keep); }
      if (sib.length) withPaper[KIND_LABEL[kind]] = sib.length;
    }
    return { applied: apply, removed, kept_touched: kept, kept_with_paper: withPaper, kept_keys: keys.sort().slice(0, MAX_KEYS) };
  }, apply);
}

/** 가상 메모리 DB(시험·미리 보기용). touch(kind, key, data) = 사람이 옮긴 줄을 고친 것처럼 */
export function memoryStore() {
  type Row = { data: Record<string, unknown>; touched: boolean };
  let db = new Map<Kind, Map<string, Row>>(KINDS.map((k) => [k, new Map()]));
  const copy = (m: typeof db) => new Map([...m].map(([k, v]) => [k, new Map([...v].map(([kk, r]) => [kk, { data: structuredClone(r.data), touched: r.touched }]))]));
  const store: DiagStore & { rows: (kind: Kind) => Rec[]; touch: (kind: Kind, key: string, data: Record<string, unknown>) => void; commits: number } = {
    commits: 0,
    async transaction(fn, commit) {
      const work = copy(db);
      const tx: DiagTx = {
        read: (kind) => Promise.resolve([...work.get(kind)!].map(([key, r]) => ({ key, data: structuredClone(r.data) }))),
        touched: (kind) => Promise.resolve(new Set([...work.get(kind)!].filter(([, r]) => r.touched).map(([k]) => k))),
        upsert: (kind, recs) => { for (const r of recs) work.get(kind)!.set(r.key, { data: structuredClone(r.data), touched: false }); return Promise.resolve(); },
        remove: (kind, keys) => { for (const k of keys) work.get(kind)!.delete(k); return Promise.resolve(); },
      };
      const out = await fn(tx);
      if (commit) { db = work; store.commits++; }
      return out;
    },
    rows: (kind) => [...db.get(kind)!].map(([key, r]) => ({ key, data: structuredClone(r.data) })),
    touch: (kind, key, data) => { const r = db.get(kind)!.get(key); if (!r) throw new Error("없는 줄"); r.data = data; r.touched = true; },
  };
  return store;
}
