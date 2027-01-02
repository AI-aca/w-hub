// 6-2 계산 대조(자소서·합불): 옛 과학고 원본 함수(그대로 떼어 온 wadmission/sci_original.js)와 W-HUB 계산 파일(lib/admission_essay.ts)을
// 무작위 가상 자료로 비교해 차이 0 인지 본다. DB 가 필요 없다(원본이 부르는 supabase 는 sci_original.js 안의 대역이 흉내 낸다).
//   비교: 글자 수 맵(띄어쓰기 포함·제외) ↔ getAllPsProgress · 선생님 수정 횟수(10초 묶음) ↔ getAllPsProgress 뒷부분
//         목록 '글자수 현황'(제한 초과 글자도 합산·막대 100% 상한·정보없음, 58) ↔ renderMainTable psProgress 칸 · 학교 설정 고르기 ↔ findSchoolConfig
//         글자 수 ↔ getCharCount · 자소서 상태 ↔ calcPsStatusForSchool · 저장 뒤 상태 바꾸기 ↔ savePersonalStatement 3단계
//         합불 연쇄 ↔ updatePassStatus · 최종 제출 빈 문항 ↔ 최종 제출 단추 검사
//         AI 도움받기·체크리스트 전 '충분히 썼나' ↔ runAIFeedbackAction·generateChecklist 검사(wadmission/sci_more_original.js)
//   자료: 학생 1~6명, 이력 0~2,600줄(1,000줄 넘는 페이지 나눔 포함), 같은 시각·10초 경계(9.999·10·10.001초)·빈 글(null)·공백뿐·'[상세분할]'·
//         줄바꿈·탭, 학교 꼬리표(지원학교·다른 학교·빈 값), 문항 라벨 앞뒤 공백, 제한 글자(숫자·글자·빈칸·0·음수·세부 항목 합), 띄어쓰기 포함/제외.
//   모든 자료는 지어낸 가상 자료. 씨앗 SEEDS, 건수 ADMISSION_ESSAY_CASES(기본 씨앗당 250).
import { deepStrictEqual, ok } from "node:assert";
import * as S0 from "./wadmission/sci_original.js";
import * as M0 from "./wadmission/sci_more_original.js";
import * as E from "../../supabase/functions/api/lib/admission_essay.ts";
import { rng, shuffleBy } from "./wadmission/gen.ts";
import { parseChecklist } from "../../supabase/functions/api/lib/admission_foreign.ts";
import { aiNeed } from "../../web/src/areas/admission/essaywords.ts";
import { noPicText } from "../../web/src/shared/core/nopic.ts";
// deno-lint-ignore no-explicit-any
const S: any = S0;
// deno-lint-ignore no-explicit-any
const M: any = M0;

const SEEDS = [20261207, 77, 9001];
const CASES = Number(Deno.env.get("ADMISSION_ESSAY_CASES") ?? 250);
const COUNT: Record<string, { n: number; diff: number }> = {};
const tally = (k: string, same: boolean) => { const c = (COUNT[k] ??= { n: 0, diff: 0 }); c.n++; if (!same) c.diff++; };
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };
const SCHOOLS = ["가상과학고", "나상과학고", "다상과학고"];
const TEXT = ["가상 자소서 첫 문장입니다.", "  앞뒤 공백  ", "줄\n바꿈\t탭", "", "   ", "\n", "가[상세분할]나", "[상세분할]", "[상세분할] [상세분할]", "가상 탐구 경험을 적었습니다. ".repeat(20), "A B C"];

