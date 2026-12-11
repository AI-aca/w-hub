// 원본 wnaesin 함수 줄 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다). 품질 A3.
// 출처: GitHub AI-aca/wnaesin main 2385805 index.html (git blob e6137e0e66ff0b0e63811edbc71c5c534baa8d0e)
//   L2131 rValid · L2349~L2351 성적 입력 요약 대상·평균 · L2362 요약줄(rsum) 글자 · L1315~L1316 고침 적용 · L1735·L1742 리포트 파일 이름 · L2809·L2820 우수자 파일 이름.
// 줄은 tests/server/wnaesin/make_a3_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 감싸는 함수·export 뿐.
// deno-lint-ignore-file
// ---- 원본 줄 ----
const rValid = (r) => r.score !== null && r.score !== "" && r.score !== undefined && (r.status || "정상") === "정상";
// ---- 감싸는 함수: 성적 입력 요약줄(L2349~L2351 줄 그대로 + L2362 의 rsum 글자 그대로). vis = 화면에 보이는 줄({ id, f: { score, status } }) ----
export function inputSum(vis) {
  const scored = vis.filter((r) => r.id && rValid({ score:r.f.score, status:r.f.status }));
  const nums = scored.map((r) => Number(r.f.score));
  const avg = nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1) : "-";
  return `<div class="rsum">입력 <b>${vis.filter((r) => r.id).length}</b>명 · 응시 <b>${scored.length}</b>명 · 평균 <b>${avg}</b> · 만점 <b>${nums.filter((n) => n >= 100).length}</b> · 90점 이상 <b>${nums.filter((n) => n >= 90).length}</b></div>`;
}
// ---- 감싸는 함수: 고침 하나 적용(L1315~L1316 줄 그대로). 처음 나온 곳이 없으면 null ----
export function spApply(text, f) {
  const byId = { x: { get: () => text, set: (v) => { text = v; } } }; let n = 0;
  f = { ...f, id: "x" };
    const t = byId[f.id], cur = t.get(), i = cur.indexOf(f.wrong);
    if (i >= 0) { t.set(cur.slice(0, i) + f.right + cur.slice(i + f.wrong.length)); n++; }
  return n ? text : null;
}
// ---- 감싸는 함수: 리포트 파일 이름(L1735·L1742 글자 그대로). S = 화면 상태, sc = 고른 학교 ----
export const reportPdfName = (S, sc) => `${S.year}학년도_${sc?.name || ""}_${S.grade}학년_${S.sem}학기_${S.term}_${S.subject}.pdf`;
export const reportPngName = (S, sc) => `${S.year}학년도_${sc?.name || ""}_${S.grade}학년_${S.sem}학기_${S.term}_${S.subject}.png`;
// ---- 감싸는 함수: 우수자 이미지 파일 이름(L2809 줄 그대로 + L2820 의 이름 글자 그대로) ----
export function honorName(S, R, label) {
  const base = `${S.year}학년도_${R.sem}학기_${R.term}_내신우수_${S.subject}`;
  return `${base}_${label}.png`.replace(/[\\/:*?"<>|]/g, "_");
}
export { rValid };
