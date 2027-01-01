// 응시 화면: 제출이 끝내 안 될 때 답을 파일로 내려받기(대조서 B-05 — 원본 _downloadAnswerTxt, 제출 실패 때 TXT 만 남기던 것).
//   선생님이 이 파일을 보고 응시 기록을 손으로 넣거나(성적 › 온라인 진단 점수 직접 넣기) 이어하기 코드로 다시 보게 한다.
//   파일 = 사람이 읽는 줄(번호·고른 보기·쓴 답) + 마지막 줄에 문항 번호 → 답(JSON). 점수·정답은 없다(화면에도 없음).
import { download } from "../../../shared/core/pdf";
import type { ExamPaper, ExamQuestion } from "./types";
import { choiceMark } from "./paper";
import { kstDay, kstHm } from "../../../shared/core/kst";

const ymd = (d: Date) => kstDay(d); // 한국 날짜(shared/core/kst)

/** 답 한 칸의 한도(서버 areas/diag/exam.ts answersIn 과 같음 — 한 답이라도 넘으면 서버가 같이 보낸 답을 모두 거절한다) */
export const ANSWER_MAX = 10_000;
export const answerLen = (v: string | undefined): number => [...(v ?? "")].length;
/** 한도를 넘긴 문항(번호 · 글자 수) */
export const overAnswers = (p: ExamPaper, answers: Record<string, string>): { no: number | string; n: number }[] =>
  p.questions.map((q) => ({ no: q.no, n: answerLen(answers[q.id]) })).filter((x) => x.n > ANSWER_MAX);
/** 서버에 보낼 답: 넘긴 답은 앞 10,000자까지(쓴 글 전체는 화면과 이 PC 에 남고, 화면이 그 사실을 알린다) */
export const sendAnswers = (answers: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(answers).map(([k, v]) => [k, answerLen(v) > ANSWER_MAX ? [...v].slice(0, ANSWER_MAX).join("") : v]));

/** 사람이 읽는 답: 객관식은 고른 보기 번호 모양, 글은 그대로 */
export const shownAnswer = (q: ExamQuestion, v: string | undefined): string => {
  const a = (v ?? "").trim();
  return !a ? "(답 없음)" : q.kind === "choice" ? a.split(",").filter(Boolean).map((k) => choiceMark(q.label, Number(k) - 1)).join(" ") : a;
};

/** 파일 글. cut = 제출은 됐지만 한도를 넘겨 잘린 답이 있을 때 · again = 앞서 제출된 뒤에 고친 답이 있을 때 */
export function answerText(name: string, p: ExamPaper, answers: Record<string, string>, now = new Date(), why: "" | "cut" | "again" = ""): string {
  const lines = p.questions.map((q) => `${q.no}번: ${shownAnswer(q, answers[q.id]).replace(/\r?\n/g, " / ")}`);
  return [
    why === "again" ? "[답 전체 — 앞서 제출된 뒤에 고친 답이 있어 내려받은 파일]" : why === "cut" ? `[답 전체 — ${ANSWER_MAX.toLocaleString()}자를 넘어 앞부분만 제출된 답이 있어 내려받은 파일]` : "[답 백업 — 제출이 되지 않아 내려받은 파일]",
    `응시자: ${name}`,
    `시험지: ${p.title}`,
    `내려받은 때: ${ymd(now)} ${kstHm(now)}`,
    "",
    ...lines,
    "",
    "=== 아래 줄은 문항 번호 → 답(고친 글자 없이 그대로) ===",
    JSON.stringify(Object.fromEntries(p.questions.map((q) => [q.no, answers[q.id] ?? ""]))),
    "",
  ].join("\n");
}

/** 파일 이름: 이름(날짜).txt — 파일 이름에 못 쓰는 글자는 뺀다 */
export const answerFileName = (name: string, now = new Date()): string => `${(name || "응시자").replace(/[\\/:*?"<>|]/g, "")}(${ymd(now)}).txt`;

/** 내려받기(브라우저) */
export function downloadAnswers(name: string, p: ExamPaper, answers: Record<string, string>, why: "" | "cut" | "again" = ""): void {
  download(new TextEncoder().encode(answerText(name, p, answers, new Date(), why)), answerFileName(name), "text/plain;charset=utf-8");
}
