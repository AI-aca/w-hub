// 응시 화면: 제출이 끝내 안 될 때 답을 파일로 내려받기(대조서 B-05 — 원본 _downloadAnswerTxt, 제출 실패 때 TXT 만 남기던 것).
//   선생님이 이 파일을 보고 응시 기록을 손으로 넣거나(성적 › 온라인 진단 수동 입력) 이어하기 코드로 다시 보게 한다.
//   파일 = 사람이 읽는 줄(번호·고른 보기·쓴 답) + 마지막 줄에 문항 번호 → 답(JSON). 점수·정답은 없다(화면에도 없음).
import { download } from "../../../shared/core/pdf";
import type { ExamPaper } from "./types";
import { choiceMark } from "./paper";

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 파일 글 */
export function answerText(name: string, p: ExamPaper, answers: Record<string, string>, now = new Date()): string {
  const lines = p.questions.map((q) => {
    const a = (answers[q.id] ?? "").trim();
    const shown = !a ? "(답 없음)" : q.kind === "choice" ? a.split(",").filter(Boolean).map((k) => choiceMark(q.label, Number(k) - 1)).join(" ") : a;
    return `${q.no}번: ${shown.replace(/\r?\n/g, " / ")}`;
  });
  return [
    "[답 백업 — 제출이 되지 않아 내려받은 파일]",
    `응시자: ${name}`,
    `시험지: ${p.title}`,
    `내려받은 때: ${ymd(now)} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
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
export function downloadAnswers(name: string, p: ExamPaper, answers: Record<string, string>): void {
  download(new TextEncoder().encode(answerText(name, p, answers)), answerFileName(name), "text/plain;charset=utf-8");
}