type Row = E.EssayRow & { idx: number };
function makeRows(r: () => number, students: string[]) {
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const n = r() < 0.08 ? 1000 + Math.floor(r() * 1600) : Math.floor(r() * 60);
  const rows: Row[] = [];
  let t = Date.UTC(2026, 10, 1, 0, 0, 0);
  for (let i = 0; i < n; i++) {
    t += pick([0, 0, 1, 500, 9999, 10000, 10001, 60000, 3600000]);
    rows.push({
      idx: i, student: pick(students), school: pick([...SCHOOLS, "", "", " 가상과학고 "]), question: pick(["1", "2", "3", "4", " 2"]),
      content: r() < 0.1 ? null : pick(TEXT) + (r() < 0.5 ? "" : pick(TEXT)), saved_at: new Date(t).toISOString(), writer: pick(["선생님", "선생님", "학생", "", null]),
    });
  }
  return shuffleBy(rows, r); // DB 에 들어간 순서는 섞여 있다
}
const asc = (rows: Row[]) => rows.slice().sort((a, b) => new Date(a.saved_at).getTime() - new Date(b.saved_at).getTime() || a.idx - b.idx);
const toOld = (rows: Row[]) => rows.slice().sort((a, b) => a.idx - b.idx).map((x) => ({ student_link: x.student, question_no: x.question, content: x.content, updated_at: x.saved_at, version_label: x.school, writer: x.writer }));
function makeConfs(r: () => number): E.SchoolConf[] {
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const out: E.SchoolConf[] = [];
  for (const name of SCHOOLS) for (const y of ["", "2027", "2028"]) {
    if (r() < 0.45) continue;
    const qs = Array.from({ length: Math.floor(r() * 5) }, (_, i) => ({
      label: pick([String(i + 1), String(i + 1), ` ${i + 1}`]),
      limit: pick([500, 800, "600", "", 0, -1, null, "700자", undefined]),
      details: r() < 0.4 ? Array.from({ length: Math.floor(r() * 3) }, () => ({ limit: pick([200, "300", "", "abc", -50, null]) })) : undefined,
    }));
    out.push({ name: r() < 0.1 ? ` ${name}` : name, admissionYear: y, includeSpaces: pick([true, false, undefined]), questions: r() < 0.08 ? undefined : qs });
  }
  return shuffleBy(out, r);
}

const opts = { sanitizeOps: false, sanitizeResources: false };

Deno.test({ name: "글자 수 맵·선생님 수정 횟수·글자수 현황·학교 설정 고르기·글자 수 = 원본", ...opts, fn: async () => {
  for (const seed of SEEDS) {
    const r = rng(seed);
    for (let i = 0; i < CASES; i++) {
      const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
      const students = Array.from({ length: 1 + Math.floor(r() * 6) }, (_, k) => `가상학생${k}`);
      const rows = makeRows(r, students);
      S.db.rows = toOld(rows);
      const oMap = await S.getAllPsProgress();
      const oTe = Object.fromEntries(Object.entries(S.window.PS_TEACHER_EDIT_MAP as Record<string, { count: number }>).map(([k, v]) => [k, v.count]));
      const wMap = E.essayCharMap(asc(rows));
      tally("essayCharMap", same(wMap, oMap));
      tally("teacherEditCounts", same(E.teacherEditCounts(asc(rows)), oTe));
      const confs = makeConfs(r);
      S.window.SCHOOL_QUESTIONS_MAP = confs;
      for (const st of students) {
        const student = { studentLink: st, targetSchool: pick([...SCHOOLS, "", " 나상과학고", "없는과학고"]), admissionYear: pick(["", "2027", "2028", "2026", undefined]) };
        const conf = E.findSchoolConfig(confs, student.targetSchool, student.admissionYear);
        tally("findSchoolConfig", conf === (S.window.findSchoolConfig(student.targetSchool, student.admissionYear) ?? null)); // 없으면 원본 undefined · W-HUB null
        const html = S.psProgressCell(student, oMap) as string;
        const w = E.essayProgress(conf, student.targetSchool, wMap[st]);
        const m = html.match(/width: (-?\d+)%;[\s\S]*?(-?\d+) \/ (-?\d+)자/);
        const o = html.includes("정보없음") ? null : m ? { written: Number(m[2]), limit: Number(m[3]), width: Number(m[1]) } : { bad: html };
        tally("essayProgress", same(w && { written: w.written, limit: w.limit, width: w.width }, o));
        const text = pick(TEXT) + pick(TEXT);
        tally("charCount", E.charCount(text, conf?.includeSpaces) === S.getCharCount(text, student.targetSchool, student.admissionYear));
      }
    }
  }
  for (const k of ["essayCharMap", "teacherEditCounts", "findSchoolConfig", "essayProgress", "charCount"]) report(k);
}});

