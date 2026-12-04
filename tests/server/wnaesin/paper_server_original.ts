// 원본 내신 서버 함수 naesin 배포본(index.ts 996줄, sha256 2324746f700ef7405d0382ab5bc6981c217a9a968966c0212734314d7e332189) 의 문항 분석 서버 전용 줄 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
//   L71 str · L98~L107 curOf·tagUnits(단원 개정 표시) · L219~L228 geminiCheck 지시문 · L235~L236 요청 본문 · L243~L247 결과 읽기·거르기 · L414 받은 칸 거르기.
// 줄은 tests/server/wnaesin/make_paper_server_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 대역·함수 머리·export 뿐.
// deno-lint-ignore-file
// ---- 대역: 원본 fail(오류 던지기) ----
const fail = (m: string): never => { throw new Error(m); };
// ---- 원본 줄 ----
const str = (v: unknown, max = 5000) => (v == null ? "" : String(v)).trim().slice(0, max);
function curOf(year: number, grade: number) { return year - grade >= 2024 ? "22개정" : "15개정"; }
function tagUnits(qs: Record<string, unknown>[] | null, year: number, grade: number) {
  const tag = ` (${curOf(year, grade)})`;
  for (const q of qs ?? []) {
    const u = String(q.unit ?? "").trim();
    if (/^\[(중|고)[1-3]\]/.test(u) && !/\((15|22)개정\)$/.test(u)) q.unit = u + tag;
  }
  return qs;
}
export function promptOf(items: unknown) {
  const prompt = `당신은 한국어 맞춤법 검사기입니다. 아래 JSON 배열의 각 text에서 맞춤법 오류와 오타만 찾으세요.
규칙:
- 띄어쓰기는 지적하지 마세요.
- 수식, 기호, 숫자, 영어 단어·문장, 고유명사, 줄임말, 학교·교재 이름은 건드리지 마세요.
- 문체·표현 개선, 문장 다듬기는 하지 마세요. 한글 맞춤법·표준어 규정상 확실한 오류와 글자 오타만.
- 단, honor가 true인 항목(총평)은 존댓말(합쇼체)이 아닌 문장 끝맺음도 모두 찾아 합쇼체로 바꾸세요. 반말(예: 느렸다→느렸습니다, 문제이다→문제입니다, 대비해야 한다→대비해야 합니다, 있었다→있었습니다)과 개조식 '~임/~함/~음/~됨'(예: 문제임→문제입니다, 필요함→필요합니다, 높음→높습니다, 출제됨→출제되었습니다) 모두 해당합니다. 이때 reason은 "존칭"으로 쓰세요. 이미 '~습니다/~ㅂ니다/~요'로 끝난 문장은 그대로 두세요.
- reason은 15자 이내로 짧게.
- wrong은 text 안에 그대로 있는 최소 부분(단어 단위), right는 고친 표현.
결과는 JSON만: {"fixes":[{"id":"...","wrong":"...","right":"...","reason":"짧은 이유"}]}. 없으면 {"fixes":[]}.
입력: ${JSON.stringify(items)}`;
  return prompt;
}
export const bodyOf = (prompt: string) => ({ contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0, thinkingConfig: { thinkingLevel: "low" } } });
export function fixesOf(text: string, items: { id: string; text: string }[]) {
  // deno-lint-ignore no-explicit-any
    let fixes: any[] = [];
    try { fixes = JSON.parse(text).fixes ?? []; } catch { fail("오타 점검 결과를 읽지 못했습니다."); }
    const byId = new Map(items.map((x) => [x.id, x.text]));
    return fixes.map((f) => ({ id: str(f?.id, 50), wrong: str(f?.wrong, 200), right: str(f?.right, 200), reason: str(f?.reason, 100) }))
      .filter((f) => f.wrong && f.wrong !== f.right && (byId.get(f.id) ?? "").includes(f.wrong));
}
export function itemsOf(list: unknown[]) {
      const items = list.map((x: any) => ({ id: str(x?.id, 50), text: str(x?.text, 10000), ...(x?.honor ? { honor: true } : {}) })).filter((x: { id: string; text: string }) => x.id && /[가-힣]/.test(x.text));
  return items;
}
export { curOf, str, tagUnits };
