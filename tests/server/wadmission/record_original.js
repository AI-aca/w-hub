// 생기부분석(School-Record) 서버 함수 api 배포본 v33 index.ts(sha256 f2f132621a229b7003f5559f950e1b202d0ee8d34fd891b0beeba7261b9821be) 의 계산 부분 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
// 원본은 한 줄 압축이라 esbuild 로 줄만 나눴다(뜻은 같음). 'var CUTOFFS' ~ 'var stageNote' 앞까지. 만든 것: tests/server/wadmission/make_originals.mjs.
// 합격 사례 기본 자료·AI 지시문·접속 코드는 들어 있지 않다(만드는 스크립트가 검사).
// deno-lint-ignore-file
var CUTOFFS = [{ min: 310, label: "지원 매우 안정적(적극 권장)" }, { min: 290, label: "지원 다소 안정적(권장)" }, { min: 270, label: "지원 다소 불안정(소극 권장)" }, { min: 250, label: "지원 불안정(비권장)" }, { min: -1 / 0, label: "서류 탈락 유력(지원 불가)" }], STAGES = { A: { label: "1학년 2학기까지 완료", terms: ["1-1", "1-2"], years: ["1"] }, B: { label: "2학년 1학기까지 완료", terms: ["1-1", "1-2", "2-1"], years: ["1"] }, C: { label: "2학년 2학기까지 완료", terms: ["1-1", "1-2", "2-1", "2-2"], years: ["1", "2"] } }, SETEUK_TERMS = ["1-1", "1-2", "2-1", "2-2"], ALL_YEARS = ["1", "2"], GRADE_TERMS_MATH_SCI = ["2-1", "2-2", "3-1"], GRADE_TERMS_DROPS = ["1-2", "2-1", "2-2", "3-1"], ALL_TERM_NAMES = ["1-1", "1-2", "2-1", "2-2", "3-1"];
var dedupe = (a) => [...new Set(Array.isArray(a) ? a : [])], clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function keepByTerm(arr, allowedTerms) {
  return dedupe(arr).filter((s) => {
    let mentioned = ALL_TERM_NAMES.filter((t) => String(s).includes(t));
    return mentioned.length === 0 ? true : mentioned.some((t) => allowedTerms.includes(t));
  });
}
function pickKeys(obj, keys) {
  let out = {};
  for (let k of Object.keys(obj || {})) keys.includes(k) && (out[k] = obj[k]);
  return out;
}
var cnt = (a) => dedupe(a).length;
function gradePenalty(grades) {
  let p = 0;
  return grades.forEach((g) => {
    let s = String(g);
    s.includes("B") ? p += 15 : s.includes("C") ? p += 20 : (s.includes("D") || s.includes("E")) && (p += 25);
  }), p;
}
function dropUnits(arr) {
  let total = 0;
  return dedupe(arr).forEach((str) => {
    if (String(str).includes("누락")) return;
    let m = String(str).match(/[BCDE]/);
    m && (total += { B: 1, C: 2, D: 3, E: 4 }[m[0]]);
  }), total;
}
function bandFor(score, cutoffs = CUTOFFS) {
  return cutoffs.find((c) => score >= c.min).label;
}
function scoreByStage(d, stage, opts = {}) {
  let TARGET = opts.target ?? 310, CUT = opts.cutoffs ?? CUTOFFS, st = STAGES[stage];
  if (!st) throw new Error("알 수 없는 단계: " + stage);
  d = d || {};
  let terms = st.terms, years = st.years, remTerms = SETEUK_TERMS.filter((t) => !terms.includes(t)).length, remYears = ALL_YEARS.filter((y) => !years.includes(y)).length, items = [], add = (no, area, title, max, current, cap = 1 / 0, note = "") => {
    current = Math.min(current, max);
    let remaining = Math.max(0, Math.min(max - current, cap)), status = current >= max ? "done" : remaining > 0 ? "improvable" : "locked";
    items.push({ no, area, title, kind: "add", max, current, remaining, status, note });
  }, penalty = (no, area, title, max, current, unconfirmed = [], note = "") => {
    let status = current < max ? "penalized" : unconfirmed.length ? "pending" : "safe";
    items.push({ no, area, title, kind: "penalty", max, current, remaining: 0, status, unconfirmed, note });
  }, gradeTermsUsed = GRADE_TERMS_MATH_SCI.filter((t) => terms.includes(t)), gradeUnconfirmed = GRADE_TERMS_MATH_SCI.filter((t) => !terms.includes(t));
  penalty(1, 1, "수학 성취도", 40, Math.max(0, 40 - gradePenalty(keepByTerm(d.mathGrades, gradeTermsUsed))), gradeUnconfirmed), penalty(2, 1, "과학 성취도", 40, Math.max(0, 40 - gradePenalty(keepByTerm(d.sciGrades, gradeTermsUsed))), gradeUnconfirmed);
  let dropTermsUsed = GRADE_TERMS_DROPS.filter((t) => terms.includes(t)), dropUnconfirmed = GRADE_TERMS_DROPS.filter((t) => !terms.includes(t)), drops = d.gradeDropsExtracted || {}, dKE = dropUnits(keepByTerm(drops.korEng, dropTermsUsed)), dSHI = dropUnits(keepByTerm(drops.socHisInfo, dropTermsUsed)), dMT = dropUnits(keepByTerm(drops.moralTech, dropTermsUsed));
  penalty(3, 1, "주요과목 등급 유지도", 25, Math.max(0, 25 - dKE * 10 - dSHI * 5 - dMT * 3), dropUnconfirmed), add(4, 1, "수/과학 관련 동아리", 10, cnt(d.mathSciClubsExtracted) * 2), add(5, 1, "학기당 수상 실적(교과상 제외)", 10, cnt((d.totalAwardsExtracted || []).filter((a) => !a.includes("교과"))) * 2), add(6, 1, "수/과학 관련 수상", 10, cnt((d.mathSciAwardsExtracted || []).filter((a) => !a.includes("교과"))) * 4), add(7, 1, "수학 탐구 주제 명기", 10, cnt(d.mathResearchExtracted) * 2), add(8, 1, "과학 탐구 주제 명기", 10, cnt(d.sciResearchExtracted) * 2), add(9, 1, "수/과학 독서활동", 10, cnt(d.mathSciBooksExtracted) * 2);
  let seteuk = (obj) => {
    let s = 0, o = pickKeys(obj, terms);
    for (let t of Object.keys(o)) {
      let v = o[t] || {};
      s += clamp(cnt(v.deepArr) * 2 + cnt(v.basicArr) - cnt(v.negativeArr), 0, 4);
    }
    return s;
  };
  add(10, 1, "수학 세특 교과우수성", 15, seteuk(d.mathSeteukExtracted), remTerms * 4), add(11, 1, "과학 세특 교과우수성", 15, seteuk(d.sciSeteukExtracted), remTerms * 4), add(12, 1, "행특 수/과학 영재성", 15, ((obj) => {
    let s = 0, o = pickKeys(obj, years);
    for (let y of Object.keys(o)) {
      let v = o[y] || {}, p = cnt(v.giftedArr), n = cnt(v.excellentArr);
      s += Math.min(8, p === 0 && n === 0 ? 1 : p * 5 + n * 3);
    }
    return s;
  })(d.mathSciBehaviorExtracted), remYears * 8), add(13, 2, "진로희망 일치성", 5, cnt(d.careerGoalsExtracted) * 3), add(14, 2, "진로활동 수/과학 연계", 15, cnt(d.interestMentionsExtracted));
  let recommend = (obj) => {
    let s = 0, o = pickKeys(obj, terms);
    for (let t of Object.keys(o)) {
      let v = o[t] || {}, ts = 0;
      cnt(v.topRecArr) > 0 && (ts += 3), cnt(v.goodRecArr) > 0 && (ts += 2), s += Math.min(4, ts);
    }
    return s;
  };
  add(15, 2, "수학 교사 추천 등급", 15, recommend(d.mathRecommendExtracted), remTerms * 4), add(16, 2, "과학 교사 추천 등급", 15, recommend(d.sciRecommendExtracted), remTerms * 4), add(17, 2, "정보/기타 교사 추천", 15, recommend(d.infoRecommendExtracted), remTerms * 4), add(18, 2, "탐구태도 우수성", 10, ((obj) => {
    let s = 0, o = pickKeys(obj, years);
    for (let y of Object.keys(o)) {
      let v = o[y] || {}, p = cnt(v.proactiveArr), n = cnt(v.sincereArr);
      s += Math.min(5, p === 0 && n === 0 ? 1 : p * 5 + n * 3);
    }
    return s;
  })(d.studyAttitudeExtracted), remYears * 5), add(19, 3, "협업/공동체 활동", 10, cnt(d.groupProjectsExtracted) * 2), add(20, 3, "의사소통/토론", 10, cnt(d.logicDebatesExtracted) * 2), add(21, 3, "나눔/배려/봉사", 10, cnt(d.helpSharingExtracted) * 2), add(22, 3, "리더십 역량", 10, cnt(d.leadershipExtracted) * 2), add(23, 3, "규칙 준수/성실성", 10, cnt(d.ruleComplianceExtracted) * 2);
  let att = d.attendanceExtracted || {}, attPenalty = (att.unexcusedAbsences || 0) * 10 + (att.unexcusedLates || 0) * 5 + (att.unexcusedEarlyLeaves || 0) * 3 + (att.otherAbsences || 0) * 2;
  penalty(24, 3, "출결 상태 성실성", 20, Math.max(0, 20 - attPenalty), ["3학년 출결"]), add(25, 3, "인문/일반 독서활동", 10, cnt(d.generalBooksExtracted));
  let vol = 0;
  dedupe(d.volunteerHoursExtracted).forEach((h) => {
    vol += h >= 30 ? 5 : h >= 20 ? 3 : 1;
  }), add(26, 3, "봉사활동 시간 충족도", 10, vol, remYears * 5), add(27, 3, "예체능 활동 참여도", 5, cnt(d.artsSportsExtracted) * 2), add(28, 3, "학생회/임원 활동", 10, cnt(d.leadershipRolesExtracted) * 2), add(29, 3, "교우관계 및 사회성", 10, ((obj) => {
    let s = 0, o = pickKeys(obj, years);
    for (let y of Object.keys(o)) {
      let v = o[y] || {};
      s += cnt(v.altruisticArr) > 0 ? 5 : cnt(v.friendlyArr) > 0 ? 3 : 2;
    }
    return s;
  })(d.peerRelationsExtracted), remYears * 5);
  let neg = d.negativeCharacterExtracted || {}, negPenalty = cnt(neg.fatalArr) * 30 + cnt(neg.highArr) * 7 + cnt(neg.midArr) * 5 + cnt(neg.lowArr) * 3, negScore = -Math.min(35, negPenalty);
  items.push({ no: 30, area: 3, title: "부정적 평가 감점", kind: "penalty", max: 0, current: negScore, remaining: 0, status: negScore < 0 ? "penalized" : "safe", unconfirmed: [], note: "" });
  let sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0), areaCurrent = [1, 2, 3].map((a) => sum(items.filter((i) => i.area === a), (i) => i.current)), areaMax = [210, 75, 115], currentTotal = sum(items, (i) => i.current), bestCaseTotal = currentTotal + sum(items, (i) => i.remaining), priorities = items.filter((i) => i.remaining > 0).sort((a, b) => b.remaining - a.remaining).map((i) => ({ no: i.no, title: i.title, remaining: i.remaining, current: i.current, max: i.max })), penaltiesAtRisk = items.filter((i) => i.kind === "penalty" && (i.status === "pending" || i.status === "penalized")).map((i) => ({ no: i.no, title: i.title, current: i.current, max: i.max, unconfirmed: i.unconfirmed }));
  return { stage, stageLabel: st.label, items, areaCurrent, areaMax, currentTotal, bestCaseTotal, targetScore: TARGET, gapToTarget: Math.max(0, TARGET - currentTotal), reachableTarget: bestCaseTotal >= TARGET, currentBand: bandFor(currentTotal, CUT), bestCaseBand: bandFor(bestCaseTotal, CUT), priorities, penaltiesAtRisk };
}
var EXCLUDE = /음악|미술|체육|스포츠|예술|생활|중국어|일본어|독일어|프랑스어|스페인어|러시아어|아랍어|베트남어|한문/, MATHSCI = /수학|과학|물리|화학|생명|지구/, LEVEL = { A: 0, B: 1, C: 2, D: 3, E: 4 };
function gateMessage(status) {
  return status === "fail" ? "내신 관리가 최우선 과제입니다. 현재 내신 기준으로는 서류 평가에서 불리한 상태입니다. 남은 학기 전 과목 A 유지가 필수입니다. 특히 수학·과학은 B 1개도 발생하지 않도록 즉각적이고 철저하게 관리하십시오." : status === "warn" ? "내신 관리에 각별한 주의가 필요합니다. 남은 학기 전 과목 A 유지가 필수이며, 수학·과학은 B 1개도 허용되지 않습니다." : "현재 내신 기준은 안정적입니다. 남은 학기도 전 과목 A를 유지하십시오.";
}
function gateByStage(d, stage) {
  let terms = STAGES[stage].terms, list = (Array.isArray(d?.allGrades) ? d.allGrades : []).map((g) => ({ term: String(g.term || "").trim(), subject: String(g.subject || "").trim(), grade: (String(g.grade || "").toUpperCase().match(/[A-E]/) || [""])[0] })).filter((g) => g.grade && g.subject && terms.includes(g.term) && !EXCLUDE.test(g.subject)), below = list.filter((g) => LEVEL[g.grade] >= 1), mathSciB = below.filter((g) => MATHSCI.test(g.subject)), bList = below.filter((g) => g.grade === "B"), cList = below.filter((g) => LEVEL[g.grade] >= 2), reasons = [];
  mathSciB.length && reasons.push(`수학·과학 B 이하 ${mathSciB.length}개 (${mathSciB.map((g) => `${g.term} ${g.subject} ${g.grade}`).join(", ")})`), bList.length >= 3 && reasons.push(`B ${bList.length}개 (3개 이상)`), cList.length >= 1 && reasons.push(`C 이하 ${cList.length}개 (${cList.map((g) => `${g.term} ${g.subject} ${g.grade}`).join(", ")})`);
  let remainingTerms2 = SETEUK_TERMS.filter((t) => !terms.includes(t)).concat(["3-1"]), status = reasons.length ? "fail" : bList.length === 2 ? "warn" : "pass";
  return { status, counted: list.length, bCount: bList.length, cCount: cList.length, mathSciB: mathSciB.map((g) => `${g.term} ${g.subject} ${g.grade}`), belowA: below.map((g) => `${g.term} ${g.subject} ${g.grade}`), reasons, remainingTerms: remainingTerms2, mustKeepAllA: status !== "fail", message: gateMessage(status) };
}
var ALL_TERMS = ["1-1", "1-2", "2-1", "2-2", "3-1"], RANGE = { 3: [12, 15], 2: [8, 10], 1: [3, 4] }, PER_UNIT = { 4: 2, 5: 2, 6: 4, 7: 2, 8: 2, 9: 2, 13: 3, 14: 1, 19: 2, 20: 2, 21: 2, 22: 2, 23: 2, 25: 1, 28: 2 }, PER_TERM = [10, 11, 15, 16, 17], PER_YEAR = [12, 18, 26, 29], ITEM_CATS = { 4: "clubs", 5: "all_awards", 6: "sci_awards", 7: "math_research", 8: "sci_research", 9: "books_mathsci", 10: "seteuk_math", 11: "seteuk_sci", 12: "behavior_gifted", 13: "career", 14: "interest_activity", 15: "rec_math", 16: "rec_sci", 17: "rec_info", 18: "study_proactive", 19: "group_project", 20: "debate", 21: "help_share", 22: "leadership", 23: "rule_comply", 25: "books_general", 28: "officer_roles", 29: "peer_good" }, CAT_LABEL = { seteuk_math: "수학 세특", seteuk_sci: "과학 세특", rec_math: "수학 교사 추천", rec_sci: "과학 교사 추천", rec_info: "정보·기타 교사 추천", group_project: "협업·공동체", debate: "의사소통·토론", leadership: "리더십 역량", officer_roles: "학생회·임원", sci_research: "과학 탐구 주제", math_research: "수학 탐구 주제", seteuk_deep: "세특 탐구 깊이", behavior_gifted: "행동특성 종합의견", interest_activity: "진로·체험 활동", group_debate: "협업·토론", leadership_roles: "리더십·임원", teacher_top_rec: "교사 추천 표현", help_share: "나눔·배려", rule_comply: "규칙 준수·성실", peer_good: "교우관계 우수", study_proactive: "주도적 탐구태도", clubs: "동아리 이름", sci_awards: "수상·대회 이름", books_mathsci: "수학·과학 도서", books_general: "인문·일반 도서", career: "진로 희망", all_awards: "수상 이름(전체)" }, NAME_CATS = /* @__PURE__ */ new Set(["clubs", "sci_awards", "books_mathsci", "books_general", "career", "all_awards"]), remainingTerms = (stage) => {
  let st = STAGES[stage];
  return ALL_TERMS.filter((t) => !st.terms.includes(t));
};
function buildPlan(scores, stage) {
  let rem = remainingTerms(stage), k = rem.length, [lo, hi] = RANGE[Math.min(3, Math.max(1, k))], list = [], items = (scores.items || []).filter((i) => i.kind === "add" && i.no !== 27 && i.remaining > 0).sort((a, b) => b.remaining - a.remaining || a.no - b.no);
  for (let it of items) {
    let no = it.no, terms = [];
    if (PER_TERM.includes(no)) {
      let ts = rem.filter((t) => SETEUK_TERMS.includes(t));
      terms = ts.slice(0, Math.min(ts.length, Math.ceil(it.remaining / 4)));
    } else if (PER_YEAR.includes(no)) {
      let ts = rem.filter((t) => t.startsWith("2-"));
      ts.length && (terms = [ts[0]]);
    } else PER_UNIT[no] && (terms = rem.slice());
    terms.length && list.push({ no, terms });
  }
  list = list.slice(0, hi - 1);
  let tasks = [{ id: 1, itemNos: [1, 2, 3], term: "매 학기", count: 0, defense: true }];
  return list.forEach((c, i) => tasks.push({ id: i + 2, itemNos: [c.no], term: c.terms.join(" · "), count: 0 })), { terms: rem, range: [lo, hi], tasks, short: tasks.length < 3 };
}
function mergePlan(plan, ai, titles) {
  let m = new Map((Array.isArray(ai) ? ai : []).map((x) => [Number(x && x.id), x]));
  return plan.tasks.map((t) => {
    let a = m.get(t.id) || {}, title = t.defense ? "내신(성취도) 방어" : titles[t.itemNos[0]] || "항목 " + t.itemNos[0], what = t.defense ? String(a.what || "").trim() || "남은 학기 전 과목 A 유지하기" : `${title} 확보하기`;
    return { id: t.id, term: t.term, itemNos: t.itemNos, count: t.count, what, how: String(a.how || "").trim(), why: "연결 항목 " + t.itemNos.join("·") + "번" };
  });
}
var norm = (s) => String(s || "").toLowerCase().replace(/[^0-9a-z가-힣]/g, ""), tokens = (s) => new Set(String(s || "").toLowerCase().split(/[^0-9a-z가-힣]+/).filter((w) => w.length >= 2));
function strings(o, out = []) {
  return typeof o == "string" ? out.push(o) : Array.isArray(o) ? o.forEach((x) => strings(x, out)) : o && typeof o == "object" && Object.values(o).forEach((x) => strings(x, out)), out;
}
function collectOwn(extracted) {
  let all = strings(extracted || {}).map((x) => x.trim()).filter(Boolean);
  return { names: new Set(all.map(norm).filter(Boolean)), sents: all.filter((x) => x.length >= 12).map(tokens).filter((t) => t.size >= 3) };
}
function overlapsOwn(content, kind, own) {
  if (kind === "name") return own.names.has(norm(content));
  let t = tokens(content);
  if (t.size < 3) return own.names.has(norm(content));
  for (let s of own.sents) {
    let hit = 0;
    for (let w of t) s.has(w) && hit++;
    if (hit / t.size >= 0.7) return true;
  }
  return false;
}
var shuffle = (a, rnd = Math.random) => {
  let x = a.slice();
  for (let i = x.length - 1; i > 0; i--) {
    let j = Math.floor(rnd() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
};
var DATE_PAREN = /\s*[(（][^()（）]*(?:\d{4}\s*[.\-\/년]|\d{1,2}\s*월|\d{1,2}\s*일|\d+\s*시간)[^()（）]*[)）]/g, DATE_LEFT = /\d{4}\s*[.\-\/]\s*\d{1,2}|(?:19|20)\d\d\s*(?:년|학년도)|\d{1,2}\s*월\s*\d{1,2}\s*일/, SCHOOL_RE = /[가-힣]{2,}(?:초등학교|중학교|고등학교|대학교)/;
function cleanCase(s) {
  let t = String(s || "").replace(DATE_PAREN, "").replace(/\s{2,}/g, " ").trim();
  return !t || DATE_LEFT.test(t) || SCHOOL_RE.test(t) ? null : t;
}
function selectExamples(nos, pool, extracted, rnd = Math.random) {
  let own = collectOwn(extracted), byCat = {};
  nos.forEach((no) => {
    let c = ITEM_CATS[no];
    c && (byCat[c] = byCat[c] || []).push(no);
  });
  let out = {}, shortage = [];
  for (let [cat, list] of Object.entries(byCat)) {
    let kind = NAME_CATS.has(cat) ? "name" : "text", lo = kind === "name" ? 5 : 3, hi = kind === "name" ? 7 : 5, cands = shuffle([...new Set((pool[cat] || []).map(cleanCase).filter(Boolean))].filter((c) => !overlapsOwn(c, kind, own)), rnd), P = cands.length, L = list.length;
    P < lo * L && shortage.push({ category: cat, label: CAT_LABEL[cat] || cat, have: P, need: lo * L });
    let base = Math.min(hi, Math.floor(P / L)), extra = base >= hi ? 0 : P - base * L, at = 0;
    list.forEach((no, i) => {
      let n = Math.min(hi, base + (i < extra ? 1 : 0));
      out[no] = cands.slice(at, at + n), at += n;
    });
  }
  return { byItem: out, shortage };
}
function adviceItemList(scores) {
  return (scores.items || []).filter((i) => i.kind === "add" && i.no !== 27 && i.remaining > 0).sort((a, b) => b.remaining - a.remaining || a.no - b.no).slice(0, 6);
}
export { CUTOFFS, STAGES, bandFor, scoreByStage, gateMessage, gateByStage, remainingTerms, buildPlan, mergePlan, adviceItemList, selectExamples, cleanCase, ITEM_CATS, CAT_LABEL };
