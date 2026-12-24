// 온라인 진단 옛 자료 시험용 가상 자료(DB 없음). 옛 시트 짜임(대조표 55 7-1·7-2)을 흉내 낸 ReadSheet 를 만든다.
// 이름·학교·학급·지시문·코드 값은 모두 가상이다. 비밀값 칸에는 찾기 쉬운 표지 글자를 넣어 결과에 새지 않는지 본다.
import type { ReadSheet } from "../../web/src/shared/core/xlsx_read.ts";
import type { DiagSource, MediaFile, PaperFolder } from "../../tools/migrate/diag_sheet.ts";
import { LEVELS, SECTIONS } from "../../tools/migrate/diag_sheet_attempts.ts";

export type Cell = string | number | boolean;
/** 결과 어디에도 나오면 안 되는 표지(비밀값·폴더 링크) */
export const SECRET_MARKS = ["FAKE-ADMIN-CODE-111", "FAKE-MASTER-CODE-222", "FAKE-GEMINI-KEY-333", "https://script.example.test/fake-exec", "https://drive.example.test/fake-folder"];

export function rng(seed: number) {
  let x = seed >>> 0;
  return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 2 ** 32; };
}
const pick = <T>(r: () => number, a: readonly T[]) => a[Math.floor(r() * a.length)];
const did = (p: string, i: number) => `${p}${String(i).padStart(12, "0")}xyz`;
const media = (p: string, i: number, ext: string): MediaFile => ({ name: `가상_${i}.${ext}`, drive_id: did(p, i), bytes: 1000 + i, sha256: `${p}${i}`.padEnd(64, "0") });

const Q_HEAD = ["문항번호", "영역", "세부영역", "문항유형", "난이도", "배점", "질문 내용", "지문 내용", "이미지URL", "보기(JSON)", "정답", "모범답안", "세트번호", "라벨타입"];
const B_HEAD = ["세트번호", "질문 내용", "지문 내용", "이미지URL", "연결문항번호", "오디오URL", "오디오파일ID", "최대재생횟수"];
/** 실제 옛 시트의 머리글 그대로(2026-12-24 받은 자료로 확인) */
export const S_HEAD = [
  "응시일", "학생ID", "학생명", "학년", "문항별상세(JSON)",
  ...SECTIONS.flatMap((x) => [`${x}_점수`, `${x}_만점`]), ...LEVELS.flatMap((x) => [`${x}_점수`, `${x}_만점`]),
  "총점", "만점", "정답률(%)", "등록학급", "AI_종합코멘트", "AI_영역코멘트(JSON)", "기타사항",
];

export interface PaperSpec { prefix: string; questions: number; students: number; bundles: number }

