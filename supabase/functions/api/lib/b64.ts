// 바이트 → base64. 글자 자리를 바이트 배열에 먼저 채우고 한 번에 글자로 바꾼다 — 조각마다 글자로 바꾸던 앞 코드는 18MB PDF 에 3초 가까이 계산해
//   서버 함수의 계산 시간 한도(2초)를 넘을 수 있었다. 결과는 앞 코드와 글자까지 같다(tests/server/b64_test.ts).
const ABC = new TextEncoder().encode("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/");
export function encodeBase64(b: Uint8Array): string {
  const out = new Uint8Array(Math.ceil(b.length / 3) * 4).fill(61); // 61 = '=' (끝의 모자란 자리)
  const full = b.length - b.length % 3;
  let i = 0, j = 0;
  for (; i < full; i += 3) {
    const n = b[i] << 16 | b[i + 1] << 8 | b[i + 2];
    out[j++] = ABC[n >> 18];
    out[j++] = ABC[n >> 12 & 63];
    out[j++] = ABC[n >> 6 & 63];
    out[j++] = ABC[n & 63];
  }
  if (i < b.length) { // 남은 1 · 2바이트
    const n = b[i] << 16 | (b[i + 1] ?? 0) << 8;
    out[j++] = ABC[n >> 18];
    out[j++] = ABC[n >> 12 & 63];
    if (i + 1 < b.length) out[j] = ABC[n >> 6 & 63];
  }
  return new TextDecoder().decode(out);
}