Deno.test({ name: "자소서 상태 계산·저장 뒤 상태 바꾸기 = 원본(calcPsStatusForSchool · savePersonalStatement 3단계)", ...opts, fn: async () => {
  for (const seed of SEEDS) {
    const r = rng(seed + 1);
    for (let i = 0; i < CASES; i++) {
      const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
      const rows = makeRows(r, ["가상학생0", "가상학생1"]);
      S.db.rows = toOld(rows);
      for (const st of ["가상학생0", "가상학생1"]) {
        const school = pick([...SCHOOLS, "", " 가상과학고", null]);
        const mine = asc(rows).filter((x) => x.student === st);
        const calc = E.essayStatus(mine, school);
        tally("essayStatus", calc === await S.calcPsStatusForSchool(st, school));
        const cur = pick(["작성전", "작성중", "최종제출", "", null]);
        S.db.updates = [];
        await S.statusAfterSave({ target_school: school, cover_letter_status: cur }, st);
        const o = S.db.updates.length ? S.db.updates[0].set.cover_letter_status : null;
        tally("nextEssayStatus", E.nextEssayStatus(cur ?? "", calc) === o);
      }
    }
  }
  report("essayStatus"); report("nextEssayStatus");
}});

Deno.test({ name: "합불 연쇄 = updatePassStatus · 최종 제출 빈 문항 = 원본 검사", ...opts, fn: async () => {
  const KEYS: [E.PassKey, string][] = [["result_1st", "passRound1"], ["result_2nd", "passRound2"], ["result_final", "passFinal"]];
  for (const [k, old] of KEYS) for (const v of ["", "합", "불", "대기"] as E.PassValue[]) {
    S.db.updates = [];
    await S.updatePassStatus({ studentId: "가상학생0", passType: old, passValue: v });
    tally("passCascade", same(E.passCascade(k, v), S.db.updates[0].set));
  }
  for (const seed of SEEDS) {
    const r = rng(seed + 2);
    for (let i = 0; i < CASES * 4; i++) {
      const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
      const labels = Array.from({ length: 1 + Math.floor(r() * 6) }, (_, j) => pick([String(j + 1), ` ${j + 1} `]));
      const saved = labels.filter(() => r() < 0.8).map((l) => ({ qNum: l.trim(), text: pick([...TEXT, null]) }));
      const curQ = pick([...labels.map((l) => l.trim()), ""]), curText = pick(TEXT);
      const o = S.unwrittenOf({ questions: labels.map((label) => ({ label })) }, curQ, curText, { current: saved });
      const w = E.finalSubmitCheck(labels, (l) => (l === curQ ? curText : (saved.find((c) => String(c.qNum) === l)?.text || "").trim()));
      tally("finalSubmitCheck", (w.ok ? null : w.reason === "UNWRITTEN" ? w.label : "NO_QUESTIONS") === o);
    }
  }
  deepStrictEqual(E.finalSubmitCheck([], () => "가"), { ok: false, reason: "NO_QUESTIONS" });
  report("passCascade"); report("finalSubmitCheck");
}});

Deno.test({ name: "학생 저장 막기(59): 선생님 잠금이 먼저, 그다음 최종제출. 잠금은 최종제출과 별개", ...opts, fn: () => {
  deepStrictEqual(E.studentEssayBlock({ essay_teacher_lock: true, essay_status: "작성중" }), "PS_TEACHER_LOCKED");
  deepStrictEqual(E.studentEssayBlock({ essay_teacher_lock: true, essay_status: "최종제출" }), "PS_TEACHER_LOCKED");
  deepStrictEqual(E.studentEssayBlock({ essay_teacher_lock: false, essay_status: "최종제출" }), "ESSAY_FINAL");
  deepStrictEqual(E.studentEssayBlock({ essay_teacher_lock: false, essay_status: "작성중" }), null);
  deepStrictEqual(E.studentEssayBlock({}), null);
}});

