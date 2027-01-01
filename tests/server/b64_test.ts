// lib/b64.ts encodeBase64: 빠르게 바꾼 코드가 앞 코드(아래 before — 그대로 둠)와 글자까지 같은지. DB 가 필요 없다.
import { strictEqual } from "node:assert";
import { encodeBase64 } from "../../supabase/functions/api/lib/b64.ts";

function before(b: Uint8Array): string {
  let out = "";
  const step = 8192 * 3; // 3의 배수라 조각 사이에 '=' 가 끼지 않는다
  for (let i = 0; i < b.length; i += step) out += btoa(String.fromCharCode(...b.subarray(i, i + step)));
  return out;
}
function random(n: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(i + 65536, n)));
  return b;
}

Deno.test("base64: 길이 0 ~ 300바이트 모두 앞 코드와 같음(끝의 = · == 포함)", () => {
  const tail = new Set<string>();
  for (let n = 0; n <= 300; n++) {
    for (const b of [random(n), new Uint8Array(n), new Uint8Array(n).fill(255)]) {
      const s = encodeBase64(b);
      strictEqual(s, before(b), `${n}바이트`);
      tail.add(/=*$/.exec(s)![0]);
    }
  }
  strictEqual([...tail].sort().join(","), ",=,==");
});

Deno.test("base64: 1MB 무작위(나머지 0 · 1 · 2)와 큰 배열의 한 조각도 앞 코드와 같음", () => {
  for (const n of [1024 * 1024 - 1, 1024 * 1024, 1024 * 1024 + 1]) {
    const b = random(n);
    strictEqual(encodeBase64(b) === before(b), true, `${n}바이트`);
  }
  const big = random(70_000), part = big.subarray(13, 60_007); // 앞이 잘린 조각(byteOffset)
  strictEqual(encodeBase64(part) === before(part), true, "조각");
});
