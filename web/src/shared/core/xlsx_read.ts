// 엑셀(.xlsx) 파일 읽기(외부 도구 없이): zip 을 풀어(브라우저 내장 DecompressionStream) 시트마다 칸 값을 2차원 배열로 돌려준다.
// 값: 숫자 칸 = 숫자, 글자 칸(공유 글자·inline·수식 결과 글자) = 글자, 참/거짓 = true/false, 빈칸 = "". 수식은 저장된 결과 값만 읽는다.
// 줄·칸은 A1 부터 센다(행 번호 그대로, 빈 줄도 빈 배열로 둔다 — 단 맨 끝에 붙은 빈 줄은 뺀다). 옛 .xls(바이너리)는 읽지 못한다.
// 줄·칸 한도(XLSX_LIMIT.rows·cols)는 값이 있는 칸에만 건다: 서식만 남은 빈 줄·빈칸이 한도 밖까지 딸려 있어도 내용이 있는 줄까지만 읽는다(4-D).
// 이 파일은 아무것도 가져오지 않는다(화면·시험 어디서나 그대로 돌아가게).
export interface ReadSheet { name: string; rows: (string | number | boolean)[][] }

const dec = new TextDecoder();
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** 읽기 한도(검수 L-2): 넘으면 읽지 않고 알린다. 성적입력 툴 파일은 보통 100KB 안팎, 학생 수백 줄 × 문항 수백 칸 */
export const XLSX_LIMIT = { fileBytes: 20 * 1024 * 1024, entryBytes: 50 * 1024 * 1024, totalBytes: 120 * 1024 * 1024, rows: 10000, cols: 1000, cells: 2_000_000 };
const tooBig = (what: string) => new Error(`엑셀 파일이 너무 큽니다(${what}). 성적입력 탭만 남긴 파일로 다시 고르세요. 아무것도 읽지 않았습니다.`);

/** 압축 풀기: 풀린 크기가 한도를 넘으면 그 자리에서 멈춘다(작은 파일이 수백 MB 로 풀리는 것 막기) */
async function inflate(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) { await reader.cancel(); throw tooBig(`풀린 크기 ${Math.round(limit / 1048576)}MB 넘음`); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let p = 0;
  for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
}

interface Entry { method: number; csize: number; start: number }
/** zip 안 파일 목록(이름 → 위치). 내용은 필요한 것만 get 으로 푼다(압축 안 함 0·deflate 8 만) */
export function unzip(b: Uint8Array): { names: string[]; get: (name: string) => Promise<Uint8Array | null> } {
  if (b.length > XLSX_LIMIT.fileBytes) throw tooBig(`파일 ${Math.round(XLSX_LIMIT.fileBytes / 1048576)}MB 넘음`);
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (u32(b, i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("엑셀(.xlsx) 파일이 아닙니다. 엑셀에서 [다른 이름으로 저장 → Excel 통합 문서(.xlsx)]로 저장한 파일을 고르세요.");
  const n = u16(b, end + 10);
  let p = u32(b, end + 16);
  const map = new Map<string, Entry>();
  for (let k = 0; k < n; k++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) throw new Error("엑셀 파일 목록을 읽지 못했습니다.");
    const method = u16(b, p + 10), csize = u32(b, p + 20), nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32), off = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (off + 30 > b.length) continue;
    map.set(name, { method, csize, start: off + 30 + u16(b, off + 26) + u16(b, off + 28) });
  }
  let total = 0;
  return {
    names: [...map.keys()],
    get: async (name) => {
      const e = map.get(name);
      if (!e) return null;
      const raw = b.subarray(e.start, e.start + e.csize);
      const out = e.method === 0 ? raw : e.method === 8 ? await inflate(raw, XLSX_LIMIT.entryBytes) : null;
      if (out) { total += out.length; if (total > XLSX_LIMIT.totalBytes) throw tooBig(`풀린 크기 합 ${Math.round(XLSX_LIMIT.totalBytes / 1048576)}MB 넘음`); }
      return out;
    },
  };
}

const ent = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-fA-F]+));/g, (_, n: string, d?: string, h?: string) =>
  d ? String.fromCodePoint(Number(d)) : h ? String.fromCodePoint(parseInt(h, 16)) : ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" } as Record<string, string>)[n]);
