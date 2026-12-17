// 문항 입력 › [한글 파일로 내려받기](.hwpx)(항목 150): 저장된 문항으로 시험지 한글 파일을 브라우저에서 바로 만든다(shared/core/hwpx buildExamHwpx — 만든 뒤 스스로 검사).
//   작성기는 처음 누를 때만 불러온다(첫 화면 묶음 크기를 늘리지 않게). 기관 이름은 코드에 적지 않고 서버에서 받은 센터 표시 이름을 쓴다.
import { errMsg, toast } from "../../shared/ui/ui";
import { A, centerName, schoolOf } from "./state";
import { E } from "./editor";

let lastUrl = "";
export async function downloadHwpx(): Promise<void> {
  const rows = E.rows.filter((r) => r.id > 0);
  if (!rows.length) { toast("저장된 문항이 없습니다.", "bad"); return; }
  try {
    const { buildExamHwpx } = await import("../../shared/core/hwpx");
    const name = `${schoolOf()?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period} ${A.subject}`.trim();
    const bytes = buildExamHwpx({
      title: `${A.year}학년도 ${name}`, brand: centerName() || undefined, columns: 2,
      questions: rows.map((r) => ({
        number: r.no, tag: [r.unit.replace(/^\[[^\]]*\]\s*/, "").replace(/\s*\([^)]*\)$/, ""), r.difficulty ? `난이도 ${r.difficulty}` : ""].filter(Boolean).join(" · "),
        blocks: [{ type: "text", text: r.content || "(문항 내용 없음)" }],
      })),
    });
    const blob = new Blob([bytes as BlobPart], { type: "application/hwp+zip" });
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    const url = lastUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${A.year} ${name}.hwpx`.replace(/[\\/:*?"<>|]/g, "_");
    document.body.appendChild(a); a.click(); a.remove();
    toast("한글 파일을 내려받았습니다.", "ok");
  } catch (e) { toast(`한글 파일을 만들지 못했습니다: ${errMsg(e)}`, "bad"); }
}
