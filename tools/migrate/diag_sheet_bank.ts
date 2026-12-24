// 온라인 진단 옛 자료: 시험지 폴더 하나의 통합DB(Questions·Bundles) · 이미지창고·오디오창고 → 문항·묶음·미디어 줄. 대조표 55 7-1·7-2.
// 순수 함수. 사진·오디오 주소는 드라이브 파일 ID 로 바꿔 'drive:<ID>' 로 적고(새 쪽은 media_id → legacy_drive_id 로 같은 값을 만든다),
// 드라이브 주소가 아니면 원래 글자를 'url:<주소>' 로 남긴다. 폴더에 없는 파일을 가리키면 원본 불일치('끊어진 연결')로 보고한다.
import { type Cell, type Ctx, headCols, keyPart, num, type PaperFolder, type Records, s, strangers } from "./diag_sheet.ts";

const Q_HEAD = {
  no: ["문항번호"], section: ["영역"], sub_type: ["세부영역"], qtype: ["문항유형"], difficulty: ["난이도"], score: ["배점"],
  title: ["질문 내용", "질문"], passage: ["지문 내용", "지문"], image: ["이미지URL", "이미지 URL"], choices: ["보기(JSON)", "보기"],
  answer: ["정답(텍스트 형식)", "정답"], model_answer: ["모범답안"], set_id: ["세트번호"], label_type: ["라벨타입"],
};
const B_HEAD = {
  set_id: ["세트번호"], title: ["질문 내용", "질문"], body: ["지문 내용", "지문"], image: ["이미지URL", "이미지 URL"],
  linked_nos: ["연결문항번호"], audio_url: ["오디오URL", "오디오 URL"], audio_id: ["오디오파일ID", "오디오 파일ID"], max_play: ["최대재생횟수"],
};

