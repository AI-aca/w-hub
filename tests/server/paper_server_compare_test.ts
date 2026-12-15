// 5-D 검수 M-1·M-2: 원본 내신 서버 함수(naesin 배포본)의 문항 분석 서버 전용 줄(wnaesin/paper_server_original.ts — 원본 줄을 그대로 떼어 옴)과
// W-HUB 를 무작위 자료로 비교해 차이 0 인지 본다. DB·바깥 호출이 필요 없다.
//   ① 단원 개정 표시: 원본 tagUnits(시험 학년도·학년) ↔ lib/paper_calc.tagUnit — 단원 앞 [중N] 과 시험 학년이 다른 경우 포함
//   ② 존칭·오타 지시문 글자 전체 ↔ spell.ts spellPrompt, 요청 본문(temperature·JSON 응답·thinkingLevel) ↔ spellRequest
//   ③ 받은 칸 거르기(id 50자·글 10,000자·한글 있는 글만·honor) ↔ itemsIn, ④ 모델 답 읽기·거르기(못 읽으면 오류) ↔ fixesOf
// 씨앗(seed)은 SEEDS, 건수는 PAPER_SERVER_CASES(기본 씨앗당 1,500).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, strictEqual } from "node:assert";
import * as O from "./wnaesin/paper_server_original.ts";
Deno.env.set("SUPABASE_DB_URL", Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres"); // spell.ts 가 db.ts 를 가져옴(접속은 하지 않음)
const { tagUnit } = await import("../../supabase/functions/api/lib/paper_calc.ts");
const S = await import("../../supabase/functions/api/areas/analysis/spell.ts");

const SEEDS = [20261205, 777, 4242];
const CASES = Number(Deno.env.get("PAPER_SERVER_CASES") ?? 1500);
function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const opts = { sanitizeOps: false, sanitizeResources: false };
const throwsOf = (f: () => unknown): [boolean, unknown] => { try { return [false, f()]; } catch (e) { return [true, (e as Error).message]; } };

Deno.test("단원 개정 표시: 시험 학년으로(2026학년도 중3 시험의 [중2] 단원 = 15개정, 원본과 같음)", () => {
  strictEqual(tagUnit("[중2] 일차함수", 2026, 3), "[중2] 일차함수 (15개정)");
  strictEqual(tagUnit("[중2] 일차함수", 2026, 2), "[중2] 일차함수 (22개정)");
  strictEqual(tagUnit("[고1] 다항식", 2025, 1), "[고1] 다항식 (22개정)");
});

for (const seed of SEEDS) {
  Deno.test({ name: `원본 서버 줄과 차이 0: 단원 개정 표시·지시문·요청 본문·받은 칸·모델 답 (씨앗 ${seed}, ${CASES}건)`, ...opts, fn: () => {
    const r = rng(seed);
    const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
    const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
    const WORD = ["일차함수", "수와 식", " 다항식 ", "확률", "어법", "빈칸 추론", "abc", "", "<b>", "\"q\"", "ㄱ·ㄴ", "느렸다", "문제임", "필요함"];
    for (let c = 0; c < CASES; c++) {
      const at = `씨앗 ${seed} #${c}`;
      // ① 단원
      const unit = `${pick(["", " ", "  "])}${pick(["[중1]", "[중2]", "[중3]", "[고1]", "[고2]", "[고3]", "[초3]", "[중4]", "중2", "[중2", ""])}${pick(["", " "])}${pick(WORD)}` +
        `${pick(["", "", " (15개정)", " (22개정)", "(22개정)", " (22개정) ", " (21개정)", " (15개정)x"])}${pick(["", " "])}`;
      const year = int(2015, 2035), grade = int(1, 3);
      const [q] = O.tagUnits([{ unit }], year, grade)!;
      strictEqual(tagUnit(unit, year, grade), q.unit, `${at} 단원 ${JSON.stringify(unit)} ${year} ${grade}`);
      // ②·③ 받은 칸 → 지시문·요청 본문
      const list = Array.from({ length: int(0, 12) }, (_, i) => ({
        id: pick([`r${i}.content`, `r${i}.note`, "comment", "memo", "", "  x  ", "a".repeat(60)]),
        text: Array.from({ length: int(0, 4) }, () => pick(WORD)).join(pick([" ", "\n", ""])) + pick(["", " ", "다.", "1+1=2"]),
        ...(r() < 0.5 ? { honor: pick([true, false, 1, 0, "y", "", null, undefined]) } : {}),
      }));
      const mine = S.itemsIn(list), orig = O.itemsOf(list);
      deepStrictEqual(mine, orig, `${at} 받은 칸`);
      strictEqual(S.spellPrompt(mine), O.promptOf(orig), `${at} 지시문`);
      deepStrictEqual(S.spellRequest(mine), O.bodyOf(O.promptOf(orig)), `${at} 요청 본문`);
      // ④ 모델 답
      const fx = () => ({ id: pick([...mine.map((x) => x.id), "zz", ""]), wrong: pick(["", ...mine.map((x) => x.text.slice(0, int(1, 4))), "없는 글"]), right: pick(["고침", "", "x"]),
        ...(r() < 0.8 ? { reason: pick(["오타", "존칭", "가".repeat(120)]) } : {}) });
      const raw = pick([
        () => JSON.stringify({ fixes: Array.from({ length: int(0, 5) }, fx) }), () => JSON.stringify({}), () => "{\"fixes\":[]}", () => "고칠 것 없음", () => "",
        () => "```json\n{\"fixes\":[]}\n```", () => JSON.stringify({ fixes: null }),
      ])();
      const [mt, mv] = throwsOf(() => S.fixesOf(raw, mine)), [ot, ov] = throwsOf(() => O.fixesOf(raw, orig));
      strictEqual(mt, ot, `${at} 모델 답 읽기 실패 여부 ${JSON.stringify(raw).slice(0, 80)}`);
      if (mt) strictEqual(mv, ov, `${at} 오류 문구`);
      else deepStrictEqual(mv, ov, `${at} 고칠 곳`);
    }
  } });
}
