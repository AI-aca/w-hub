// 화면 시험용 가짜 AI(Gemini) — 시험 서버(serve.ts)의 서버 함수가 부르는 AI 주소를 이 PC 안에서 받는다. 실제 구글에는 아무것도 보내지 않는다.
// 어떤 응답을 낼지는 지시문 안의 표지로 고른다(화면 시험이 시험 DB 의 ai.prompts 에 넣는다 — 서버 시험 admission_api_test.ts 와 같은 표지):
//   PDF(inline_data) → 가상 생기부 글자 + 올린 파일 글자 그대로 ·<<A1>> <<A2>> <<A3>> <<GATE>> → 가상 근거(makeExtract 씨앗 63)를 넷으로 나눈 것 · ADVICE → 가상 조언.
//   <<ESSAY>> → 자소서 AI 도움받기·체크리스트용 가상 글(마크다운) · <<IQ>> → 예상질문 가상 묶음 둘(JSON).
//   온라인 진단(서버 시험 diag_grade_test.ts 와 같은 표지): <<GRADE>> → 서술형 점수(만점 - 1, 0 아래로 안 감)·가상 의견 · <<OVERALL>> → 가상 종합 코멘트 · <<SECTION>> → 영역 다섯 가상 코멘트.
//   문항 보조(화면 시험 diag_papers.spec.ts): <<QA>> 문항 분석 · <<QC>> 보기 만들기 · <<QM>> 모범답안 · <<QR>> 지문 다듬기.
//   표지가 없으면 400 '가짜 AI: 이 시험이 정하지 않은 지시문'(밖으로 나가지 않음 — 예전에는 가짜 키로 실제 구글에 가서 400 을 받았다).
//   시험지 사진·PDF 올려 분석(항목 150): <<EX_ORIENT>>{"f1p2":90}<<END>> → 그 쪽 돌림 · <<EX_READ>>{시험 정보}<<END>> → 첫 쪽에 그 시험 정보(detected_meta, 스캔 PDF 면 쪽 둘의 배열) ·
//   <<EX_ANALYZE>> → 가상 문항 셋(EXAM_QS — 뒤에 {"q1":{칸:값}}<<END>> 가 있으면 그 칸을 바꿈) · <<EX_SUMMARY>> → 가상 총평(EXAM_SUMMARY). 표지 뒤 JSON 은 화면 시험이 지시문에 넣는다.
//   쪽 차례 표지(가상 시험지 묶음 — PDF 한 개의 쪽과 같은 쪽을 그림 여러 장으로 올린 것이 같은 답을 받게): 쪽 열쇠 f<파일>p<쪽> 의 차례 #N = 파일이 1이면 쪽 번호, 아니면 파일 번호.
//     <<EX_ORIENT>>{"#2":180}<<END>> → 그 차례 쪽 돌림 · <<EX_PAGES>>{"#1":{원문}, …}<<END>> → 그 차례 쪽의 원문(kind·questions·shared), 첫 쪽에 <<EX_READ>> 시험 정보(쪽 원문에 detected_meta 를 적으면 그 쪽은 그것 — 쪽마다 다른 시험 정보).
// 부른 기록은 시험 서버의 가짜 구글 포트 /ai-calls(GET 보기 · DELETE 비우기)로 본다(serve.ts).
import { makeExtract, rng } from "../server/wadmission/gen.ts";

type J = Record<string, unknown>;
export interface AiCall { kind: string; text: string }
/** 가짜 모델 목록(화면 시험 ai_models.spec.ts) */
export const FAKE_MODELS = ["test-model", "fake-fast", "fake-lite", "gemini-3.8-flash"];
const AI_HOST = "https://generativelanguage.googleapis.com/";
const FULL = makeExtract(rng(63), true);
const keys = Object.keys(FULL), part = (i: number) => Object.fromEntries(keys.filter((_, k) => k % 4 === i).map((k) => [k, FULL[k]]));
/** <<IQ>> 가 돌려주는 예상질문(화면 시험이 같은 글로 확인) */
export const FAKE_IQ = [1, 2].map((i) => ({ qNum: i, mainCategory: "가상 대분류", subCategory: `가상 AI 중분류 ${i}`, subTitle: `가상 AI 소제목 ${i}`,
  mainQuestion: `가상 AI 면접 질문 ${i}`, intention: `가상 AI 의도 ${i}`, tailQuestions: [`가상 AI 꼬리 ${i}`] }));
