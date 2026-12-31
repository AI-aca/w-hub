// W-HUB 서버 함수 api. 모든 요청은 POST { action, token?, ws?, ... }.
// 액션은 areas/*/actions.ts 에서 defineAction 으로만 만든다(권한 선언 필수).
import core from "./areas/core/actions.ts";
import admin from "./areas/admin/actions.ts";
import adminMerge from "./areas/admin/merge.ts";
import students from "./areas/students/actions.ts";
import classSetup from "./areas/class/setup.ts";
import classTimetable from "./areas/class/timetable.ts";
import classPlan from "./areas/class/plan.ts";
import classPlanGrid from "./areas/class/plan_grid.ts";
import classTtView from "./areas/class/tt_view.ts";
import classRoster from "./areas/class/roster.ts";
import classMoves from "./areas/class/moves.ts";
import classBoard from "./areas/class/board.ts";
import classNext from "./areas/class/next.ts";
import classNotes from "./areas/class/board_notes.ts";
import classSyllabus from "./areas/class/syllabus.ts";
import classReportMore from "./areas/class/report_more.ts";
import weekly from "./areas/weekly/actions.ts";
import weeklyMockMax from "./areas/weekly/mock_max.ts";
import weeklyDash from "./areas/weekly/dashboard.ts";
import weeklyFocus from "./areas/weekly/focus.ts";
import weeklyReport from "./areas/weekly/report.ts";
import weeklyExam from "./areas/weekly/exam.ts";
import weeklyReview from "./areas/weekly/review.ts";
import weeklyCarried from "./areas/weekly/carried.ts";
import weeklyWeek from "./areas/weekly/week.ts";
import mockExams from "./areas/mock/exams.ts";
import mockScores from "./areas/mock/scores.ts";
import mockReport from "./areas/mock/report.ts";
import mockImport from "./areas/mock/import.ts";
import naesinExams from "./areas/naesin/exams.ts";
import naesinRows from "./areas/naesin/rows.ts";
import naesinSync from "./areas/naesin/sync.ts";
import naesinRoster from "./areas/naesin/roster.ts";
import analysis from "./areas/analysis/actions.ts";
import admission from "./areas/admission/actions.ts";
import daily from "./areas/daily/actions.ts";
import brand from "./areas/brand/actions.ts";
import bank from "./areas/bank/actions.ts";
import diag from "./areas/diag/actions.ts";
import diagExam from "./areas/diag/exam.ts";
import { type Action, type Ctx, runAction } from "./lib/registry.ts";
import { Fail } from "./lib/util.ts";
import { config } from "./lib/config.ts";
import { errLog } from "./lib/errlog.ts";

const ACTIONS = new Map<string, Action>();
for (const a of [...core, ...admin, ...adminMerge, ...students, ...classSetup, ...classTimetable, ...classPlan, ...classPlanGrid, ...classTtView, ...classRoster, ...classMoves, ...classBoard, ...classNext, ...classNotes, ...classSyllabus, ...classReportMore, ...weekly, ...weeklyMockMax, ...weeklyDash, ...weeklyFocus, ...weeklyReport, ...weeklyExam, ...weeklyReview, ...weeklyCarried, ...weeklyWeek, ...mockExams, ...mockScores, ...mockReport, ...mockImport, ...naesinExams, ...naesinRows, ...naesinSync, ...naesinRoster, ...analysis, ...admission, ...daily, ...brand, ...bank, ...diag, ...diagExam]) {
  if (ACTIONS.has(a.name)) throw new Error(`액션 이름 중복: ${a.name}`);
  ACTIONS.set(a.name, a);
}
export const actionNames = () => [...ACTIONS.keys()];

function cors(origin: string | null, origins: string[]): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin && origins.includes(origin) ? origin : origins[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

export async function handle(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  let origins: string[];
  try { origins = (await config()).origins; } catch (e) {
    errLog("config", e); // 오류 글 없이 종류·번호·위치만(lib/errlog.ts)
    return new Response(JSON.stringify({ ok: false, error: "서버 설정을 읽지 못했습니다." }), { status: 500, headers: { "Content-Type": "application/json; charset=utf-8" } });
  }
  const headers = { ...cors(origin, origins), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
  const out = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return out(405, { ok: false, error: "POST만 받습니다." });
  if (origin && !origins.includes(origin)) return out(403, { ok: false, error: "허용되지 않은 출처입니다." });

  let body: Record<string, unknown>;
  try {
    const text = await req.text();
    if (text.length > 7_500_000) throw new Error("too big"); // 요청 상한 약 7.5MB(항목 99 때 정함). 우수자는 이제 그림 없이 가린 명단만 보낸다(2026-12-14)
    body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not object");
  } catch (_) {
    return out(400, { ok: false, error: "요청 형식이 올바르지 않습니다." });
  }
  const a = ACTIONS.get(String(body.action ?? ""));
  if (!a) return out(400, { ok: false, error: "알 수 없는 요청입니다." });
  const ctx: Ctx = {
    ip: (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown",
    ua: req.headers.get("user-agent") ?? "",
  };
  try {
    return out(200, await runAction(a, body, ctx));
  } catch (e) {
    if (e instanceof Fail) return out(e.status, { ...e.extra, ok: false, error: e.message, code: e.code });
    errLog(String(body.action), e); // 오류 종류·번호·표/제약/칸 이름·위치 줄만(DB 오류 글에 든 칸 값이 로그에 남지 않게, lib/errlog.ts)
    return out(500, { ok: false, error: "서버 오류가 발생했습니다. 잠시 뒤 다시 시도해 주세요.", code: "server" });
  }
}
