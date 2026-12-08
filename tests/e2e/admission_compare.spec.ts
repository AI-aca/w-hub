// 품질 고치기 1차 원본 대조(브라우저 없이 Node 에서): 일괄 업로드의 '파일 이름 → 학생 연결'.
//   원본 = 생기부분석 화면 index.html(7f88baf) 820~824줄을 그대로 떼어 온 tests/server/wadmission/bulk_original.js(만든 것: make_ex_original.mjs)
//   W-HUB = web/src/areas/admission/bulkmatch.ts matchFile. 무작위 가상 학생 명단·파일 이름으로 연결된 학생(sid)과 안내 종류가 같은지 본다(차이 0).
//   안내 글은 말투만 다르다('직접 선택하세요' ↔ '직접 고르세요' — 52번 4-6 일부러 다름)라서 종류(없음·못 찾음·동명이인)로 비교한다.
//   자료: 이름 1~4자·빈칸 섞임·같은 이름(동명이인)·한 이름이 다른 이름을 품음(예: 가나 / 가나다)·학교 '…중학교'/'…중'/빈칸/없음·파일 이름에 이름 일부만·학교 둘·확장자.
//   모든 이름·학교는 지어낸 가상 자료. 씨앗 SEEDS, 건수 ADMISSION_MATCH_CASES(기본 씨앗당 3000).
import { expect, test } from "@playwright/test";
import * as O0 from "../server/wadmission/bulk_original.js";
import { matchFile } from "../../web/src/areas/admission/bulkmatch";

// deno-lint-ignore no-explicit-any
const O: any = O0;
type Stu = { id: string; name: string; school: string };
const SEEDS = [20261208, 66, 9001];
const CASES = Number(process.env.ADMISSION_MATCH_CASES ?? 3000);
function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const HAN = "가나다라마바사아자차";
const SCH = ["가람중학교", "가람중", "해송 중학교", "푸른중", " 청라중학교 ", "가나중", "", "다라중학교"];

function makeCase(r: () => number): { students: Stu[]; file: string } {
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const word = (n: number) => Array.from({ length: n }, () => pick([...HAN])).join("");
  const n = 1 + Math.floor(r() * 7), students: Stu[] = [];
  for (let i = 0; i < n; i++) {
    const base = i && r() < 0.35 ? students[Math.floor(r() * i)].name.replace(/\s+/g, "") : word(1 + Math.floor(r() * 3));
    // 같은 이름 · 앞뒤를 더 붙인 이름(가나 → 가나다) · 빈칸 끼움
    let name = r() < 0.3 ? base + word(1) : r() < 0.15 ? word(1) + base : base;
    if (r() < 0.2 && name.length > 1) name = name[0] + " " + name.slice(1);
    students.push({ id: `s${i}`, name, school: pick(SCH) });
  }
  const parts: string[] = [];
  const k = Math.floor(r() * 3);
  for (let j = 0; j < k; j++) {
    const s = pick(students), nmS = s.name.replace(/\s+/g, "");
    parts.push(r() < 0.15 ? nmS.slice(0, Math.max(1, nmS.length - 1)) : r() < 0.2 ? s.name : nmS);
  }
  if (r() < 0.6) parts.push(pick(SCH).trim().replace(/중학교$/, r() < 0.5 ? "중" : "중학교"));
  if (r() < 0.3) parts.push(word(2));
  if (r() < 0.3) parts.push("생기부");
  for (let i = parts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [parts[i], parts[j]] = [parts[j], parts[i]]; }
  return { students, file: parts.join(pick(["", " ", "_", "-"])) + pick([".pdf", ".PDF", ""]) };
}

const kindO = (h: string) => (h === "" ? "" : h.startsWith("파일명에서") ? "none" : h.startsWith("동명이인") ? "dup" : `?${h}`);

function compare(w: typeof matchFile, seeds = SEEDS, cases = CASES): { n: number; diff: number; linked: number; dup: number; first?: unknown } {
  let n = 0, diff = 0, linked = 0, dup = 0, first: unknown;
  for (const seed of seeds) {
    const r = rng(seed);
    for (let i = 0; i < cases; i++) {
      const { students, file } = makeCase(r);
      const o = O.matchO(students.map((s) => ({ ...s })), { name: file }), x = w(file, students);
      n++;
      if (o.sid) linked++;
      if (kindO(o.hint) === "dup") dup++;
      if (o.sid !== x.sid || kindO(o.hint) !== kindO(x.hint)) { diff++; first ??= { file, students, o: { sid: o.sid, hint: o.hint }, x }; }
    }
  }
  return { n, diff, linked, dup, first };
}

test("원본 대조: 일괄 업로드 파일 이름 → 학생 연결 차이 0", () => {
  const c = compare(matchFile);
  console.log(`파일 이름 → 학생 연결: ${c.n}건 비교 · 차이 ${c.diff} · 연결됨 ${c.linked} · 동명이인 ${c.dup}`);
  expect(c.first ?? null, "첫 차이").toBeNull();
  expect(c.diff).toBe(0);
  // 자료가 갈래를 고루 지나는지(연결·못 찾음·동명이인 모두 나옴)
  expect(c.linked).toBeGreaterThan(c.n / 10);
  expect(c.dup).toBeGreaterThan(c.n / 100);
});

test("원본 대조 시험이 틀린 식을 잡는지(가장 긴 이름 고르기를 뺀 식 → 차이가 나야 함)", () => {
  const wrong: typeof matchFile = (fileName, students) => {
    const fn = fileName.replace(/\s+/g, "");
    const c = students.filter((s) => fn.includes(s.name.replace(/\s+/g, "")));
    return c.length === 1 ? { sid: c[0].id, hint: "" } : { sid: "", hint: c.length ? "동명이인이 있어 직접 고르세요" : "파일명에서 학생 이름을 찾지 못했습니다" };
  };
  expect(compare(wrong, [SEEDS[0]], 2000).diff).toBeGreaterThan(0);
});