const ADVICE = { summary: "가상 종합 의견", itemAdvice: [], plan: [{ id: 1, what: "가상 할 일", how: "가상 방법" }], finalChecks: ["가상 점검"], penaltyWarnings: ["가상 주의"] };

/** 시험지 사진·PDF 올려 분석의 가상 문항(③)·총평(④) — 화면 시험이 같은 글로 확인. 셋째 문항 난이도 특상은 선택 목록 밖(검수에서 고르게).
 *  모양은 원장님 지시문 ③ 의 출력 그대로(uncertain 불리언 · category — 독립 점검 Rvk98 좋은 13) */
export const EXAM_QS = [
  { id: "q1", number: "1", question_format: "객관식", content: "가상 일차함수 그래프의 기울기를 구하는 문항입니다.", unit: "", difficulty: "중", difficulty_reason: "기본 개념 문항입니다.", category: "일반/교과", note: "", uncertain: false },
  { id: "q2", number: "2", question_format: "객관식", content: "가상 연립방정식 활용 문항입니다.", unit: "", difficulty: "상", difficulty_reason: "계산 단계가 많습니다.", category: "일반/교과", note: "", uncertain: false },
  { id: "q3", number: "서답형 1", question_format: "서답형", content: "가상 확률 서술 문항입니다.", unit: "", difficulty: "특상", difficulty_reason: "서술 문항입니다.", category: "융합", note: "", uncertain: true },
];
export const EXAM_SUMMARY = "가상 총평: 개념과 계산이 고르게 출제되었습니다.";
const between = (t: string, mark: string): J => { try { return JSON.parse(t.split(mark)[1]?.split("<<END>>")[0] || "{}") as J; } catch { return {}; } };
/** 쪽 열쇠의 차례(#N): 한 파일(PDF)이면 쪽 번호, 그림 여러 장이면 파일 번호 */
const idxOf = (page: string) => { const m = page.match(/^f(\d+)p(\d+)$/); return m ? (m[1] === "1" ? Number(m[2]) : Number(m[1])) : 0; };
function examReply(kind: string, text: string): string {
  if (kind === "ORIENT") { const page = text.match(/\[page_id\] (f\d+p\d+)/)?.[1] ?? "", o = between(text, "<<EX_ORIENT>>"); return JSON.stringify({ page_id: page, rotate_cw: Number(o[page] ?? o[`#${idxOf(page)}`] ?? 0), review_reason: "" }); }
  // 스캔 PDF 바로 분석(서버가 [입력] 에 "pdf":true·"file":"f<순서>" 를 넣음): 쪽 둘의 배열, 첫 쪽에 시험 정보
  if (kind === "READ" && /"pdf":true/.test(text)) {
    const file = text.match(/"file":"(f\d+)"/)?.[1] ?? "f1";
    return JSON.stringify([1, 2].map((n) => ({ page_id: `${file}p${n}`, kind: "시험문항", questions: [{ number: String(n), blocks: [{ type: "text", text: `가상 PDF 문항 글 ${n}` }] }],
      detected_meta: n === 1 ? between(text, "<<EX_READ>>") : null })));
  }
  if (kind === "READ" && text.includes("<<EX_PAGES>>")) {
    const page = text.match(/"page_id":"(f\d+p\d+)"/)?.[1] ?? "", n = idxOf(page);
    const own = (between(text, "<<EX_PAGES>>")[`#${n}`] ?? {}) as J;
    return JSON.stringify({ page_id: page, kind: "시험문항", shared: [], review: [], ...own, detected_meta: own.detected_meta ?? (n === 1 ? between(text, "<<EX_READ>>") : null) });
  }
  if (kind === "READ") {
    const page = text.match(/"page_id":"(f\d+p\d+)"/)?.[1] ?? "";
    return JSON.stringify({ page_id: page, kind: "시험문항", exam_title: "", cover_scope_text: "", shared: [], questions: [{ number: "1", continued: false, points: "", answer: "", blocks: [{ type: "text", text: "가상 문항 글" }] }], review: [],
      detected_meta: page === "f1p1" ? between(text, "<<EX_READ>>") : null });
  }
  // <<EX_ANALYZE>>{"q1":{"note":"…"}}<<END>> → 그 id 문항 칸을 바꿔 돌려줌(항목 150 걷기 — 비고 · 범주 채우기). 표지만 있으면 EXAM_QS 그대로
  if (kind === "ANALYZE") { const p = text.includes("<<EX_ANALYZE>>{") ? between(text, "<<EX_ANALYZE>>") : {}; return JSON.stringify({ subject_check: "match", questions: EXAM_QS.map((q) => ({ ...q, ...((p[q.id] as J | undefined) ?? {}) })) }); }
  return EXAM_SUMMARY;
}