Deno.test({ name: "AI 도움받기·체크리스트 '충분히 썼나' = 원본(제한 글자 '0'·빈 값·세부 합·숫자 아닌 글자·띄어쓰기 제외, W-HUB 숫자 칸 포함)", ...opts, fn: () => {
  // W-HUB 문항 설정 칸(limit_chars, 정수 0 이상 또는 빈 값) 모양: 숫자로만 된 글자는 숫자, 빈 값은 null. 그 밖의 글자는 칸에 들어갈 수 없어 원본 모양 그대로만 비교
  const toWhub = (v: unknown) => (v === "" || v === null || v === undefined ? null : /^\d+$/.test(String(v)) ? Number(v) : undefined);
  let caught = 0;
  for (const seed of SEEDS) {
    const r = rng(seed + 7);
    for (let i = 0; i < CASES * 4; i++) {
      const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
      const q = { label: "1", limit: pick<unknown>(["", "0", "60", "120", "-1", "abc", "80자", null, undefined, "0", ""]),
        details: r() < 0.5 ? Array.from({ length: Math.floor(r() * 3) }, () => ({ limit: pick<unknown>(["30", "", "0", "x", null, "45"]) })) : undefined };
      const conf = { name: "가상과학고", admissionYear: "", includeSpaces: pick([true, false, undefined]), questions: [q] };
      S.window.SCHOOL_QUESTIONS_MAP = [conf];
      const text = pick(TEXT) + pick(TEXT) + (r() < 0.5 ? "" : "[상세분할]" + pick(TEXT)) + (r() < 0.3 ? "가상 문장을 더 씁니다. ".repeat(Math.floor(r() * 8)) : "");
      const raw = text.replace(/\[상세분할\]/g, "").trim(), qd = r() < 0.1 ? undefined : q;
      for (const kind of ["help", "checklist"] as const) {
        const o = (kind === "help" ? M.aiHelpGate : M.aiChecklistGate)(qd, raw, "가상과학고", S.getCharCount) === true;
        tally(`aiTextEnough(${kind})`, E.aiTextEnough(text, qd, conf.includeSpaces, kind) === o);
        const wl = qd && toWhub(qd.limit), wd = qd?.details?.map((d) => toWhub(d.limit));
        if (qd && wl !== undefined && !(wd ?? []).includes(undefined)) {
          tally(`aiTextEnough(${kind}, W-HUB 칸)`, E.aiTextEnough(text, { limit: wl, details: (wd ?? []).map((limit) => ({ limit })) }, conf.includeSpaces, kind) === o);
        }
        // 시험이 잡는가: 목록 규칙(questionLimit)으로 검사하면 '0' 에서 차이가 나야 한다
        const lim = qd ? E.questionLimit(qd) : 0, n = E.charCount(raw, conf.includeSpaces);
        if ((lim > 0 ? n >= lim * 0.6 : kind === "help" ? raw.length >= 10 : raw !== "") !== o) caught++;
      }
    }
  }
  for (const k of ["aiTextEnough(help)", "aiTextEnough(checklist)", "aiTextEnough(help, W-HUB 칸)", "aiTextEnough(checklist, W-HUB 칸)"]) report(k);
  ok(caught > 0, "목록 규칙과의 차이('0')를 잡지 못함");
}});

Deno.test({ name: "시험이 잡는가: 10초 묶음·제한 깎기·꼬리표 폴백을 일부러 틀리게 하면 차이가 나온다", ...opts, fn: async () => {
  const r = rng(5);
  let te = 0, pr = 0;
  for (let i = 0; i < 80; i++) {
    const rows = makeRows(r, ["가상학생0"]);
    S.db.rows = toOld(rows);
    const oMap = await S.getAllPsProgress();
    const o = (S.window.PS_TEACHER_EDIT_MAP["가상학생0"] || {}).count;
    // 10초 → 9초로 바꾼 것처럼
    const ts = asc(rows).filter((x) => x.writer === "선생님").map((x) => new Date(x.saved_at).getTime());
    let c = 0, prev = -Infinity;
    for (const t of ts) { if (t - prev > 9000) c++; prev = t; }
    if ((c || undefined) !== o) te++;
    // 예전 규칙(제한을 넘으면 깎음)으로 합산한 것처럼
    const conf: E.SchoolConf = { name: "가상과학고", questions: [{ label: "1", limit: 10 }, { label: "2", limit: 10 }] };
    S.window.SCHOOL_QUESTIONS_MAP = [conf];
    const p = E.essayProgress(conf, "가상과학고", oMap["가상학생0"]);
    const capped = p && ["1", "2"].reduce((s, q) => s + Math.min(10, (oMap["가상학생0"]?.["가상과학고"]?.[q] ?? oMap["가상학생0"]?.[""]?.[q])?.withSpace ?? 0), 0);
    const html = S.psProgressCell({ studentLink: "가상학생0", targetSchool: "가상과학고" }, oMap) as string;
    if (p && !html.includes(`${capped} / 20자`)) pr++;
  }
  ok(te > 0, "10초 묶음 차이를 잡지 못함");
  ok(pr > 0, "제한 깎기 차이를 잡지 못함");
}});

