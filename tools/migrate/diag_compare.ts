// 온라인 진단 옛 자료 이관 뒤 전수 대조(읽기만). 설계 Dg8 4-5 ⑤, 대조표 55 15절.
//   원본 쪽 = diag_sheet.ts parseDiag 의 14종 줄(정규화 뒤). 대상 쪽 = W-HUB 에서 다시 읽어 같은 꼴(Records)로 만든 줄(읽는 일은 명령 줄 diag.ts 몫).
//   ① 14종마다 개수와 줄(key)마다 내용 지문(sha256, 칸 이름 차례를 고정한 JSON). 원본에만(missing) · 대상에만(extra) · 지문 다름(differ).
//   ② 시험지마다 총점 합·만점 합(응시 줄), 문항 배점 합 — 개수가 같아도 값이 섞이면 드러나게.
//   대상에 그 종류가 아예 없으면(undefined) '대조 안 함'. 결과: 다름(차이 하나라도) · 부분(차이 없음, 대조 안 한 종류 있음) · 같음(14종 전부 같음).
//   ok 는 '같음'일 때만 true.
// 출력에는 개수·합계·지문·줄 key(옛 ID·시트 행 번호)만 넣는다(학생 이름·점수 값·코멘트 글 없음). 아무것도 쓰지 않는다.
import { KIND_LABEL, type Kind, KINDS, type Rec, type Records } from "./diag_sheet.ts";

const MAX_KEYS = 50;

/** 칸 이름 차례를 고정한 JSON(같은 값이면 늘 같은 글자). undefined 칸은 뺀다. 숫자가 아닌 수(NaN 등)는 멈춤 */
export function canonical(v: unknown): string {
  if (v === null || typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
  if (typeof v === "number") { if (!Number.isFinite(v)) throw new Error("대조 지문: 숫자가 아닌 수가 있습니다."); return JSON.stringify(Object.is(v, -0) ? 0 : v); }
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? "null" : canonical(x))).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  throw new Error("대조 지문: 읽을 수 없는 값이 있습니다.");
}

export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 줄마다 지문 */
export async function fingerprints(list: Rec[], kind: Kind): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (const r of list) {
    if (m.has(r.key)) throw new Error(`대조: ${KIND_LABEL[kind]} 에 같은 key 가 두 번 있습니다(${r.key}).`);
    m.set(r.key, await sha256(canonical(r.data)));
  }
  return m;
}

export interface KindDiff {
  kind: Kind; label: string; source: number; target: number | null;
  missing: string[]; extra: string[]; differ: string[]; missing_n: number; extra_n: number; differ_n: number; same: boolean | null;
}
export interface SumDiff { paper: string; what: string; source: number; target: number }
export interface DiagCompareReport {
  result: "같음" | "부분" | "다름"; ok: boolean; summary: string;
  kinds: KindDiff[]; sums: SumDiff[]; not_checked: string[];
  /** 원본 쪽 전체 지문(종류마다 key 차례로 이은 지문의 sha256) — 다시 돌려도 같은지 보는 데 씀 */
  source_digest: Record<Kind, string>;
}

/** 시험지마다 합계(응시 총점·만점, 문항 배점) */
export function paperSums(rs: Partial<Records>): Map<string, number> {
  const m = new Map<string, number>(), add = (k: string, v: unknown) => { if (typeof v === "number") m.set(k, (m.get(k) ?? 0) + v); else m.set(k, m.get(k) ?? 0); };
  for (const a of rs.attempts ?? []) { add(`${a.data.paper}\u0000응시 총점 합`, a.data.total); add(`${a.data.paper}\u0000응시 만점 합`, a.data.max); }
  for (const q of rs.questions ?? []) add(`${q.data.paper}\u0000문항 배점 합`, q.data.score);
  return m;
}

async function digestOf(fp: Map<string, string>): Promise<string> {
  return await sha256([...fp.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}\t${v}`).join("\n"));
}

/** 원본(정규화 뒤) ↔ 대상 전수 대조 */
export async function compareDiag(source: Records, target: Partial<Records>): Promise<DiagCompareReport> {
  const kinds: KindDiff[] = [], not_checked: string[] = [];
  const source_digest = {} as Record<Kind, string>;
  for (const kind of KINDS) {
    const sf = await fingerprints(source[kind], kind);
    source_digest[kind] = await digestOf(sf);
    const tl = target[kind];
    if (tl === undefined) {
      not_checked.push(`${KIND_LABEL[kind]}: 대상 쪽을 읽지 않음`);
      kinds.push({ kind, label: KIND_LABEL[kind], source: sf.size, target: null, missing: [], extra: [], differ: [], missing_n: 0, extra_n: 0, differ_n: 0, same: null });
      continue;
    }
    const tf = await fingerprints(tl, kind);
    const missing = [...sf.keys()].filter((k) => !tf.has(k)).sort();
    const extra = [...tf.keys()].filter((k) => !sf.has(k)).sort();
    const differ = [...sf.keys()].filter((k) => tf.has(k) && tf.get(k) !== sf.get(k)).sort();
    kinds.push({
      kind, label: KIND_LABEL[kind], source: sf.size, target: tf.size,
      missing: missing.slice(0, MAX_KEYS), extra: extra.slice(0, MAX_KEYS), differ: differ.slice(0, MAX_KEYS),
      missing_n: missing.length, extra_n: extra.length, differ_n: differ.length,
      same: missing.length === 0 && extra.length === 0 && differ.length === 0,
    });
  }
  const sums: SumDiff[] = [];
  if (target.attempts !== undefined && target.questions !== undefined) {
    const a = paperSums(source), b = paperSums(target);
    for (const k of [...new Set([...a.keys(), ...b.keys()])].sort()) {
      const [paper, what] = k.split("\u0000"), x = a.get(k) ?? 0, y = b.get(k) ?? 0;
      if (Math.abs(x - y) > 1e-6) sums.push({ paper, what, source: x, target: y });
    }
  } else not_checked.push("시험지마다 합계: 대상 쪽 응시 줄·문항을 읽지 않음");
  const bad = kinds.some((k) => k.same === false) || sums.length > 0;
  const result = bad ? "다름" : not_checked.length ? "부분" : "같음";
  const summary = `${result} — ` + kinds.map((k) => `${k.label} ${k.source}/${k.target ?? "-"}${k.same === false ? "✗" : ""}`).join(" · ");
  return { result, ok: result === "같음", summary, kinds, sums, not_checked, source_digest };
}

/** 보고 글(사람이 읽음). 개수·key·합계만 */
export function reportLines(r: DiagCompareReport): string[] {
  const out = [`대조 결과: ${r.summary}`];
  for (const k of r.kinds) {
    if (k.same !== false) continue;
    out.push(`- ${k.label}: 원본 ${k.source} · 대상 ${k.target} · 원본에만 ${k.missing_n} · 대상에만 ${k.extra_n} · 지문 다름 ${k.differ_n}`);
    for (const [t, l] of [["원본에만", k.missing], ["대상에만", k.extra], ["지문 다름", k.differ]] as const) if (l.length) out.push(`  ${t}: ${l.join(", ")}`);
  }
  for (const s of r.sums) out.push(`- 합계 다름: ${s.paper} ${s.what}`);
  for (const n of r.not_checked) out.push(`- 대조 안 함: ${n}`);
  return out;
}
