// 생기부분석(School-Record) 서버 함수 api 배포본 v33 index.ts(sha256 f2f132621a229b7003f5559f950e1b202d0ee8d34fd891b0beeba7261b9821be) 의 합격 사례 거르기 부분 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
// 원본은 한 줄 압축이라 esbuild 로 줄만 나눴다(뜻은 같음). 만든 것: tests/server/wadmission/make_ex_original.mjs.
// AI 를 부르는 줄·지시문 글·접속 코드는 들어 있지 않다(만드는 스크립트가 검사). 끼운 것: 함수 머리·export, 아래 '바꿔 끼움' 한 곳.
//   바꿔 끼움: addExemplars 의 '{ data: have } = await db.from("exemplars").select("category,content")' → 'have = HAVE'(이미 저장된 사례 줄을 인자로 받음) · 번호 목록 줄의 'let ' 만 뺌(목록 글을 돌려주려고)
// deno-lint-ignore-file
import { cleanCase } from "./record_original.js";
var exNorm = (s) => String(s || "").replace(/\s+/g, " ").trim();
var EX_OUT = ["sci_doc", "sci_final", "gifted_doc", "gifted_final"];
var EX_TEXT = ["seteuk_math", "seteuk_sci", "rec_math", "rec_sci", "rec_info", "group_project", "debate", "leadership", "officer_roles", "sci_research", "math_research", "seteuk_deep", "behavior_gifted", "interest_activity", "group_debate", "leadership_roles", "teacher_top_rec", "help_share", "rule_comply", "peer_good", "study_proactive"];
var EX_NAME = ["clubs", "sci_awards", "books_mathsci", "books_general", "career", "all_awards"];
/** exemplarExtract: 근거 뽑기 결과(ex)·생기부 글(doc) → 사례 후보 */
export function extractItems(ex, doc) {
  let strs = (v) => v == null ? [] : typeof v == "string" ? [v] : Array.isArray(v) ? v.flatMap(strs) : typeof v == "object" ? Object.values(v).flatMap(strs) : [], pickArr = (o, names) => {
            if (!o || typeof o != "object") return [];
            let out = [];
            for (let [k, v] of Object.entries(o)) names.includes(k) ? out.push(...strs(v)) : v && typeof v == "object" && !Array.isArray(v) && out.push(...pickArr(v, names));
            return out;
          }, MAP = [["sci_research", "text", strs(ex.sciResearchExtracted)], ["math_research", "text", strs(ex.mathResearchExtracted)], ["seteuk_math", "text", pickArr(ex.mathSeteukExtracted, ["deepArr"])], ["seteuk_sci", "text", pickArr(ex.sciSeteukExtracted, ["deepArr"])], ["behavior_gifted", "text", pickArr(ex.mathSciBehaviorExtracted, ["giftedArr", "excellentArr"])], ["interest_activity", "text", strs(ex.interestMentionsExtracted)], ["group_project", "text", strs(ex.groupProjectsExtracted)], ["debate", "text", strs(ex.logicDebatesExtracted)], ["leadership", "text", strs(ex.leadershipExtracted)], ["officer_roles", "text", strs(ex.leadershipRolesExtracted)], ["rec_math", "text", pickArr(ex.mathRecommendExtracted, ["topRecArr"])], ["rec_sci", "text", pickArr(ex.sciRecommendExtracted, ["topRecArr"])], ["rec_info", "text", pickArr(ex.infoRecommendExtracted, ["topRecArr"])], ["clubs", "name", strs(ex.mathSciClubsExtracted)], ["sci_awards", "name", strs(ex.mathSciAwardsExtracted)], ["books_mathsci", "name", strs(ex.mathSciBooksExtracted)], ["books_general", "name", strs(ex.generalBooksExtracted)], ["career", "name", strs(ex.careerGoalsExtracted)], ["help_share", "text", strs(ex.helpSharingExtracted)], ["rule_comply", "text", strs(ex.ruleComplianceExtracted)], ["peer_good", "text", pickArr(ex.peerRelationsExtracted, ["altruisticArr"])], ["study_proactive", "text", pickArr(ex.studyAttitudeExtracted, ["proactiveArr"])], ["all_awards", "name", strs(ex.totalAwardsExtracted)]], items = [], dropped = 0, docN = doc.replace(/\s+/g, ""), seen = /* @__PURE__ */ new Set();
          for (let [category, kind, arr] of MAP) for (let raw of arr) {
            let content = exNorm(raw);
            if (content.length < 2 || content.length > 800) continue;
            let key = category + "|" + content;
            if (!seen.has(key)) {
              if (seen.add(key), kind === "text" && !docN.includes(content.replace(/\s+/g, ""))) {
                dropped++;
                continue;
              }
              let cc = cleanCase(content);
              if (!cc) {
                dropped++;
                continue;
              }
              items.push({ kind, category, content: cc });
            }
          }
  return { items, dropped };
}
/** exemplarExtract: 두 번째 거르기에 보낼 문장 번호·번호 목록 글, 답(keep) 적용 */
export function keepO(items, keep) {
  let plainDropped = 0, list = "";
  let texts = items.map((it, i) => ({ i, it })).filter((x) => x.it.kind === "text" && x.it.category !== "behavior_gifted");
  if (texts.length) {
    list = texts.map((x) => x.i + ". " + x.it.content).join(`
`); // 바꿔 끼움: 'let ' 만 뺌(번호 목록 글을 돌려주려고)
    if (Array.isArray(keep) && (keep.length > 0 || texts.length <= 5)) {
                let ks = new Set(keep.map((n) => Number(n))), filtered = items.filter((it, i) => it.kind !== "text" || it.category === "behavior_gifted" || ks.has(i));
                plainDropped = items.length - filtered.length, items.splice(0, items.length, ...filtered);
              }
  }
  return { items, plainDropped, sent: texts.map((x) => x.i), list };
}
/** addExemplars: 저장할 줄 고르기(b = 화면이 보낸 몸통, HAVE = 이미 저장된 사례 줄) */
export function addO(b, HAVE) {
  let list = Array.isArray(b.items) ? b.items.slice(0, 500) : [], have = HAVE, seen = new Set((have || []).map((x) => x.category + "|" + exNorm(x.content))), rows = [], skipped = 0;
  for (let it of list) {
        let content = exNorm(it.content), cat = it.category, kind = EX_TEXT.includes(cat) ? "text" : EX_NAME.includes(cat) ? "name" : "";
        if (!kind || content.length < 2 || content.length > 800) {
          skipped++;
          continue;
        }
        let key = cat + "|" + content;
        if (seen.has(key)) {
          skipped++;
          continue;
        }
        seen.add(key), rows.push({ kind, category: cat, content, outcome: EX_OUT.includes(it.outcome) ? it.outcome : null, file_id: /^[0-9a-f-]{36}$/.test(String(it.fileId || "")) ? it.fileId : null });
      }
  return { rows, skipped };
}
