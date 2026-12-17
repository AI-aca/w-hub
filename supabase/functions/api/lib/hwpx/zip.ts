// HWPX 용 ZIP 쓰기·읽기(외부 도구 없이, Uint8Array 만 — 브라우저·Deno 공용).
// 쓰기는 압축하지 않는 표준 ZIP(STORE). 첫 항목은 mimetype(압축 안 함·여분 칸 없음)이어야 한글이 HWPX 로 알아본다.
// 원본(파이썬 zipfile)은 XML 을 DEFLATE 로 줄였지만, 동기 함수로 쓰려고 STORE 만 쓴다(일부러 다름 — 크기만 커지고 내용은 같다).
// 읽기는 이 파일이 만든 STORE ZIP 을 다시 열어 검사하는 데만 쓴다(DEFLATE 항목은 이름만 알려 주고 내용은 null).

let table: Uint32Array | null = null;
export function crc32(b: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry { name: string; data: Uint8Array }

const enc = new TextEncoder();
// DOS 날짜·시각: 1980-01-01 00:00 으로 고정(같은 자료면 같은 바이트)
const DOS_TIME = 0, DOS_DATE = 0x21;

class Out {
  private parts: Uint8Array[] = [];
  size = 0;
  u16(v: number) { this.bytes(new Uint8Array([v & 0xff, (v >>> 8) & 0xff])); }
  u32(v: number) { this.bytes(new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff])); }
  bytes(b: Uint8Array) { this.parts.push(b); this.size += b.length; }
  join(): Uint8Array {
    const r = new Uint8Array(this.size);
    let o = 0;
    for (const p of this.parts) { r.set(p, o); o += p.length; }
    return r;
  }
}

/** 항목들을 순서대로 담은 ZIP(STORE). 이름에 ASCII 밖 글자가 있을 때만 UTF-8 표시(플래그 0x0800) — 파이썬 zipfile 과 같게(mimetype 은 0) */
export function zipStore(files: ZipEntry[]): Uint8Array {
  const out = new Out(), cen = new Out();
  for (const f of files) {
    const name = enc.encode(f.name), flag = name.some((x) => x > 0x7f) ? 0x0800 : 0, crc = crc32(f.data), n = f.data.length, off = out.size;
    out.u32(0x04034b50); out.u16(20); out.u16(flag); out.u16(0); out.u16(DOS_TIME); out.u16(DOS_DATE);
    out.u32(crc); out.u32(n); out.u32(n); out.u16(name.length); out.u16(0);
    out.bytes(name); out.bytes(f.data);
    cen.u32(0x02014b50); cen.u16(20); cen.u16(20); cen.u16(flag); cen.u16(0); cen.u16(DOS_TIME); cen.u16(DOS_DATE);
    cen.u32(crc); cen.u32(n); cen.u32(n); cen.u16(name.length); cen.u16(0); cen.u16(0); cen.u16(0); cen.u16(0);
    cen.u32(0); cen.u32(off); cen.bytes(name);
  }
  const cenOff = out.size, cenBytes = cen.join();
  out.bytes(cenBytes);
  out.u32(0x06054b50); out.u16(0); out.u16(0); out.u16(files.length); out.u16(files.length);
  out.u32(cenBytes.length); out.u32(cenOff); out.u16(0);
  return out.join();
}

export interface ZipItem { name: string; method: number; data: Uint8Array | null; crcOk: boolean; localOffset: number; extraLen: number }

/** ZIP 목록을 중앙 목록에서 읽는다(순서 그대로). STORE 항목만 내용과 CRC 를 확인한다. 모양이 틀리면 Error */
export function zipRead(b: Uint8Array): ZipItem[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const dec = new TextDecoder();
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("ZIP 끝 표시가 없습니다");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const items: ZipItem[] = [];
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("ZIP 중앙 목록이 깨졌습니다");
    const method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (dv.getUint32(off, true) !== 0x04034b50) throw new Error(`ZIP 항목 머리가 깨졌습니다: ${name}`);
    const lx = dv.getUint16(off + 28, true), start = off + 30 + dv.getUint16(off + 26, true) + lx;
    const data = method === 0 ? b.slice(start, start + csize) : null;
    items.push({ name, method, data, crcOk: data ? crc32(data) === crc : false, localOffset: off, extraLen: lx });
  }
  return items;
}