/** <t> 조각들을 이어 글자 하나로(서식 있는 글자 <r><t> 포함, 읽는 법 <rPh> 는 뺌) */
const textOf = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => ent(m[1] ?? "")).join("");
const colNo = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const attr = (tag: string, a: string) => tag.match(new RegExp(`\\s${a}="([^"]*)"`))?.[1];

function sheetRows(xml: string, shared: string[], name: string): ReadSheet["rows"] {
  const rows: ReadSheet["rows"] = [];
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(rm[1], "r") ?? rows.length + 1) - 1;
    if (!(r >= 0)) throw tooBig(`${name} 탭 줄 번호를 읽지 못함`);
    const row: (string | number | boolean)[] = [];
    let next = 0;
    for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(cm[1], "r"), t = attr(cm[1], "t") ?? "n", body = cm[2] ?? "";
      const ci = ref ? colNo(ref) : next;
      if (!(ci >= 0)) throw tooBig(`${name} 탭 칸 번호를 읽지 못함`);
      next = ci + 1;
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let val: string | number | boolean = "";
      if (t === "s") val = v == null ? "" : shared[Number(v)] ?? "";
      else if (t === "inlineStr") val = textOf(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? "");
      else if (t === "str" || t === "e") val = v == null ? "" : ent(v);
      else if (t === "b") val = v === "1";
      else if (v != null && v !== "") { const n = Number(v); val = Number.isFinite(n) ? n : ent(v); }
      // 한도 밖 칸: 값이 없으면(서식만 남은 빈칸) 건너뛰고, 값이 있으면 읽지 않고 알린다(4-D: 빈 서식 줄·칸 때문에 파일 전체를 거절하지 않게)
      if (r >= XLSX_LIMIT.rows || ci >= XLSX_LIMIT.cols) {
        if (val === "") continue;
        throw tooBig(r >= XLSX_LIMIT.rows ? `${name} 탭 줄 ${XLSX_LIMIT.rows.toLocaleString()}줄 넘음` : `${name} 탭 칸 ${XLSX_LIMIT.cols.toLocaleString()}칸 넘음`);
      }
      while (row.length < ci) row.push("");
      row[ci] = val;
    }
    if (r >= XLSX_LIMIT.rows) continue; // 한도 밖의 빈 줄(서식만 남은 줄)은 버림
    while (rows.length < r) rows.push([]);
    rows[r] = row;
  }
  // 끝에 붙은 빈 줄(서식만 남은 줄)은 뺀다 — 내용이 있는 줄까지만. 빈 줄은 해석(parseTool)에서도 버린다.
  while (rows.length && rows[rows.length - 1].every((x) => x === "")) rows.pop();
  // 빈칸 채우기: 모든 줄을 가장 긴 줄 길이에 맞춘다(원본이 쓰던 엑셀 도구의 defval "" 와 같게)
  let w = 0;
  for (const x of rows) if (x.length > w) w = x.length; // 많은 줄에 펼치기(...)를 쓰면 호출 한도를 넘는다
  if (rows.length * w > XLSX_LIMIT.cells) throw tooBig(`${name} 탭 ${XLSX_LIMIT.cells.toLocaleString()}칸 넘음`);
  return rows.map((x) => { const y = x.slice(); while (y.length < w) y.push(""); return y; });
}

/** .xlsx 내용 → 시트 목록(통합 문서 순서). want 를 주면 이름이 맞는 시트만 푼다(가져오기는 '성적입력'·'성적표 출력' 탭만) */
export async function readXlsx(bytes: Uint8Array, want?: (name: string) => boolean): Promise<ReadSheet[]> {
  const z = unzip(bytes);
  const get = async (p: string) => { const f = await z.get(p); return f ? dec.decode(f) : ""; };
  const wb = await get("xl/workbook.xml");
  if (!wb) throw new Error("엑셀 파일 안의 통합 문서를 찾지 못했습니다. 엑셀 파일(.xlsx)이 맞는지 확인해 주세요.");
  const rels = new Map([...(await get("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], "Id") ?? "", attr(m[0], "Target") ?? ""]));
  const shared = [...(await get("xl/sharedStrings.xml")).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const out: ReadSheet[] = [];
  for (const sm of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = ent(attr(sm[0], "name") ?? ""), rid = attr(sm[0], "r:id") ?? "";
    if (want && !want(name)) continue;
    let target = rels.get(rid) ?? "";
    target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
    out.push({ name, rows: sheetRows(await get(target), shared, name) });
  }
  return out;
}