/** 이 표지들을 지시문으로 넣으면 진단 한 번(글자 바꾸기 → 근거 뽑기 넷 → 조언)이 가짜 AI 로 끝까지 돈다 */
export const FAKE_PROMPTS: Record<string, string> = {
  pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}",
  essay_help: "<<ESSAY>>", essay_check: "<<ESSAY>>", iq_ps: "<<IQ>>", iq_record: "<<IQ>>",
};

/** 전역 fetch 를 감싼다(서버 함수를 가져오기 전에 부른다). 기록 목록을 돌려준다 */
export function installFakeAi(): AiCall[] {
  const calls: AiCall[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = u instanceof Request ? u.url : String(u);
    if (!url.startsWith(AI_HOST)) return real(u, init);
    // 모델 목록 조회(관리 › AI 기능별 모델의 이름 확인): 시험이 아는 이름 넷 + 글을 만들지 못하는 것 하나
    if (url.includes("/models?")) return Response.json({ models: [...FAKE_MODELS.map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ["generateContent"] })), { name: "models/fake-embed", supportedGenerationMethods: ["embedContent"] }] });
    let parts: J[] = [];
    try { parts = (JSON.parse(String(init?.body)).contents?.[0]?.parts ?? []) as J[]; } catch { /* 아래에서 모르는 지시문 */ }
    const text = parts.map((p) => String(p.text ?? "")).join("");
    const ex = text.match(/<<EX_(ORIENT|READ|ANALYZE|SUMMARY)>>/)?.[1];
    if (ex) {
      calls.push({ kind: `exam_${ex.toLowerCase()}`, text: text.slice(0, 200) });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: examReply(ex, text) }] } }] }), { headers: { "content-type": "application/json" } });
    }
    const kind = parts[0]?.inline_data ? "pdf" : (text.match(/<<(A1|A2|A3|GATE|ESSAY|IQ|GRADE|OVERALL|SECTION|QA|QC|QM|QR)>>/)?.[1] ?? (text.startsWith("ADVICE") ? "advice" : "?"));
    calls.push({ kind, text: text.slice(0, 200) });
    if (kind === "?") return new Response(JSON.stringify({ error: { message: "가짜 AI: 이 시험이 정하지 않은 지시문" } }), { status: 400 });
    // PDF 는 올린 파일의 글자를 그대로 돌려준다(시험이 PDF 안에 넣은 가상 이름·학교로 일괄 올리기의 이름 확인을 끝까지 본다)
    const pdfText = () => { try { return new TextDecoder().decode(Uint8Array.from(atob(String((parts[0].inline_data as J).data)), (c) => c.charCodeAt(0))).replaceAll("\0", ""); } catch { return ""; } }; // 진짜 PDF 의 0 글자는 DB 글 칸에 들어가지 않아 뺀다
    const out = kind === "pdf" ? `가상 생기부 글자: 1학년 1학기 수학 A\n${pdfText()}`
      : kind === "advice" ? JSON.stringify(ADVICE)
      : kind === "ESSAY" ? "### 가상 AI 결과\n- 가상 **AI 조언** 한 줄"
      : kind === "IQ" ? JSON.stringify(FAKE_IQ)
      : kind === "GRADE" ? JSON.stringify({ score: Math.max(0, Number(text.match(/"max_score":([\d.]+)/)?.[1] ?? 1) - 1), feedback: "✅ 가상 AI 채점 의견" })
      : kind === "OVERALL" ? JSON.stringify({ comment: "🎯 가상 AI 종합 코멘트" })
      : kind === "QA" ? JSON.stringify({ difficulty: "상", sub_type: "가상 세부영역", keywords: "가상 키워드" })
      : kind === "QC" ? JSON.stringify({ answer: "가상 AI 정답", wrong: ["가상 AI 오답 1", "가상 AI 오답 2", "가상 AI 오답 3"] })
      : kind === "QM" ? JSON.stringify({ answer: "가상 AI 모범답안" })
      : kind === "QR" ? JSON.stringify({ text: "가상 AI 다듬은 지문" })
      : kind === "SECTION" ? JSON.stringify({ comments: Object.fromEntries(["Grammar", "Writing", "Reading", "Listening", "Vocabulary"].map((k) => [k, `가상 AI ${k} 코멘트`])) })
      : JSON.stringify(part({ A1: 0, A2: 1, A3: 2, GATE: 3 }[kind as "A1"]));
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }), { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return calls;
}
