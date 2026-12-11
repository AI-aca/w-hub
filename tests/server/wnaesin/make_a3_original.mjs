// 원본 wnaesin index.html 에서 아직 대조 시험이 없던 줄을 그대로 떼어 a3_original.js 를 만든다(손으로 옮겨 적지 않음, 품질 A3).
//   성적 입력 아래 요약줄(L2349~L2351 + L2362 의 rsum 글자) · 존칭·오타 고침 적용(L1315~L1316) · 리포트 PDF·PNG 파일 이름(L1735·L1742) ·
//   우수자 이미지 파일 이름(L2809·L2820).
// 쓰는 법: node tests/server/wnaesin/make_a3_original.mjs <받은 wnaesin index.html> tests/server/wnaesin/a3_original.js
//   받기: gh api -H "Accept: application/vnd.github.raw" "repos/AI-aca/wnaesin/contents/index.html?ref=main"
// 원본 파일의 git blob 이 아래 BLOB(2385805 판)과 다르면 멈춘다(원본이 바뀌었으면 대조표 53번부터 다시 맞춘다).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const BLOB = "e6137e0e66ff0b0e63811edbc71c5c534baa8d0e";
const [src, out] = process.argv.slice(2);
const buf = Buffer.from(readFileSync(src, "utf8").replace(/\r\n/g, "\n"), "utf8");
const blob = createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
if (blob !== BLOB) { console.error(`원본 blob 이 다릅니다: ${blob} (기대 ${BLOB})`); process.exit(1); }
const L = buf.toString("utf8").split("\n");
const take = (a, b = a) => L.slice(a - 1, b).join("\n");
const expect = { 2131: "const rValid", 1315: "const t = byId[f.id], cur = t.get(), i = cur.indexOf(f.wrong);", 1316: "if (i >= 0) { t.set(",
  2349: "const scored = vis.filter(", 2350: "const nums = scored.map(", 2351: "const avg = nums.length ?", 2809: "const base = `${S.year}학년도_" };
for (const [n, s] of Object.entries(expect)) if (!L[Number(n) - 1].trimStart().startsWith(s)) { console.error(`L${n} 이 '${s}' 로 시작하지 않습니다.`); process.exit(1); }
const one = (n, re, what) => { const m = L[n - 1].match(re); if (!m) { console.error(`L${n} 에서 ${what} 를 찾지 못했습니다.`); process.exit(1); } return m[1]; };
const rsum = one(2362, /(<div class="rsum">.*?<\/div>)/, "요약줄 글자");
const pdf = one(1735, /savePaperPdf\(S\.rpExport, (`[^`]*`)\)/, "PDF 파일 이름");
const png = one(1742, /savePaperImage\(S\.rpExport, (`[^`]*`)\)/, "PNG 파일 이름");
const hoName = one(2820, /a\.download = (`[^`]*`\.replace\([^;]*\));/, "우수자 파일 이름");
const parts = [
`// 원본 wnaesin 함수 줄 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다). 품질 A3.
// 출처: GitHub AI-aca/wnaesin main 2385805 index.html (git blob ${BLOB})
//   L2131 rValid · L2349~L2351 성적 입력 요약 대상·평균 · L2362 요약줄(rsum) 글자 · L1315~L1316 고침 적용 · L1735·L1742 리포트 파일 이름 · L2809·L2820 우수자 파일 이름.
// 줄은 tests/server/wnaesin/make_a3_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 감싸는 함수·export 뿐.
// deno-lint-ignore-file
// ---- 원본 줄 ----`,
take(2131),
`// ---- 감싸는 함수: 성적 입력 요약줄(L2349~L2351 줄 그대로 + L2362 의 rsum 글자 그대로). vis = 화면에 보이는 줄({ id, f: { score, status } }) ----
export function inputSum(vis) {
${take(2349, 2351)}
  return \`${rsum}\`;
}
// ---- 감싸는 함수: 고침 하나 적용(L1315~L1316 줄 그대로). 처음 나온 곳이 없으면 null ----
export function spApply(text, f) {
  const byId = { x: { get: () => text, set: (v) => { text = v; } } }; let n = 0;
  f = { ...f, id: "x" };
${take(1315, 1316)}
  return n ? text : null;
}
// ---- 감싸는 함수: 리포트 파일 이름(L1735·L1742 글자 그대로). S = 화면 상태, sc = 고른 학교 ----
export const reportPdfName = (S, sc) => ${pdf};
export const reportPngName = (S, sc) => ${png};
// ---- 감싸는 함수: 우수자 이미지 파일 이름(L2809 줄 그대로 + L2820 의 이름 글자 그대로) ----
export function honorName(S, R, label) {
${take(2809)}
  return ${hoName};
}
export { rValid };
`];
writeFileSync(out, parts.join("\n"));
console.log(`만듦: ${out}`);
