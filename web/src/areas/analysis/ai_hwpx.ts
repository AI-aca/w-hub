// 문항 입력 › [한글 파일로 내려받기](.hwpx)(항목 150): 저장된 문항으로 시험지 한글 파일을 브라우저에서 바로 만든다(shared/core/hwpx buildExamHwpx — 만든 뒤 스스로 검사).
//   작성기는 처음 누를 때만 불러온다(첫 화면 묶음 크기를 늘리지 않게). 기관 이름은 코드에 적지 않고 서버에서 받은 센터 표시 이름을 쓴다.
//   문항 그림: 저장된 시험을 확정한 AI 분석(anaAiCheck done_run)의 원문에 figure(box: [위, 왼쪽, 아래, 오른쪽] 0~1000)가 있으면
//   그 쪽 그림(회전 보정본, 없으면 본 그림)에서 그 영역을 Canvas 로 잘라 PNG 로 넣는다(같은 번호 문항 뒤). 쪽 그림이 없는 쪽(스캔 PDF 바로 분석)·
//   열람 권한(anaAiCheck 는 입력 권한)·그림을 받지 못한 경우는 그림만 빼고 만든다.
import { api } from "../../shared/core/api";
import type { HwpxBlock } from "../../shared/core/hwpx";
import { errMsg, toast } from "../../shared/ui/ui";
import { A, centerName, keyArgs, schoolOf } from "./state";
import { E } from "./editor";
import { cropPng } from "./ai_image";
import type { GetRes } from "./ai_state";

/** 쪽 본 그림 긴 변 2000px ≈ A4 긴 변 → 원래 크기에 가깝게(작성기가 단 폭으로 줄인다) */
const PAGE_DPI = 170;
type Fig = { page: string; box: number[] };
const isBox = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length === 4 && v.every((x) => typeof x === "number" && Number.isFinite(x)) && v[2] > v[0] && v[3] > v[1];

/** 확정한 분석의 원문에서 문항 번호 → 그림 자리(쪽 차례대로). 분석이 없거나 볼 수 없으면 null */
async function figuresOf(): Promise<{ runId: number; byNo: Map<string, Fig[]> } | null> {
  let runId = 0;
  try { runId = (await api<{ done_run: { id: number } | null }>("anaAiCheck", keyArgs())).done_run?.id ?? 0; } catch { return null; }
  if (!runId) return null;
  const g = await api<GetRes>("anaAiGet", { run_id: runId, with_text: true });
  const byNo = new Map<string, Fig[]>();
  for (const p of g.pages) {
    const qs = (p.transcript_edit ?? p.transcript)?.questions;
    if (!Array.isArray(qs)) continue;
    for (const q of qs as { number?: unknown; blocks?: unknown }[]) {
      const no = String(q?.number ?? "").trim();
      if (!no || !Array.isArray(q.blocks)) continue;
      for (const b of q.blocks as { type?: unknown; box?: unknown }[]) {
        if (b?.type === "figure" && isBox(b.box)) byNo.set(no, [...(byNo.get(no) ?? []), { page: p.page_key, box: b.box }]);
      }
    }
  }
  return byNo.size ? { runId, byNo } : null;
}

/** 문항 번호 → 넣을 그림 블록. 빠진 그림 수(쪽 그림 없음은 세지 않음 — PDF 쪽) */
async function figureBlocks(nos: string[]): Promise<{ blocks: Map<string, HwpxBlock[]>; missed: number; failed?: boolean }> {
  const blocks = new Map<string, HwpxBlock[]>();
  let missed = 0;
  let f: Awaited<ReturnType<typeof figuresOf>>;
  try { f = await figuresOf(); } catch { return { blocks, missed, failed: true }; }
  if (!f) return { blocks, missed };
  const urls = new Map<string, { url: string; pdf: boolean } | null>();
  for (const no of nos) {
    for (const x of f.byNo.get(no) ?? []) {
      if (!urls.has(x.page)) {
        try { urls.set(x.page, await api<{ url: string; pdf?: boolean }>("anaAiImage", { run_id: f.runId, page_key: x.page, which: "fixed" }).then((r) => ({ url: r.url, pdf: r.pdf === true }))); } catch { urls.set(x.page, null); }
      }
      const u = urls.get(x.page);
      if (u?.pdf) continue;
      try {
        if (!u) throw new Error("no url");
        const c = await cropPng(u.url, x.box);
        blocks.set(no, [...(blocks.get(no) ?? []), { type: "figure", png: c.png, w: c.w, h: c.h, dpi: PAGE_DPI, name: `q${no}_${x.page}.png` }]);
      } catch { missed++; }
    }
  }
  return { blocks, missed };
}

let lastUrl = "";
export async function downloadHwpx(): Promise<void> {
  const rows = E.rows.filter((r) => r.id > 0);
  if (!rows.length) { toast("저장된 문항이 없습니다.", "bad"); return; }
  try {
    const [{ buildExamHwpx }, figs] = await Promise.all([import("../../shared/core/hwpx"), figureBlocks(rows.map((r) => String(r.no).trim()))]);
    const name = `${schoolOf()?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period} ${A.subject}`.trim();
    const bytes = buildExamHwpx({
      title: `${A.year}학년도 ${name}`, brand: centerName() || undefined, columns: 2,
      questions: rows.map((r) => ({
        number: r.no, tag: [r.unit.replace(/^\[[^\]]*\]\s*/, "").replace(/\s*\([^)]*\)$/, ""), r.difficulty ? `난이도 ${r.difficulty}` : ""].filter(Boolean).join(" · "),
        blocks: [{ type: "text", text: r.content || "(문항 내용 없음)" }, ...(figs.blocks.get(String(r.no).trim()) ?? [])],
      })),
    });
    const blob = new Blob([bytes as BlobPart], { type: "application/hwp+zip" });
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    const url = lastUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${A.year} ${name}.hwpx`.replace(/[\\/:*?"<>|]/g, "_");
    document.body.appendChild(a); a.click(); a.remove();
    const lost = figs.failed ? " 문항 그림 정보를 받지 못해 그림은 빼고 만들었습니다." : figs.missed ? ` 문항 그림 ${figs.missed}개는 넣지 못했습니다.` : "";
    toast(`한글 파일을 내려받았습니다.${lost}`, lost ? "bad" : "ok");
  } catch (e) { toast(`한글 파일을 만들지 못했습니다: ${errMsg(e)}`, "bad"); }
}
