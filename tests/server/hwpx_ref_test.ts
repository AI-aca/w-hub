// 원본 한글 시험지 작성기(원장님이 쓰시던 파이썬)와 W-HUB 작성기 맞춰 보기 — DB 없음. 가상의 시험지만 쓴다(hwpx_ref/cases.json).
//   기준 결과(hwpx_ref/golden.json)는 원장님 PC 에서 tools/hwpx_ref.mjs 가 원본 작성기로 만든 것(원본은 기관 이름 글이 있어 저장소에 넣지 않음 — 머리·꼬리말을 뺀 본문만).
//   같은 자료를 W-HUB 작성기에 넣어 본문을 조각(문단 모양 · 글 · 수식 · 표 줄×칸 · 칸 테두리 · 그림)으로 나눠 견준다.
//   same: 조각이 모두 같아야 한다. diff(원본도 시험지 뜻을 바꾸던 곳 — 일부러 다르게 함): 두 결과가 달라야 하고, ts·py 에 적은 조각이 각 쪽에 있어야 한다.
//     예) \not\in → 원본 'x in A'(뜻이 뒤집힘) · W-HUB 'x notin A' / 선지 1.5 → 원본 '5' / 빈 선지 뒤 기호를 당김 / 표 빈 줄 지움 / 두 줄 머리칸에 대각선 / 이어진 문항 배점 버림.
//   쪽 원문 꼴(transcript): 원본 server.py merge_pages·tidy_blocks → 작성기 / W-HUB lib/exam_ai_qs.ts transcriptItems → lib/exam_ai_qs.ts docBlocks → lib/hwpx/source.ts sourceQuestion → 작성기.
//   cases.json 을 고치면 기준 결과를 다시 만들어야 한다(지문이 다르면 이 시험이 실패한다).
import { deepStrictEqual, notDeepStrictEqual, ok, strictEqual } from "node:assert";
import { buildHwpx, type HwpxBlock, type HwpxDoc, latexToHwp, sourceQuestion, zipRead } from "../../supabase/functions/api/lib/hwpx/index.ts";
import { docBlocks, transcriptItems } from "../../supabase/functions/api/lib/exam_ai_qs.ts";

type Case = { name: string; kind: "latex" | "doc" | "transcript"; diff?: boolean; latex?: string[]; doc?: HwpxDoc; pages?: { t: Record<string, unknown> }[]; ts?: string[]; py?: string[] };
const cases = JSON.parse(await Deno.readTextFile(new URL("./hwpx_ref/cases.json", import.meta.url))) as { png: string; cases: Case[] };
const golden = JSON.parse(await Deno.readTextFile(new URL("./hwpx_ref/golden.json", import.meta.url))) as Record<string, { area?: string; scripts?: string[] }> & { cases_sha: string };

const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const dec = new TextDecoder();
/** 본문(첫 문항 번호부터)을 조각으로: P<문단 모양> · T:<글> · EQ:<수식> · TBL<줄>x<칸> · TC<칸 테두리> · PIC */
function tokens(area: string): string[] {
  const out: string[] = [];
  const re = /<hp:p [^>]*paraPrIDRef="(\d+)"|<hp:t>([^<]*)<\/hp:t>|<hp:script>([^<]*)<\/hp:script>|<hp:tbl [^>]*rowCnt="(\d+)" colCnt="(\d+)"|<hp:pic |<hp:tc [^>]*borderFillIDRef="(\d+)"/g;
  for (const m of area.matchAll(re)) {
    if (m[1]) out.push(`P${m[1]}`);
    else if (m[2] !== undefined) out.push(`T:${m[2]}`);
    else if (m[3] !== undefined) out.push(`EQ:${m[3]}`);
    else if (m[4]) out.push(`TBL${m[4]}x${m[5]}`);
    else if (m[6]) out.push(`TC${m[6]}`);
    else out.push("PIC");
  }
  return out;
}
function tsArea(doc: HwpxDoc): string {
  const sec = dec.decode(zipRead(buildHwpx(doc)).find((x) => x.name === "Contents/section0.xml")!.data!);
  const i = sec.indexOf('<hp:run charPrIDRef="11">');
  return (i >= 0 ? sec.slice(i) : "").replace(/ id="\d+"/g, ' id="N"');
}
/** 원본 driver.py 와 같게: 그림 자리 box → 1×1 PNG, 폭·높이 = box 의 가로·세로, dpi 200 */
const figOf = (box: number[]): HwpxBlock => ({ type: "figure", png: cases.png, w: Math.trunc(box[3] - box[1]), h: Math.trunc(box[2] - box[0]), dpi: 200, name: "f.png" });
function tsDoc(c: Case): HwpxDoc {
  if (c.kind === "doc") {
    const d = structuredClone(c.doc!);
    for (const q of d.questions ?? []) q.blocks = (q.blocks ?? []).map((b) => (b.type === "figure" ? figOf((b as unknown as { box: number[] }).box) : b));
    return d;
  }
  const items = transcriptItems(c.pages!.map((p, i) => ({ page_key: `p${i + 1}`, t: p.t })));
  const boxes: number[][] = [];
  const questions = items.map((it, i) => {
    const d = { row_id: i, points: it.points, pre: [], blocks: docBlocks(it.blocks, (f) => boxes.push(f.box) - 1) };
    return sourceQuestion(d, { number: it.number }, (f) => figOf(boxes[f]));
  });
  return { ...(c.doc ?? {}), questions };
}

Deno.test("기준 결과가 지금 cases.json 으로 만든 것", async () => {
  const raw = await Deno.readTextFile(new URL("./hwpx_ref/cases.json", import.meta.url));
  strictEqual(golden.cases_sha, await sha(JSON.stringify(JSON.parse(raw))), "cases.json 을 고쳤으면 tools/hwpx_ref.mjs 로 기준 결과를 다시 만드세요");
  for (const c of cases.cases) ok(golden[c.name], `기준 결과에 없음: ${c.name}`);
});

for (const c of cases.cases) {
  Deno.test(`원본 작성기와 맞춰 보기: ${c.name}${c.diff ? " (일부러 다름)" : ""}`, () => {
    if (c.kind === "latex") {
      const mine = c.latex!.map((x) => latexToHwp(x)), py = golden[c.name].scripts!;
      if (!c.diff) { deepStrictEqual(mine, py); return; }
      deepStrictEqual(mine, c.ts, "W-HUB 결과");
      c.latex!.forEach((x, i) => ok(mine[i] !== py[i], `원본과 같으면 diff 가 아님: ${x}`));
      return;
    }
    const mine = tokens(tsArea(tsDoc(c))), py = tokens(golden[c.name].area!);
    ok(py.length > 3 && mine.length > 3, "본문 조각이 있어야 함");
    if (!c.diff) { deepStrictEqual(mine, py); return; }
    notDeepStrictEqual(mine, py, "원본과 같으면 diff 가 아님");
    for (const x of c.ts ?? []) ok(mine.includes(x), `W-HUB 쪽에 있어야 함: ${x}`);
    for (const x of c.py ?? []) ok(py.includes(x), `원본 쪽에 있어야 함: ${x}`);
  });
}
