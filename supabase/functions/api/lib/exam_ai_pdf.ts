// 스캔 PDF 바로 분석의 쪽 번호(검수 Rv273 높음 1): 그림을 자를 쪽은 AI 응답 배열의 차례가 아니라 PDF 의 실제 쪽 번호여야 한다.
//   AI 에게 쪽마다 실제 쪽 번호(page_id f<파일>p<쪽>)를 적게 하고, 서버가 PDF 의 쪽 수와 견준다.
//   - 믿음: 모든 쪽 번호가 1 이상 정수 · 서로 다름 · (쪽 수를 알면) 쪽 수 이하 → 쪽 줄 열쇠 = 실제 쪽 번호, 원문에 pdf_page 를 적음
//   - 못 믿음(번호 없음·겹침·범위 밖 — 옛 판 지시문으로 온 응답 포함) → 받은 차례 열쇠 그대로, pdf_page 는 null(그 쪽 그림은 한글 파일에 넣지 않고 개수로 알림)
//   - 빠짐(AI 가 읽지 않은 쪽): 검수 화면이 어느 쪽이 빠졌는지 보인다(문항이 통째로 빠질 수 있음)
//   쪽 수 세기는 PDF 쪽 나무 /Type /Pages 의 /Count 가운데 가장 큰 값(맨 위). 압축된 객체 묶음(/ObjStm, Flate)도 풀어 본다. 못 찾으면 null(범위 확인만 빠짐 — 화면이 pdf.js 로 다시 봄).
/** 원문에 서버가 적는 칸(AI 가 같은 이름을 써도 덮음) */
export const PDF_PAGE = "pdf_page", PDF_PAGES = "pdf_pages";

const s = (v: unknown, max: number) => (v == null ? "" : String(v).trim().slice(0, max));
const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

/** 여는 << 와 짝인 >> 까지(겹친 사전 포함) */
function dictAround(t: string, at: number): string | null {
  let d = 0, i = at;
  for (; i >= 1; i--) {
    if (t[i] === ">" && t[i - 1] === ">") { d++; i--; } else if (t[i] === "<" && t[i - 1] === "<") { if (d === 0) break; d--; i--; }
  }
  if (i < 1) return null;
  const start = i - 1;
  for (let j = start + 2, e = 0; j < t.length - 1 && j < start + 20000; j++) {
    if (t[j] === "<" && t[j + 1] === "<") { e++; j++; } else if (t[j] === ">" && t[j + 1] === ">") { if (e === 0) return t.slice(start, j + 2); e--; j++; }
  }
  return null;
}
function maxCount(t: string): number {
  let best = 0;
  for (const m of t.matchAll(/\/Type\s*\/Pages(?![A-Za-z])/g)) {
    const d = dictAround(t, m.index!);
    const c = d ? Number(d.match(/\/Count\s+(\d+)/)?.[1] ?? 0) : 0;
    if (c > best && c < 100000) best = c;
  }
  return best;
}
async function inflate(b: Uint8Array): Promise<string | null> {
  try {
    const out = await new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
    return latin1(new Uint8Array(out));
  } catch { return null; }
}

/** PDF 의 쪽 수(못 찾으면 null). 압축 객체 묶음은 50개·묶음당 5MB 까지만 본다 */
export async function pdfPageCount(b: Uint8Array): Promise<number | null> {
  const t = latin1(b);
  let best = maxCount(t), seen = 0;
  for (const m of t.matchAll(/stream\r?\n/g)) {
    if (seen >= 50) break;
    const head = t.slice(Math.max(0, m.index! - 600), m.index!);
    const obj = head.slice(head.lastIndexOf(" obj"));
    if (!/\/ObjStm/.test(obj) || !/\/FlateDecode/.test(obj) || /\/DecodeParms/.test(obj)) continue;
    const from = m.index! + m[0].length, len = obj.match(/\/Length\s+(\d+)\s*(?:\/|>>)/)?.[1];
    // 길이가 바로 적혀 있으면 그만큼, 아니면 endstream 앞 줄바꿈을 뺀 데까지(뒤에 남는 바이트가 있으면 풀기가 실패)
    let end = len ? from + Number(len) : t.indexOf("endstream", from);
    if (!len) while (end > from && (t[end - 1] === "\n" || t[end - 1] === "\r")) end--;
    if (end <= from || end > t.length || end - from > 5 * 1024 * 1024) continue;
    seen++;
    const x = await inflate(b.subarray(from, end));
    if (x) best = Math.max(best, maxCount(x));
  }
  return best || null;
}

export interface PdfRead<P> { pages: P[]; nums: number[] | null; why: string }
/** AI 쪽 배열 + PDF 쪽 수 → 차례·실제 쪽 번호(믿을 수 있을 때만). why = 못 믿은 까닭(믿으면 '') */
export function pdfNumbers<P extends { transcript: Record<string, unknown> }>(pages: P[], count: number | null): PdfRead<P> {
  const raw = pages.map((p) => s(p.transcript.page_id, 40).match(/p?(\d+)\s*$/)?.[1]);
  const no = raw.map((x) => (x ? Number(x) : NaN));
  const why = no.some((n) => !Number.isInteger(n) || n < 1 || n > 999) ? "쪽 번호 없음" : new Set(no).size !== no.length ? "쪽 번호 겹침"
    : count != null && no.some((n) => n > count) ? `PDF 쪽 수(${count}) 밖의 쪽 번호` : "";
  if (why) return { pages, nums: null, why };
  const order = pages.map((p, i) => ({ p, n: no[i] })).sort((a, b) => a.n - b.n);
  return { pages: order.map((x) => x.p), nums: order.map((x) => x.n), why: "" };
}

/** 검수 화면용: 파일마다 AI 가 읽지 않은 쪽(쪽 수를 모르면 읽은 쪽 사이 빈 번호만) · 쪽 번호를 믿지 못한 파일 */
export function pdfGaps(rows: { file: number; page: unknown; pages: unknown }[]): { file: number; missing: number[]; pages: number | null; untrusted: boolean }[] {
  const by = new Map<number, typeof rows>();
  for (const r of rows) by.set(r.file, [...(by.get(r.file) ?? []), r]);
  const out = [];
  for (const [file, rs] of [...by].sort((a, b) => a[0] - b[0])) {
    const nums = rs.map((r) => (typeof r.page === "number" ? r.page : null));
    const total = rs.map((r) => (typeof r.pages === "number" ? r.pages : null)).find((x) => x != null) ?? null;
    if (nums.some((n) => n == null)) { out.push({ file, missing: [], pages: total, untrusted: true }); continue; }
    const have = new Set(nums as number[]), top = total ?? Math.max(...have), missing: number[] = [];
    for (let n = 1; n <= top; n++) if (!have.has(n)) missing.push(n);
    if (missing.length) out.push({ file, missing, pages: total, untrusted: false });
  }
  return out;
}