/** 드라이브 주소에서 파일 ID(uc?id= · open?id= · thumbnail?id= · file/d/<ID>/ · lh3 d/<ID>). 아니면 null */
export function driveId(url: string): string | null {
  const t = url.trim();
  if (!/^https?:\/\/[^/]*(drive|docs)\.google(usercontent)?\.com\//.test(t) && !/^https?:\/\/lh\d\.googleusercontent\.com\/d\//.test(t)) return null;
  const m = t.match(/[?&]id=([A-Za-z0-9_-]{10,})/) ?? t.match(/\/(?:file\/)?d\/([A-Za-z0-9_-]{10,})/);
  return m ? m[1] : null;
}

/** 사진·오디오 칸 → 'drive:<ID>' · 'url:<원문>' · ''. 드라이브 ID 인데 이 폴더 파일에 없으면 끊어진 연결 */
function mediaRef(raw: string, files: Set<string>, ctx: Ctx, kind: "questions" | "bundles", key: string, what: string): string {
  if (raw === "") return "";
  const id = driveId(raw);
  if (id == null) { ctx.note(`${what} 드라이브 주소 아님(원문 그대로)`); return `url:${raw}`; }
  if (!files.has(id)) ctx.bad(kind, `${what}가 폴더에 없는 파일을 가리킴(끊어진 연결)`, key);
  return `drive:${id}`;
}

/** 시험지 폴더 → 문항·묶음·미디어 줄. 돌려주는 것: 이 시험지 문항(문항별상세 대조용, 문항번호 → 배점·영역) */
export function parseBank(paper: string, f: PaperFolder, ctx: Ctx, out: Records): Map<string, { section: string; score: number | null }> {
  const files = new Set<string>(), noId = new Set<string>();
  for (const [kind, list] of [["image", f.images], ["audio", f.audios]] as const) {
    for (const m of list) {
      // 드라이브 ID 가 없는 파일(짝표에 없음)은 여럿일 수 있다 — 중복 검사에서 빼고, key 는 내용 지문으로(이름은 넣지 않음 — 출력에 이름이 나가지 않게).
      //   같은 내용 파일이 둘 이상이면 한 줄로 합친다(저장 경로가 내용 지문이라 bank.media.storage_path 하나뿐 규칙에 걸리지 않게). 한도를 넘어 읽지 않은 파일은 크기로
      const key = m.drive_id === "" ? `m:${paper}:${kind}:n-${m.sha256.slice(0, 16) || `big${m.bytes}`}` : `m:${paper}:${kind}:${m.drive_id}`;
      if (m.drive_id === "") {
        if (noId.has(key)) { ctx.note("드라이브 ID 없는 같은 내용 미디어(한 줄로 합침)"); continue; }
        noId.add(key);
        ctx.note("드라이브 ID 없는 미디어(사진 주소와 못 이음)");
      } else {
        if (files.has(m.drive_id)) throw new Error(`시험지 폴더 미디어: 같은 드라이브 파일 ID 가 두 번 있습니다(${kind}).`);
        files.add(m.drive_id);
      }
      out.media.push({ key, data: { paper, kind, name: m.name, drive_id: m.drive_id, bytes: m.bytes, sha256: m.sha256, ...(m.mime ? { mime: m.mime } : {}) } });
    }
  }
  const qs = new Map<string, { section: string; score: number | null }>();
  const sheets = f.bank ?? [];
  const qsh = sheets.find((x) => x.name.trim() === "Questions"), bsh = sheets.find((x) => x.name.trim() === "Bundles");
  if (!f.bank) { ctx.note("통합DB 없는 시험지 폴더"); return qs; }
  if (!qsh) throw new Error("통합DB 에 Questions 탭이 없습니다.");
  const sets = new Set<string>();
  if (bsh) parseBundles(paper, bsh.rows, files, sets, ctx, out);
  else ctx.note("Bundles 탭 없음(묶음 0)");
  const { row: hr, col } = headCols(qsh.rows, Q_HEAD, ["label_type", "model_answer", "set_id", "sub_type"], "Questions 탭");
  strangers(qsh.rows[hr], col, "Questions 탭", ctx);
  for (let r = hr + 1; r < qsh.rows.length; r++) {
    const row = qsh.rows[r], at = (k: keyof typeof Q_HEAD): Cell | undefined => (col[k] < 0 ? undefined : row[col[k]]);
    const where = `Questions 탭 ${r + 1}행`, no = s(at("no")), key = `q:${paper}:${keyPart(no)}`;
    if (no === "") { if (row.some((x) => s(x) !== "")) ctx.note("문항번호 빈 줄(건너뜀)"); continue; }
    if (qs.has(no)) throw new Error(`${where}: 같은 문항번호가 두 번 있습니다.`);
    if (!/^\d+$/.test(no)) ctx.note("문항번호가 정수가 아님(글자 그대로)");
    const score = num(at("score"), `${where} 배점`);
    const rawChoices = s(at("choices"));
    let choices: unknown = null;
    if (rawChoices !== "") {
      try { choices = JSON.parse(rawChoices); ctx.diff("questions", "보기(JSON 글자) → 배열 값", key); } catch {
        choices = rawChoices; ctx.bad("questions", "보기 JSON 을 읽지 못함(글자 그대로)", key);
      }
    }
    const lt = s(at("label_type"));
    if (lt === "") ctx.diff("questions", "라벨타입 빈칸 → number(옛 화면 기본값)", key);
    else if (lt !== "number" && lt !== "alpha") throw new Error(`${where}: 라벨타입이 number·alpha 가 아닙니다.`);
    const setId = s(at("set_id"));
    if (setId !== "" && !sets.has(setId)) ctx.bad("questions", "없는 묶음(세트번호)을 가리킴", key);
    const ans = at("answer");
    if (typeof ans === "number") ctx.diff("questions", "정답 숫자 칸 → 글자", key);
    if (typeof ans === "boolean") ctx.diff("questions", "정답 참/거짓 칸 → 'TRUE'·'FALSE' 글자(시트에 보이던 값)", key);
    qs.set(no, { section: s(at("section")), score });
    out.questions.push({
      key, data: {
        paper, no, legacy_row: r + 1, section: s(at("section")), sub_type: s(at("sub_type")), qtype: s(at("qtype")), difficulty: s(at("difficulty")),
        score, title: s(at("title")), passage: s(at("passage")), image: mediaRef(s(at("image")), files, ctx, "questions", key, "문항 이미지"),
        choices, answer: s(ans), model_answer: s(at("model_answer")), set_id: setId, label_type: lt || "number",
      },
    });
  }
  return qs;
}

function parseBundles(paper: string, rows: Cell[][], files: Set<string>, sets: Set<string>, ctx: Ctx, out: Records) {
  const { row: hr, col } = headCols(rows, B_HEAD, ["audio_url", "audio_id", "max_play", "image"], "Bundles 탭");
  strangers(rows[hr], col, "Bundles 탭", ctx);
  for (let r = hr + 1; r < rows.length; r++) {
    const row = rows[r], at = (k: keyof typeof B_HEAD): Cell | undefined => (col[k] < 0 ? undefined : row[col[k]]);
    const setId = s(at("set_id"));
    if (setId === "") { if (row.some((x) => s(x) !== "")) ctx.note("세트번호 빈 묶음 줄(건너뜀)"); continue; }
    if (sets.has(setId)) throw new Error(`Bundles 탭 ${r + 1}행: 같은 세트번호가 두 번 있습니다.`);
    sets.add(setId);
    const key = `b:${paper}:${setId}`;
    const audioUrl = s(at("audio_url")), audioId = s(at("audio_id"));
    let audio = mediaRef(audioUrl, files, ctx, "bundles", key, "묶음 오디오");
    if (audioId !== "") {
      if (audio !== "" && audio !== `drive:${audioId}`) ctx.bad("bundles", "오디오URL 과 오디오파일ID 가 다른 파일(파일ID 를 씀)", key);
      if (audio === "") ctx.diff("bundles", "오디오URL 빈칸 → 오디오파일ID 로 연결", key);
      if (!files.has(audioId) && audio !== `drive:${audioId}`) ctx.bad("bundles", "묶음 오디오가 폴더에 없는 파일을 가리킴(끊어진 연결)", key);
      audio = `drive:${audioId}`;
    }
    const mp = num(at("max_play"), `Bundles 탭 ${r + 1}행 최대재생횟수`);
    if (mp != null && !Number.isInteger(mp)) throw new Error(`Bundles 탭 ${r + 1}행: 최대재생횟수가 정수가 아닙니다.`);
    out.bundles.push({
      key, data: {
        paper, set_id: setId, legacy_row: r + 1, title: s(at("title")), body: s(at("body")),
        image: mediaRef(s(at("image")), files, ctx, "bundles", key, "묶음 이미지"), audio, linked_nos: s(at("linked_nos")), max_play: mp,
      },
    });
  }
}
