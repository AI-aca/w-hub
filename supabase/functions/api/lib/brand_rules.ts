// 로고 자리(core.brand_assets)가 받는 그림 규칙 — 서버 areas/brand(brandSave)와 옮기기 도구(tools/migrate 온라인 진단 성적표 배너)가 같이 쓴다.
//   DB·서버 모듈에 닿지 않는 순수 함수(옮기기 도구의 DB 없는 시험이 가져와도 됨). 받는 종류는 PNG·WebP 둘(SVG 는 안에 스크립트가 들어갈 수 있어 받지 않음), 크기는 400KB 까지.
export const MAX_BYTES = 400 * 1024;

/** 파일 머리 바이트로 종류와 가로·세로를 읽는다. PNG·WebP 가 아니면 null */
export function sniff(b: Uint8Array): { mime: "image/png" | "image/webp"; w: number; h: number } | null {
  const u32be = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const ascii = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length >= 24 && b[0] === 0x89 && ascii(1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a && ascii(12, 4) === "IHDR") {
    return { mime: "image/png", w: u32be(16), h: u32be(20) };
  }
  if (b.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const kind = ascii(12, 4);
    if (kind === "VP8X") return { mime: "image/webp", w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === "VP8L" && b[20] === 0x2f) {
      const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { mime: "image/webp", w: 1 + (v & 0x3fff), h: 1 + ((v >>> 14) & 0x3fff) };
    }
    if (kind === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { mime: "image/webp", w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
  }
  return null;
}