/** 시험지 폴더 하나(통합DB·학생DB·이미지·오디오). 점수는 문항별상세에서 합쳐 원본과 맞게 만든다 */
export function paperFolder(folder: string, spec: PaperSpec, r: () => number): PaperFolder {
  const p = spec.prefix;
  const images = Array.from({ length: spec.questions }, (_, i) => media(`${p}img`, i, "png"));
  const audios = Array.from({ length: spec.bundles }, (_, i) => media(`${p}aud`, i, "mp3"));
  const sets = Array.from({ length: spec.bundles }, (_, i) => `${p}-set-${i}`);
  const bRows: Cell[][] = [[...B_HEAD], ...sets.map((id, i) => [
    id, `가상 묶음 질문 ${i}`, `가상 지문 ${i}`, "", `${i * 2 + 1},${i * 2 + 2}`,
    `https://drive.google.com/file/d/${audios[i].drive_id}/view`, audios[i].drive_id, i === 0 ? "" : 2,
  ])];
  const qs = Array.from({ length: spec.questions }, (_, i) => ({
    no: i + 1, section: SECTIONS[i % SECTIONS.length], level: LEVELS[i % LEVELS.length], score: 1 + (i % 3),
    type: i % 4 === 3 ? "주관형" : "객관형", set: i < spec.bundles * 2 ? sets[Math.floor(i / 2)] : "",
  }));
  const qRows: Cell[][] = [[...Q_HEAD], ...qs.map((q, i) => [
    q.no, q.section, "가상세부", q.type, q.level, q.score, `가상 질문 ${q.no}`, "", i % 2 ? `https://drive.google.com/uc?id=${images[i].drive_id}` : "",
    q.type === "객관형" ? JSON.stringify(["가", "나", "다", "라"]) : "", q.type === "객관형" ? 2 : "apple", "", q.set, i === 0 ? "" : "number",
  ])];
  const sRows: Cell[][] = [[...S_HEAD]];
  for (let k = 0; k < spec.students; k++) {
    const items = qs.map((q) => {
      const got = r() < 0.6 ? q.score : 0;
      return { no: q.no, id: `${p}q${q.no}`, type: q.type, section: q.section, difficulty: q.level, studentAnswer: "가", correctAnswer: "가", score: got, maxScore: q.score, _graded: true, correct: got === q.score };
    });
    const sum = (f: (x: typeof items[number]) => boolean, m = false) => items.filter(f).reduce((a, x) => a + (m ? x.maxScore : x.score), 0);
    const total = sum(() => true), max = sum(() => true, true);
    sRows.push([
      k % 2 ? 46000 + k + 0.5 : `2026-0${1 + (k % 9)}-1${k % 9} 10:00:00`, String(1000 + k), `가상학생${p}${k}`, pick(r, ["중1", "중2", "중3"]), JSON.stringify(items),
      ...SECTIONS.flatMap((x) => [sum((i) => i.section === x), sum((i) => i.section === x, true)]),
      ...LEVELS.flatMap((x) => [sum((i) => i.difficulty === x), sum((i) => i.difficulty === x, true)]),
      total, max, k % 3 ? `${Math.round((total / max) * 1000) / 10}%` : Math.round((total / max) * 1000) / 10, pick(r, ["가상A반", "가상B반"]),
      k % 2 ? `가상 종합 코멘트 ${k}` : "", k % 2 ? JSON.stringify({ Grammar: `가상 문법 ${k}`, Reading: `가상 읽기 ${k}` }) : "", k === 0 ? "가상 기타" : "",
    ]);
  }
  return { folder, bank: [{ name: "Questions", rows: qRows }, { name: "Bundles", rows: bRows }], students: [{ name: "학생DB", rows: sRows }], images, audios };
}

/** 받은 것 전부(가상): 시험지 2(하나는 시간 글자·분류 빈칸) + 지운 시험지 1 + 로고·배너 + 지시문 4 */
export function fakeSource(seed = 1): DiagSource {
  const r = rng(seed);
  const categories = [
    { id: "cat_1700000000001", name: "가상 레벨테스트 중등", targetFolderUrl: SECRET_MARKS[4], classification: "A", targetGrade: "중2", timeLimit: "50" },
    { id: "cat_1700000000002", name: "가상 기타 테스트", targetFolderUrl: "", targetGrade: "", timeLimit: 0 },
  ];
  const classes = [{ grade: "중1", name: "가상A반" }, { grade: "중1", name: "가상미달반" }, { grade: "중2", name: "가상A반" }, { grade: "중2", name: "가상B반" }];
  const settings: ReadSheet = {
    name: "설정", rows: [
      ["설정키", "설정값"], ["masterUrl", SECRET_MARKS[3]], ["mainServerLink", SECRET_MARKS[4]], ["categories", JSON.stringify(categories)], ["questions", "[]"],
      ["logo", "가상로고주소"], ["banner", ""], ["classes", JSON.stringify(classes)],
      ["adminCode", SECRET_MARKS[0]], ["masterCode", SECRET_MARKS[1]], ["geminiKey", SECRET_MARKS[2]], ["extraPassword", "FAKE-PW-444"],
    ],
  };
  const classAvg: ReadSheet = {
    name: "ClassAverageConfig", rows: [
      ["grade", "className", "listening", "reading", "writing", "vocab", "grammar", "total"],
      ["중1", "가상A반", 10, 12, 8, 9, 11, 50], ["중2", "가상A반", 15, 14, 13, 12, 16, 70], ["중2", "가상B반", 5, 6, "", 4, 3, 18],
    ],
  };
  return {
    settings: [settings], classAvg: [classAvg],
    folders: [
      paperFolder("A_가상 레벨테스트 중등", { prefix: "pa", questions: 10, students: 7, bundles: 2 }, r),
      paperFolder("A_가상 기타 테스트", { prefix: "pb", questions: 6, students: 4, bundles: 1 }, r),
    ],
    backups: [paperFolder("A_가상 지운 시험_백업_20261101_093000", { prefix: "pc", questions: 4, students: 3, bundles: 0 }, r)],
    brand: [media("brand", 1, "png"), media("brand", 2, "png")].map((m, i) => ({ ...m, name: i ? "academy_banner.png" : "academy_logo.png" })),
    prompts: [
      // key 는 W-HUB key 4개 또는 옛 출처 이름(둘 다 받음 — tools/migrate/diag_sheet.ts PROMPT_KEYS)
      { key: "gradeWithAI", text: "가상 채점 지시문 score\n  들여쓰기 그대로 " },
      { key: "section", text: "가상 영역 코멘트 지시문 comments" },
      { key: "generateOverallComment", text: "가상 종합 코멘트 지시문 comment" },
      { key: "common", text: "가상 공통 지시문" },
    ],
  };
}

