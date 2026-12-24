// 일일보고 › 바뀐 내역 옆창(공용 history_drawer). 일별 = 그 날, 월별 = 그 달, 설정 = 기준값·달 마감·설정만(서버 dailyLog 의 day · month · setup).
// 주 단위는 서버가 받지 않아 주별 보고에는 두지 않는다(고친 것은 그 날 일별 보고의 바뀐 내역에서 본다).
import { api } from "../../shared/core/api";
import { openHistoryDrawer, type HistoryRow } from "../../shared/ui/history_drawer";
import { ymd } from "../../shared/ui/ui";
import { monthTitle } from "./export";

interface LogRow { id: number; at: string; by_name: string; kind_ko: string; target_ko: string; field_ko: string; label: string; before: unknown; after: unknown; before_ko: string | null; after_ko: string | null }

export function openLog(scope: { day: string } | { month: string } | { setup: true }): void {
  let before: number | null = null;
  const isDay = "day" in scope, isSetup = "setup" in scope;
  openHistoryDrawer({
    title: "바뀐 내역",
    subtitle: isDay ? `일별 보고 · ${ymd(scope.day)}` : isSetup ? "일일보고 설정 · 기준값 · 달 마감 · 입력 도움" : `월별 보고 · ${monthTitle(scope.month)}`,
    empty: isDay ? "이 날 바뀐 내역이 아직 없습니다." : isSetup ? "설정을 바꾼 내역이 아직 없습니다." : "이 달 바뀐 내역이 아직 없습니다.",
    load: async ({ more }) => {
      if (!more) before = null;
      const r = await api<{ rows: LogRow[]; next: number | null }>("dailyLog", { ...scope, ...(before ? { before } : {}), limit: 50 });
      before = r.next;
      // 금액처럼 큰 수는 화면 다른 곳과 같이 세 자리마다 쉼표(300000 → 300,000 — 12-22 걷기). 학년 같은 작은 수는 그대로
      const num = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+$/.test(v) ? Number(v) : NaN; return Number.isFinite(n) && Math.abs(n) >= 1000 ? n.toLocaleString() : null; };
      const show = (v: unknown, ko: string | null) => ko ?? (v == null || v === "" ? "빈칸" : Array.isArray(v) ? v.join(" · ") : typeof v === "object" ? "" : typeof v === "boolean" ? (v ? "예" : "아니오") : num(v) ?? String(v));
      const rows: HistoryRow[] = r.rows.map((l) => ({
        id: l.id, at: l.at, who: l.by_name || "-", action: l.kind_ko, target: [l.target_ko, l.label].filter(Boolean).join(" · "), field: l.field_ko,
        diff: l.field_ko ? `${show(l.before, l.before_ko)} → ${show(l.after, l.after_ko)}` : "", undoable: false,
      }));
      return { rows, more: r.next != null };
    },
    note: isSetup ? "기준값을 바꾸면 그 날부터 학생수가 다시 셈해집니다. 되돌리려면 같은 값을 다시 넣습니다." : "삭제한 줄은 그 날 일별 보고 아래 ‘삭제한 줄’에서 되살립니다.",
  });
}
