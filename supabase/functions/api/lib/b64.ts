// 바이트 → base64 (큰 파일도 한 번에 문자열로 만들지 않게 나눠서 바꾼다)
export function encodeBase64(b: Uint8Array): string {
  let out = "";
  const step = 8192 * 3; // 3의 배수라 조각 사이에 '=' 가 끼지 않는다
  for (let i = 0; i < b.length; i += step) out += btoa(String.fromCharCode(...b.subarray(i, i + step)));
  return out;
}