/** 이름 목록(결과·보고에 새면 안 되는 것) */
export function studentNames(src: DiagSource): string[] {
  return [...src.folders, ...src.backups].flatMap((f) => (f.students?.[0].rows ?? []).slice(1).map((row) => String(row[2])));
}

/** 가짜 폴더(경로 → 내용). 폴더는 파일 경로에서 저절로 생긴다. 빈 폴더는 dirs 로 */
export function fakeFs(files: Map<string, Uint8Array>, dirs: string[] = []) {
  return {
    readDir(p: string) {
      const kids = new Map<string, boolean>();
      for (const f of [...files.keys(), ...dirs.map((d) => `${d}/`)]) {
        if (!f.startsWith(`${p}/`)) continue;
        const rest = f.slice(p.length + 1), i = rest.indexOf("/");
        if (rest === "") continue;
        const name = i < 0 ? rest : rest.slice(0, i);
        kids.set(name, i < 0 && kids.get(name) !== false);
      }
      return Promise.resolve([...kids].map(([name, isFile]) => ({ name, isFile, isDirectory: !isFile })));
    },
    readFile(p: string) {
      const b = files.get(p);
      return b ? Promise.resolve(b) : Promise.reject(new Error("없는 파일"));
    },
  };
}

/** fakeSource 의 미디어(가짜 지문)를 실제 내용이 있는 가짜 받은 폴더로 바꾼다 → 받은 폴더·짝표 */
/** 이름 확장자 → 그 종류의 머리 바이트(가상 파일용). 모르는 확장자는 없음 */
export function magic(name: string): number[] {
  const ext = (name.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? "").toLowerCase(), c = (t: string) => [...t].map((x) => x.charCodeAt(0));
  if (ext === "png") return [0x89, ...c("PNG"), 0x0d, 0x0a, 0x1a, 0x0a];
  if (ext === "jpg" || ext === "jpeg") return [0xff, 0xd8, 0xff, 0xe0];
  if (ext === "gif") return c("GIF89a");
  if (ext === "webp") return [...c("RIFF"), 0, 0, 0, 0, ...c("WEBP")];
  if (ext === "mp3") return c("ID3");
  if (ext === "m4a") return [0, 0, 0, 0x20, ...c("ftypM4A ")];
  if (ext === "wav") return [...c("RIFF"), 0, 0, 0, 0, ...c("WAVE")];
  if (ext === "ogg") return c("OggS");
  return [];
}
export function fakeMediaRoot(src: DiagSource, root = "R") {
  const files = new Map<string, Uint8Array>(), manifest: { folder: string; box: "image" | "audio" | "brand"; name: string; drive_id: string }[] = [];
  // 파일 머리는 이름 확장자대로 실제 그림·소리 머리 바이트(화면 올리기 규칙 — lib/bank_media_rules.ts sniff — 를 지나게), 뒤는 가상 글
  const enc = (t: string, name = "") => new Uint8Array([...magic(name), ...new TextEncoder().encode(`가상 내용 ${t}`)]);
  for (const [list, backup] of [[src.folders, false], [src.backups, true]] as const) {
    for (const f of list) {
      const dir = backup ? `${root}/백업/${f.folder}` : `${root}/${f.folder}`;
      for (const [box, sub, ms] of [["image", "이미지창고", f.images], ["audio", "오디오창고", f.audios]] as const) {
        for (const m of ms) { files.set(`${dir}/${sub}/${m.name}`, enc(m.drive_id, m.name)); manifest.push({ folder: f.folder, box, name: m.name, drive_id: m.drive_id }); }
      }
    }
  }
  for (const m of src.brand) { files.set(`${root}/${m.name}`, enc(m.name, m.name)); manifest.push({ folder: "", box: "brand", name: m.name, drive_id: m.drive_id }); }
  return { files, manifest };
}
