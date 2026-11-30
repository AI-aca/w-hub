// 엑셀(.xlsx) 파일 읽기(외부 도구 없이): zip 을 풀어(브라우저 내장 DecompressionStream) 시트마다 칸 값을 2차원 배열로 돌려준다.
// 값: 숫자 칸 = 숫자, 글자 칸(공유 글자·inline·수식 결과 글자) = 글자, 참/거짓 = true/false, 빈칸 = "". 수식은 저장된 결과 값만 읽는다.
// 줄·칸은 A1 부터 센다(행 번호 그대로, 빈 줄도 빈 배열로 둔다). 옛 .xls(바이너리)는 읽지 못한다.
// 이 파일은 아무것도 가져오지 않는다(화면·시험 어디서나 그대로 돌아가게).
export interface ReadSheet { name: string; rows: (string | number | boolean)[][] }

const dec = new TextDecoder();
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** zip 안 파일 목록(이름 → 내용). 압축 안 함(0)·deflate(8)만 */
export async function unzip(b: Uint8Array): Promise<Map<string, Uint8Array>> {
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 66000); i--) if (u32(b, i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("엑셀(.xlsx) 파일이 아닙니다. 구글 시트에서 [파일 → 다운로드 → Microsoft Excel(.xlsx)]로 받은 파일을 고르세요.");
  const n = u16(b, end + 10);
  let p = u32(b, end + 16);
  const out = new Map<string, Uint8Array>();
  for (let k = 0; k < n; k++) {
    if (u32(b, p) !== 0x02014b50) throw new Error("엑셀 파일 목록을 읽지 못했습니다.");
    const method = u16(b, p + 10), csize = u32(b, p + 20), nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32), off = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    const start = off + 30 + u16(b, off + 26) + u16(b, off + 28);
    const raw = b.subarray(start, start + csize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, await inflate(raw));
  }
  return out;
}

const ent = (s: string) => s.replace(/&(lt|gt|quot|apos|amp|#(\d+)|#x([0-9a-fA-F]+));/g, (_, n: string, d?: string, h?: string) =>
  d ? String.fromCodePoint(Number(d)) : h ? String.fromCodePoint(parseInt(h, 16)) : ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" } as Record<string, string>)[n]);
/** <t> 조각들을 이어 글자 하나로(서식 있는 글자 <r><t> 포함, 읽는 법 <rPh> 는 뺌) */
const textOf = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => ent(m[1] ?? "")).join("");
const colNo = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
const attr = (tag: string, a: string) => tag.match(new RegExp(`\\s${a}="([^"]*)"`))?.[1];

function sheetRows(xml: string, shared: string[]): ReadSheet["rows"] {
  const rows: ReadSheet["rows"] = [];
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(rm[1], "r") ?? rows.length + 1) - 1;
    const row: (string | number | boolean)[] = [];
    let next = 0;
    for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(cm[1], "r"), t = attr(cm[1], "t") ?? "n", body = cm[2] ?? "";
      const ci = ref ? colNo(ref) : next;
      next = ci + 1;
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let val: string | number | boolean = "";
      if (t === "s") val = v == null ? "" : shared[Number(v)] ?? "";
      else if (t === "inlineStr") val = textOf(body.match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? "");
      else if (t === "str" || t === "e") val = v == null ? "" : ent(v);
      else if (t === "b") val = v === "1";
      else if (v != null && v !== "") { const n = Number(v); val = Number.isFinite(n) ? n : ent(v); }
      while (row.length < ci) row.push("");
      row[ci] = val;
    }
    while (rows.length < r) rows.push([]);
    rows[r] = row;
  }
  // 빈칸 채우기: 모든 줄을 가장 긴 줄 길이에 맞춘다(원본이 쓰던 엑셀 도구의 defval "" 와 같게)
  const w = Math.max(0, ...rows.map((x) => x.length));
  return rows.map((x) => { const y = x.slice(); while (y.length < w) y.push(""); return y; });
}

/** .xlsx 내용 → 시트 목록(통합 문서 순서) */
export async function readXlsx(bytes: Uint8Array): Promise<ReadSheet[]> {
  const files = await unzip(bytes);
  const get = (p: string) => { const f = files.get(p); return f ? dec.decode(f) : ""; };
  const wb = get("xl/workbook.xml");
  if (!wb) throw new Error("엑셀 통합 문서(workbook)를 찾지 못했습니다.");
  const rels = new Map([...get("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], "Id") ?? "", attr(m[0], "Target") ?? ""]));
  const shared = [...get("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const out: ReadSheet[] = [];
  for (const sm of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = ent(attr(sm[0], "name") ?? ""), rid = attr(sm[0], "r:id") ?? "";
    let target = rels.get(rid) ?? "";
    target = target.startsWith("/") ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
    out.push({ name, rows: sheetRows(get(target), shared) });
  }
  return out;
}