// 원장님 12-18: 그림 글자는 화면에 안 보임. AI 자소서 결과·진단 총평을 그릴 때 떼는 함수(저장된 글은 그대로)
Deno.test("그림 글자 떼기(noPicText): 그림만 빠지고 글 · 줄바꿈 · 표시 기호는 그대로", () => {
  const want: [string, string][] = [
    ["### 🎯 가상 제목\n- 💡 **가상 조언**\n  - ⚠️ 가상 주의\n\n---\n🏁 끝", "### 가상 제목\n- **가상 조언**\n  - 가상 주의\n\n---\n끝"],
    ["✅ 완료", "완료"], ["1️⃣ 첫째\n2️⃣ 둘째", "1 첫째\n2 둘째"], ["👍🏻 좋음", "좋음"], ["👨‍👩‍👧 가족", "가족"],
    ["A ↔ B · A ↔️ B", "A ↔ B · A ↔ B"], ["가상™ ① → ▲ 3·4", "가상™ ① → ▲ 3·4"], ["그림 없는 글  두 칸\t탭", "그림 없는 글  두 칸\t탭"], ["", ""],
  ];
  for (const [a, b] of want) deepStrictEqual(noPicText(a), b, a);
});
Deno.test("체크리스트 결과(JSON 글)에서 먼저 떼어도 모양이 깨지지 않고, 상태 글이 '완료'로 읽힘", () => {
  const data = { exclusions: { found: true, detail: "🚨 가상 \"따옴표\" 문장" }, checklist: [{ category: "📌 가상 항목", status: "✅ 완료", feedback: "👍 가상 첫 줄\n가상 둘째 줄" }] };
  const clean = { exclusions: { found: true, detail: "가상 \"따옴표\" 문장" }, checklist: [{ category: "가상 항목", status: "완료", feedback: "가상 첫 줄\n가상 둘째 줄" }] };
  for (const body of [JSON.stringify(data), JSON.stringify(data, null, 2), "```json\n" + JSON.stringify(data) + "\n```"]) deepStrictEqual(parseChecklist(noPicText(body)), clean);
});

function report(k: string) {
  const c = COUNT[k];
  console.log(`  ${k}: 비교 ${c?.n ?? 0}건 · 차이 ${c?.diff ?? 0}건`);
  ok((c?.n ?? 0) > 0, `${k} 비교 0건`);
  deepStrictEqual(c.diff, 0, `${k} 차이 ${c.diff}건`);
}

Deno.test("글과 셈: 첨삭 창의 AI 안내 글 = 받을 수 있는 글자 수(제한이 있는 문항 · 없는 문항 · 세부 항목에만 제한이 있는 문항)", () => {
  for (const kind of ["help", "checklist"] as const) {
    for (const q of [{ limit: 500, details: [] }, { limit: null, details: [] }, { limit: null, details: [{ limit: 100 }, { limit: 150 }] }]) {
      const lim = E.questionLimit(q), say = aiNeed(lim, kind), p = /제한 글자 수의 (\d+)% 이상/.exec(say), n = p ? lim * Number(p[1]) / 100 : Number(/^(\d+)자 이상/.exec(say)?.[1]);
      const can = (k: number) => E.aiTextEnough("가".repeat(k), q, true, kind);
      deepStrictEqual([!!p, can(n), can(n - 1)], [lim > 0, true, false], `${kind} 제한 ${lim}: ${say}`);
    }
  }
});
