// 원본 내신 서버 함수(School Record 프로젝트 함수 naesin 배포본 index.ts)에서 문항 분석 서버 전용 줄을 그대로 떼어 paper_server_original.ts 를 만든다. 5-D 검수 M-1·M-2.
// 쓰는 법: node tests/server/wnaesin/make_paper_server_original.mjs <내려받은 naesin index.ts> tests/server/wnaesin/paper_server_original.ts
//   (내려받기는 읽기 전용 `supabase functions download naesin --use-api`, 원본 접속 정보는 원장님 비밀 저장소 — 이 저장소에는 넣지 않는다)
// 파일 sha256 이 아래(53번 §0 의 판, 996줄)와 다르면 멈춘다. 끼운 것은 아래 표시한 대역(fail)·함수 머리·export 뿐.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const SHA = "2324746f700ef7405d0382ab5bc6981c217a9a968966c0212734314d7e332189";
const [src, out] = process.argv.slice(2);
const buf = readFileSync(src);
const sha = createHash("sha256").update(buf).digest("hex");
if (sha !== SHA) { console.error(`원본 sha256 이 다릅니다: ${sha} (기대 ${SHA})`); process.exit(1); }
const L = buf.toString("utf8").split("\n");
const take = (a, b = a) => L.slice(a - 1, b).join("\n");
const expect = { 71: "const str", 98: "function curOf", 100: "function tagUnits", 106: "return qs;", 107: "}", 219: "const prompt = `당신은 한국어 맞춤법 검사기입니다.", 228: "입력: ${JSON.stringify(items)}`;",
  235: "body: JSON.stringify({ contents:", 236: "generationConfig:", 243: "let fixes: any[] = [];", 247: ".filter((f) => f.wrong", 414: "const items = list.map(" };
for (const [n, s] of Object.entries(expect)) if (!L[Number(n) - 1].trimStart().startsWith(s)) { console.error(`L${n} 이 '${s}' 로 시작하지 않습니다.`); process.exit(1); }
// 요청 본문: L235~L236 의 JSON.stringify( … ) 안쪽 객체 글자
const body = take(235, 236).trim().replace(/^body: JSON\.stringify\(/, "").replace(/\),$/, "");
if (!body.startsWith("{ contents:") || !body.endsWith("} }")) { console.error("L235~L236 요청 본문 모양이 다릅니다."); process.exit(1); }
const parts = [
`// 원본 내신 서버 함수 naesin 배포본(index.ts 996줄, sha256 ${SHA}) 의 문항 분석 서버 전용 줄 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
//   L71 str · L98~L107 curOf·tagUnits(단원 개정 표시) · L219~L228 geminiCheck 지시문 · L235~L236 요청 본문 · L243~L247 결과 읽기·거르기 · L414 받은 칸 거르기.
// 줄은 tests/server/wnaesin/make_paper_server_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 대역·함수 머리·export 뿐.
// deno-lint-ignore-file
// ---- 대역: 원본 fail(오류 던지기) ----
const fail = (m: string): never => { throw new Error(m); };
// ---- 원본 줄 ----`,
take(71), take(98), take(100, 107),
`export function promptOf(items: unknown) {`, take(219, 228), `  return prompt;
}
export const bodyOf = (prompt: string) => (${body});
export function fixesOf(text: string, items: { id: string; text: string }[]) {
  // deno-lint-ignore no-explicit-any`, take(243, 247), `}
export function itemsOf(list: unknown[]) {`, take(414), `  return items;
}
export { curOf, str, tagUnits };
`];
writeFileSync(out, parts.join("\n"));
console.log(`만듦: ${out}`);
