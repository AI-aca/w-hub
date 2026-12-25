// 온라인 진단 옛 자료(받은 엑셀·시트) → 14종 옮길 줄 · 정규화(일부러 다름) · 개수/sha256 전수 대조 시험(DB 없음). 설계 Dg8 4-4·4-5.
// 모든 이름·학급·지시문·코드 값은 가상(tests/migrate/diag_kit.ts).
//   cd tests/migrate && deno test diag_test.ts
import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert";
import { canonical, compareDiag, reportLines } from "../../tools/migrate/diag_compare.ts";
import { backupKey, type DiagSource, isSecretKey, KINDS, parseDiag, type Records, s, sheetFromJson } from "../../tools/migrate/diag_sheet.ts";
import { driveId } from "../../tools/migrate/diag_sheet_bank.ts";
import { excelDate } from "../../tools/migrate/diag_sheet_attempts.ts";
import { attachIds, compareMedia, type FsLike, mediaPlan, memoryStore, scanMedia, scanSummary, sha256Bytes, storagePath, uploadPlan } from "../../tools/migrate/diag_media.ts";
import { assertDiagLiveOk, LIVE_OK, loadSource } from "../../tools/migrate/diag_source.ts";
import { projectDiag } from "../../tools/migrate/diag_project.ts";
import { type DiagStore, memoryStore as memoryDb, planDiag, runDiag, undoDiag } from "../../tools/migrate/diag_store.ts";
import { fakeFs, fakeMediaRoot, fakeSource, paperFolder, rng, S_HEAD, SECRET_MARKS, studentNames } from "./diag_kit.ts";

/** 대상 쪽(옮긴 뒤 다시 읽은 것)을 흉내: 원본 줄을 깊은 복사(칸 차례를 뒤섞어 지문이 차례에 안 흔들리는지도 봄) */
function copyRecords(rs: Records): Records {
  const shuffle = (o: unknown): unknown => {
    if (Array.isArray(o)) return o.map(shuffle);
    if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).reverse().map(([k, v]) => [k, shuffle(v)]));
    return o;
  };
  return Object.fromEntries(KINDS.map((k) => [k, [...rs[k]].reverse().map((r) => ({ key: r.key, data: shuffle(r.data) as Record<string, unknown> }))])) as unknown as Records;
}
const keysOf = (rs: Records, k: (typeof KINDS)[number]) => rs[k].map((r) => r.key);

Deno.test("14종 변환: 개수", () => {
  const p = parseDiag(fakeSource());
  const n = Object.fromEntries(KINDS.map((k) => [k, p.records[k].length]));
  deepStrictEqual(n, {
    settings: 3, classes: 4, class_avg: 3, papers: 2, deleted_papers: 1,
    questions: 10 + 6 + 4, bundles: 2 + 1, media: (10 + 2) + (6 + 1) + 4, brand: 2, banner: 0,
    attempts: 7 + 4 + 3, item_details: 7 + 4 + 3,
    comments: (3 * 3 + 1) + (2 * 3 + 1) + (1 * 3 + 1), prompts: 4,
  });
  ok(KINDS.length === 14);
  strictEqual(p.notes["성적표 배너가 400KB 를 넘거나 읽지 않음(배너 자리에 넣지 않음 — 원장님이 화면에서 올림)"], 1, "가상 배너는 내용이 없음");
  // 지운 시험지는 시험지 표의 지운 줄로, 그 문항·응시도 같은 key 로 이어진다
  deepStrictEqual(keysOf(p.records, "deleted_papers"), ["bak:20261101_093000"]);
  strictEqual(p.records.questions.filter((q) => q.data.paper === "bak:20261101_093000").length, 4);
  strictEqual(p.records.attempts.filter((q) => q.data.paper === "bak:20261101_093000").length, 3);
  deepStrictEqual(p.mismatches, []);
  deepStrictEqual(p.dupIds, {});
});

Deno.test("정규화 규칙과 일부러 다름 목록", () => {
  const p = parseDiag(fakeSource());
  const rule = (r: string) => p.intentional.find((x) => x.rule.startsWith(r))?.keys ?? [];
  const paper = (id: string) => p.records.papers.find((x) => x.key === `paper:${id}`)!.data;
  strictEqual(paper("cat_1700000000001").time_limit_min, 50);
  strictEqual(paper("cat_1700000000002").classification, "A");
  deepStrictEqual(rule("권장 시간 글자"), ["paper:cat_1700000000001"]);
  deepStrictEqual(rule("분류 빈칸"), ["paper:cat_1700000000002"]);
  deepStrictEqual(rule("폴더 링크"), ["paper:cat_1700000000001"]);
  // 학급: 순서 그대로, 미달은 칸으로
  deepStrictEqual(p.records.classes.map((c) => [c.data.sort, c.data.is_below]), [[0, false], [1, true], [2, false], [3, false]]);
  deepStrictEqual(rule("미달반"), ["class:중1:가상미달반"]);
  // 학급 평균: 빈 칸 0(Total 은 다시 계산하지 않음 — 원본 불일치 시험은 아래)
  const b = p.records.class_avg.find((x) => x.key === "avg:중2:가상B반")!.data;
  strictEqual(b.writing, 0);
  strictEqual(b.total, 18);
  deepStrictEqual(rule("빈 칸 → 0"), ["avg:중2:가상B반"]);
  // 문항: 라벨 빈칸 → number, 보기 → 배열, 정답 숫자 → 글자, 사진 주소 → drive:ID
  const q1 = p.records.questions[0].data, q2 = p.records.questions[1].data;
  strictEqual(q1.label_type, "number");
  deepStrictEqual(q1.choices, ["가", "나", "다", "라"]);
  strictEqual(q1.answer, "2");
  ok(String(q2.image).startsWith("drive:paimg"));
  ok(rule("라벨타입 빈칸").length === 3 && rule("정답 숫자 칸").length > 0);
  // 묶음: 빈 최대재생횟수 null, 오디오 = 파일ID
  const b0 = p.records.bundles[0].data;
  strictEqual(b0.max_play, null);
  strictEqual(b0.audio, "drive:paaud000000000000xyz");
  // 응시: 엑셀 날짜 숫자 → 글자, 정답률 % 뗌
  const a1 = p.records.attempts[1].data;
  ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(a1.test_date)));
  ok(rule("응시일 엑셀 날짜").length === 3 + 2 + 1);
  ok(rule("정답률 '%'").length > 0 && typeof a1.rate === "number");
  // 지시문은 글자 그대로(앞뒤 공백·줄바꿈 포함)
  strictEqual(p.records.prompts[0].data.text, "가상 채점 지시문 score\n  들여쓰기 그대로 ");
  // 지시문 key: 옛 출처 이름 → W-HUB key 4개(getGradeTone·gradeWithAI·generateOverallComment·generateSectionComments → common·grade·overall·section)
  deepStrictEqual(p.records.prompts.map((r) => r.key), ["prompt:grade", "prompt:section", "prompt:overall", "prompt:common"]);
  strictEqual(excelDate(46000.5), "2025-12-09 12:00:00");
});

Deno.test("비밀값·주소 제외: 값을 읽지 않고 키 이름만 목록에", () => {
  const p = parseDiag(fakeSource());
  const all = JSON.stringify(p);
  for (const m of [...SECRET_MARKS, "FAKE-PW-444"]) ok(!all.includes(m), "결과에 비밀값·주소가 들어감");
  const moved = Object.fromEntries(p.settingKeys.map((k) => [k.key, k.moved]));
  deepStrictEqual(moved, {
    masterUrl: false, mainServerLink: false, categories: true, questions: false, logo: false, banner: false, classes: true,
    adminCode: false, masterCode: false, geminiKey: false, extraPassword: false,
  });
  deepStrictEqual(keysOf(p.records, "settings"), ["set:questions", "set:logo", "set:banner"]);
});

Deno.test("전수 대조: 같으면 14종 전부 같음 · 다시 돌려도 같은 지문", async () => {
  const p = parseDiag(fakeSource());
  const r = await compareDiag(p.records, copyRecords(p.records));
  strictEqual(r.result, "같음");
  ok(r.ok);
  strictEqual(r.kinds.length, 14);
  ok(r.kinds.every((k) => k.same === true && k.source === k.target));
  deepStrictEqual(r.sums, []);
  const again = await compareDiag(parseDiag(fakeSource()).records, {});
  deepStrictEqual(again.source_digest, r.source_digest);
  strictEqual(again.result, "부분");
  strictEqual(again.not_checked.length, 15);
});

Deno.test("전수 대조: 빠짐·더함·내용 다름·합계 다름·대조 안 함을 잡는다(보고에 이름·점수 없음)", async () => {
  const src = fakeSource(), p = parseDiag(src);
  const t = copyRecords(p.records);
  const gone = t.attempts.pop()!;
  t.comments.push({ key: "c:paper:cat_x:99:overall", data: { kind: "overall", section: "", body: "가상" } });
  const q = t.questions.find((x) => x.key === p.records.questions[3].key)!;
  q.data = { ...q.data, score: (q.data.score as number) + 1 };
  const d = t.item_details.find((x) => x.key === p.records.item_details[0].key)!;
  d.data = { ...d.data, raw: String(d.data.raw) + " " };
  const r = await compareDiag(p.records, t);
  strictEqual(r.result, "다름");
  ok(!r.ok);
  const k = Object.fromEntries(r.kinds.map((x) => [x.kind, x]));
  deepStrictEqual(k.attempts.missing, [gone.key]);
  deepStrictEqual(k.comments.extra, ["c:paper:cat_x:99:overall"]);
  deepStrictEqual(k.questions.differ, [p.records.questions[3].key]);
  deepStrictEqual(k.item_details.differ, [p.records.item_details[0].key]);
  ok(k.papers.same && k.media.same && k.prompts.same);
  ok(r.sums.some((x) => x.what === "문항 배점 합") && r.sums.some((x) => x.what === "응시 총점 합"));
  const text = JSON.stringify(r) + reportLines(r).join("\n");
  for (const n of studentNames(src)) ok(!text.includes(n), "대조 보고에 학생 이름이 들어감");
  // 한 종류를 아예 안 읽으면 차이가 없어도 '부분'
  const t2 = copyRecords(p.records) as Partial<Records>;
  delete t2.media;
  const r2 = await compareDiag(p.records, t2);
  strictEqual(r2.result, "부분");
  deepStrictEqual(r2.not_checked, ["미디어: 대상 쪽을 읽지 않음"]);
});

Deno.test("원본 불일치는 원본값 그대로 두고 따로 보고", () => {
  const src = fakeSource();
  const st = src.folders[0].students![0].rows, h = st[0];
  st[1][h.indexOf("총점")] = 999;
  st[2][h.indexOf("Grammar_점수")] = 777;
  st[3][h.indexOf("문항별상세(JSON)")] = "{깨진 JSON";
  st[4][h.indexOf("AI_영역코멘트(JSON)")] = "글자만";
  st[5][h.indexOf("학생ID")] = st[6][h.indexOf("학생ID")];
  src.classAvg![0].rows[1][7] = 99;
  const qr = src.folders[0].bank![0].rows;
  qr[2][8] = "https://drive.google.com/uc?id=NOFILE00000000000000";
  qr[3][12] = "없는-세트";
  const p = parseDiag(src);
  const what = p.mismatches.map((m) => `${m.kind}|${m.what.split("(")[0]}`);
  for (const w of ["attempts|문항 점수 합 ≠ 총점", "attempts|Grammar 문항 점수 합 ≠ Grammar_점수", "item_details|문항별상세 JSON 을 읽지 못함",
    "comments|영역 코멘트 JSON 을 읽지 못함", "class_avg|Total ≠ 영역 합", "questions|문항 이미지가 폴더에 없는 파일을 가리킴", "questions|없는 묶음"]) {
    ok(what.includes(w), `원본 불일치 못 잡음: ${w}`);
  }
  strictEqual(p.records.attempts[0].data.total, 999);
  strictEqual(p.records.class_avg[0].data.total, 99);
  deepStrictEqual(p.dupIds, { "paper:cat_1700000000001": 1 });
  ok(p.records.item_details.some((d) => d.data.items === null));
});

Deno.test("원본 짜임이 다르면 멈춘다(메시지에 이름·점수 없음)", () => {
  const cases: [(s: ReturnType<typeof fakeSource>) => void, RegExp][] = [
    [(s) => { s.folders[0].bank![0].rows[0][5] = "점수"; }, /Questions 탭: 머리 칸\(배점\)/],
    [(s) => { s.settings[0].rows[3][1] = "[{깨짐"; }, /categories: JSON/],
    [(s) => { s.settings[0].rows[7][1] = "\"글자\""; }, /classes: 짜임/],
    [(s) => { s.folders[1].folder = s.folders[0].folder; }, /같은 이름의 시험지 폴더/],
    [(s) => { s.backups[0].folder = "A_이상한이름"; }, /백업 폴더 이름/],
    [(s) => { s.folders[0].students![0].rows[2][s.folders[0].students![0].rows[0].indexOf("총점")] = "많음"; }, /학생DB 3행 총점: 숫자로 읽지 못했습니다/],
    [(s) => { s.prompts.push({ key: "grade", text: "x score" }); }, /같은 키\(grade\)/], // 옛 출처 gradeWithAI 와 같은 key
    [(s) => { s.prompts.push({ key: "getGradeTone", text: "x" }); }, /같은 키\(common\)/],
    [(s) => { s.prompts.push({ key: "diag_question_assist", text: "x" }); }, /common·grade·overall·section 또는 옛 출처/],
    [(s) => { s.prompts[1].text = "가상 영역 지시문(답 모양 이름 없음)"; }, /답 모양의 이름 comments/],
    [(s) => { s.prompts[3].text = "  \n"; }, /글이 비어/],
  ];
  for (const [mut, re] of cases) {
    const s = fakeSource();
    mut(s);
    throws(() => parseDiag(s), (e: Error) => re.test(e.message) && !studentNames(s).some((n) => e.message.includes(n)));
  }
});

Deno.test("작은 규칙: 드라이브 주소·백업 이름·JSON 시트·지문 차례", () => {
  strictEqual(driveId("https://drive.google.com/uc?id=AbCdEfGhIjKl"), "AbCdEfGhIjKl");
  strictEqual(driveId("https://drive.google.com/file/d/AbCdEfGhIjKl/view"), "AbCdEfGhIjKl");
  strictEqual(driveId("https://drive.google.com/thumbnail?id=AbCdEfGhIjKl&sz=w1000"), "AbCdEfGhIjKl");
  strictEqual(driveId("https://example.test/a.png"), null);
  deepStrictEqual(backupKey("B_가상_백업_20260101_000000"), { key: "bak:20260101_000000", classification: "B", name: "가상", at: "20260101_000000" });
  // 맥에서 받은 폴더 이름(NFD — 한글이 자모로 풀림)도 같은 열쇠·같은 이름(NFC)으로(검수 Rv284 N1)
  const nfd = " A_가상반_백업_20260102_030405 ".normalize("NFD");
  strictEqual(nfd.includes("_백업_"), false, "NFD 글자는 그대로는 '_백업_' 과 다름");
  deepStrictEqual(backupKey(nfd), { key: "bak:20260102_030405", classification: "A", name: "가상반", at: "20260102_030405" });
  deepStrictEqual(sheetFromJson("x", [{ a: 1, b: "가" }, { a: 2, b: null }]).rows, [["a", "b"], [1, "가"], [2, ""]]);
  deepStrictEqual(sheetFromJson("x", { name: "y", rows: [[1, true]] }), { name: "y", rows: [[1, true]] });
  strictEqual(canonical({ b: 1, a: [1, { d: undefined, c: -0 }] }), '{"a":[1,{"c":0}],"b":1}');
  throws(() => canonical({ a: NaN }), /숫자가 아닌 수/);
  // 무작위 자료 여러 벌: 변환 → 같은 것 대조는 늘 같음
  return (async () => {
    for (let seed = 2; seed < 7; seed++) {
      const src = fakeSource(seed);
      // 시험지 목록(categories)에 없는 폴더는 옮기지 않고 알림 개수로만(원장님 확인)
      src.folders.push(paperFolder("B_가상 목록밖", { prefix: "pz", questions: 3 + seed, students: seed, bundles: 1 }, rng(seed)));
      const p = parseDiag(src);
      strictEqual(p.notes["시험지 목록에 없는 폴더(옮기지 않음 — 원장님 확인)"], 1);
      deepStrictEqual(p.unlisted, ["B_가상 목록밖"]);
      ok(!p.records.questions.some((q) => String(q.data.image).includes("pzimg")));
      const r = await compareDiag(p.records, copyRecords(p.records));
      strictEqual(r.result, "같음");
    }
  })();
});

/** 가상 받은 폴더를 읽어 짝표로 드라이브 ID 를 붙이고, 그 미디어로 바꾼 받은 것을 변환한다 */
async function mediaSetup(seed = 1, fsMut?: (files: Map<string, Uint8Array>) => void) {
  const src: DiagSource = fakeSource(seed);
  const { files, manifest } = fakeMediaRoot(src);
  fsMut?.(files);
  const fs: FsLike = fakeFs(files, ["R/System_Assets", "R/A_가상 빈 폴더"]);
  const scan = await scanMedia("R", fs);
  const att = attachIds(scan.files, manifest);
  for (const f of [...src.folders, ...src.backups]) {
    const g = att.folders.get(f.folder) ?? { images: [], audios: [] };
    f.images = g.images;
    f.audios = g.audios;
  }
  src.brand = att.brand;
  return { src, files, fs, scan, att, parsed: parseDiag(src) };
}

Deno.test("미디어: 받은 폴더 읽기·sha256·짝표·저장 경로", async () => {
  const { files, scan, att, parsed } = await mediaSetup();
  strictEqual(scan.files.length, files.size);
  strictEqual(att.no_id, 0);
  const one = scan.files.find((f) => f.box === "audio" && !f.backup)!;
  strictEqual(one.sha256, await sha256Bytes(files.get(one.path)!));
  strictEqual(one.bytes, files.get(one.path)!.length);
  // 빈 폴더 1(두 창고 없음) + 묶음 없는 지운 시험지(오디오창고 없음)
  deepStrictEqual(scan.notes, { "이미지창고 없는 시험지 폴더": 1, "오디오창고 없는 시험지 폴더": 2 });
  const sum = scanSummary(scan.files, att.no_id);
  deepStrictEqual([sum.total, sum.by_box.image.files, sum.by_box["image(백업)"].files, sum.by_box.audio.files, sum.by_box.brand.files], [25, 16, 4, 3, 2]);
  // 짝표로 이은 드라이브 ID 가 사진 주소와 이어져 끊어진 연결 0
  deepStrictEqual(parsed.mismatches, []);
  const plan = mediaPlan(parsed.records, scan.files);
  strictEqual(plan.items.length, parsed.records.media.length + parsed.records.brand.length);
  deepStrictEqual(plan.missing_local, []);
  const paths = plan.items.map((i) => i.path);
  ok(paths.includes("cat_1700000000001/img/paimg000000000000xyz.png"));
  ok(paths.includes("cat_1700000000001/audio/paaud000000000001xyz.mp3"));
  ok(paths.includes("bak_20261101_093000/img/pcimg000000000003xyz.png"));
  ok(paths.includes("brand/logo.png") && paths.includes("brand/banner.png"));
  ok(paths.every((p) => /^[A-Za-z0-9_/.-]+$/.test(p)), "저장 경로에 한글·공백이 들어감");
  strictEqual(plan.items.find((i) => i.path.endsWith(".mp3"))!.mime, "audio/mpeg");
  // 드라이브 ID 가 없으면 내용 지문으로(다시 돌려도 같은 경로)
  strictEqual(storagePath("media", { paper: "paper:cat_9", kind: "image", name: "a.JPG", drive_id: "", sha256: "ab".repeat(32) }), "cat_9/img/n-abababababababab.jpg");
});

Deno.test("미디어: 가짜 저장소로 올리기 → 전수 대조 같음 · 다시 올려도 같음 · 덮지 않음", async () => {
  const { fs, scan, parsed } = await mediaSetup();
  const plan = mediaPlan(parsed.records, scan.files), store = memoryStore();
  const up = await uploadPlan(plan, store, (p) => fs.readFile(p));
  deepStrictEqual([up.put, up.same, up.conflict], [plan.items.length, 0, []]);
  const c = await compareMedia(plan, store);
  strictEqual(c.result, "같음");
  ok(c.ok && c.planned === plan.items.length && c.bytes > 0);
  const again = await uploadPlan(plan, store, (p) => fs.readFile(p));
  deepStrictEqual([again.put, again.same], [0, plan.items.length]);
  // 저장소 내용이 바뀌면(다른 내용) 다음 올리기는 덮지 않고, 대조는 다름
  const it = plan.items[2];
  store.data.delete(it.path); // 저장소는 덮어쓰지 않으므로 지우고 다른 내용을 넣어 흉내
  await store.put(it.path, new TextEncoder().encode("다른 내용"), it.mime);
  const third = await uploadPlan(plan, store, (p) => fs.readFile(p));
  deepStrictEqual(third.conflict, [it.key]);
  const c2 = await compareMedia(plan, store);
  deepStrictEqual([c2.result, c2.differ], ["다름", [it.key]]);
});

Deno.test("미디어: 빠짐·더함·받은 파일 없음·내용 바뀜을 잡는다", async () => {
  const { fs, scan, parsed } = await mediaSetup();
  const plan = mediaPlan(parsed.records, scan.files), store = memoryStore();
  await uploadPlan(plan, store, (p) => fs.readFile(p));
  store.data.delete(plan.items[0].path);
  await store.put("cat_x/img/extra1.png", new Uint8Array([1]), "image/png");
  await store.put("ws1/12/image/1700000000000_abcdefabcdef.png", new Uint8Array([1]), "image/png"); // 화면이 올린 모양은 옮기기 대조에서 뺀다
  const c = await compareMedia(plan, store);
  deepStrictEqual([c.result, c.missing, c.extra], ["다름", [plan.items[0].key], ["cat_x/img/extra1.png"]]);
  // 받은 폴더에 파일이 빠지면 계획의 missing_local 로, 대조도 다름
  const gone = scan.files.find((f) => f.box === "image")!;
  const plan2 = mediaPlan(parsed.records, scan.files.filter((f) => f !== gone));
  strictEqual(plan2.missing_local.length, 1);
  strictEqual((await compareMedia(plan2, store)).ok, false);
  // 계획을 만든 뒤 받은 파일 내용이 바뀌면 그 파일만 실패로 세고 나머지는 끝까지 올린다
  const ch = await uploadPlan(plan, memoryStore(), async (p) => p === plan.items[1].local ? new Uint8Array([9, 9]) : await fs.readFile(p));
  deepStrictEqual([ch.failed, ch.put, ch.errors.length], [[plan.items[1].key], plan.items.length - 1, 1]);
  ok(ch.errors[0].includes("계획과 다릅니다"), ch.errors[0]);
  // 짝표가 없으면 드라이브 ID 빈칸 → 사진 주소와 못 이어 끊어진 연결로 드러난다
  const { files: f2, manifest } = fakeMediaRoot(fakeSource());
  const s2 = await scanMedia("R", fakeFs(f2));
  strictEqual(attachIds(s2.files, manifest.slice(1)).no_id, 1);
});

Deno.test("검수 Rv266: 불 값 칸 FALSE 가 빈칸으로 사라지지 않음", () => {
  strictEqual(s(false), "FALSE");
  strictEqual(s(true), "TRUE");
  const src = fakeSource();
  const qRows = src.folders[0].bank![0].rows, sRows = src.folders[0].students![0].rows;
  qRows[1][10] = false; // O/X 문항 정답(엑셀 불 값 칸)
  qRows[2][10] = true;
  const note = S_HEAD.indexOf("기타사항"), sec = S_HEAD.indexOf("AI_영역코멘트(JSON)");
  sRows[1][note] = false;
  sRows[2][sec] = JSON.stringify({ Grammar: "가상 문법", Reading: null });
  const p = parseDiag(src);
  const q = (no: number) => p.records.questions.find((x) => x.key === `q:paper:cat_1700000000001:${no}`)!.data; // key 는 문항번호
  strictEqual(q(1).answer, "FALSE");
  strictEqual(q(2).answer, "TRUE");
  deepStrictEqual(p.intentional.find((x) => x.rule.startsWith("정답 참/거짓"))?.keys, ["q:paper:cat_1700000000001:1", "q:paper:cat_1700000000001:2"]);
  strictEqual(p.records.comments.find((c) => c.key === "c:paper:cat_1700000000001:1000:note")?.data.body, "FALSE");
  // 값 없는 영역 코멘트(null)는 글자 'null' 로 옮기지 않는다
  ok(!p.records.comments.some((c) => c.key.startsWith("c:paper:cat_1700000000001:1001:section:Reading")));
  ok(p.records.comments.some((c) => c.key === "c:paper:cat_1700000000001:1001:section:Grammar"));
});

Deno.test("검수 Rv266: 비밀 꼴 키는 끝이 아니어도 막음", () => {
  for (const k of ["geminiApiKeys", "apiKeyList", "adminPassword1", "teacherPin", "pinCode", "secretValue", "authToken2"]) ok(isSecretKey(k), k);
  for (const k of ["categories", "questions", "logo", "banner", "classes", "shipping"]) ok(!isSecretKey(k), k);
  const src = fakeSource();
  src.settings[0].rows.push(["geminiApiKeys", "FAKE-GEMINI-KEY-555"], ["adminPassword1", "FAKE-PW-666"]);
  const p = parseDiag(src), all = JSON.stringify(p);
  ok(!all.includes("FAKE-GEMINI-KEY-555") && !all.includes("FAKE-PW-666"), "결과에 비밀값이 들어감");
  deepStrictEqual(p.settingKeys.filter((k) => ["geminiApiKeys", "adminPassword1"].includes(k.key)).map((k) => k.moved), [false, false]);
});

Deno.test("검수 Rv266: 드라이브 ID 없는 미디어가 한 폴더에 여럿이어도 멈추지 않음", async () => {
  const src = fakeSource();
  const { files, manifest } = fakeMediaRoot(src);
  // 첫 시험지 이미지의 짝표 줄을 모두 뺀다 + 같은 내용 파일을 하나 더(드라이브 ID 없음)
  const first = src.folders[0].folder;
  const dupPath = `R/${first}/이미지창고/가상_0.png`;
  files.set(`R/${first}/이미지창고/가상_0_사본.png`, files.get(dupPath)!);
  const scan = await scanMedia("R", fakeFs(files));
  const att = attachIds(scan.files, manifest.filter((m) => !(m.folder === first && m.box === "image")).filter((m) => m.box !== "brand"));
  strictEqual(att.no_id, 10 + 1); // 로고·배너는 세지 않음
  strictEqual(att.unused, 0);
  for (const f of [...src.folders, ...src.backups]) Object.assign(f, att.folders.get(f.folder) ?? { images: [], audios: [] });
  src.brand = att.brand;
  const p = parseDiag(src);
  strictEqual(p.records.media.filter((m) => m.data.paper === "paper:cat_1700000000001" && m.data.kind === "image").length, 10, "같은 내용 두 파일은 한 줄로 합침(검수 Rv284 — bank.media.storage_path 하나뿐)");
  strictEqual(p.notes["드라이브 ID 없는 미디어(사진 주소와 못 이음)"], 10);
  strictEqual(p.notes["드라이브 ID 없는 같은 내용 미디어(한 줄로 합침)"], 1);
  ok(p.records.media.every((m) => !String(m.key).includes("가상_")), "줄 key 에 파일 이름이 없음(출력에 이름이 나가지 않게)");
  ok(p.mismatches.some((m) => m.what.includes("끊어진 연결")), "짝이 없으면 끊어진 연결로 드러나야 함");
  // 같은 내용 두 파일은 한 줄·한 경로로 올리고, 대조는 같음
  const plan = mediaPlan(p.records, scan.files);
  strictEqual(plan.notes["같은 내용 파일(한 경로로 합침)"], undefined);
  strictEqual(plan.items.length, p.records.media.length + p.records.brand.length);
  const store = memoryStore();
  await uploadPlan(plan, store, (x) => fakeFs(files).readFile(x));
  strictEqual((await compareMedia(plan, store)).result, "같음");
  // 짝표에 같은 파일 두 줄 · 안 맞는 줄은 개수로 보고
  const a2 = attachIds(scan.files, [...manifest, manifest[0], { folder: "A_없는 폴더", box: "image", name: "x.png", drive_id: "x" }]);
  deepStrictEqual([a2.dup, a2.unused, a2.missing], [1, 1, ["A_없는 폴더/image/x.png"]]);
});

Deno.test("성적표 배너(core.brand_assets banner 자리): PNG·WebP 400KB 이하만 줄 하나 · JPEG·큰 그림·둘 이상은 줄 없이 알림", () => {
  // 2×1 PNG 머리(IHDR 가로 2 · 세로 1) — 로고 자리 규칙(lib/brand_rules.ts sniff)이 가로·세로를 읽는 곳까지
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const withBanner = (data: Uint8Array | undefined, name = "academy_banner.png", more = false) => {
    const src = fakeSource();
    src.brand = [{ ...src.brand[0] }, { ...src.brand[1], name, data }, ...(more ? [{ ...src.brand[1], name: "academy_banner.webp", data }] : [])];
    return parseDiag(src);
  };
  const p = withBanner(png);
  deepStrictEqual(p.records.banner.map((r) => [r.key, r.data.mime, r.data.width, r.data.height, r.data.bytes, r.data.b64]), [["banner", "image/png", 2, 1, png.length, btoa(String.fromCharCode(...png))]]);
  strictEqual(p.records.brand.length, 2, "배너 그림은 로고·배너 미디어로도 그대로");
  const jpg = withBanner(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), "academy_banner.png");
  deepStrictEqual([jpg.records.banner.length, jpg.notes["성적표 배너가 PNG·WebP 400KB 이하가 아님(배너 자리에 넣지 않음 — 원장님이 화면에서 올림)"]], [0, 1]);
  const big = new Uint8Array(400 * 1024 + 1);
  big.set(png);
  strictEqual(withBanner(big).records.banner.length, 0, "400KB 넘음");
  const two = withBanner(png, "academy_banner.png", true);
  deepStrictEqual([two.records.banner.length, two.notes["성적표 배너 파일이 둘 이상(배너 자리에 넣지 않음 — 원장님이 화면에서 올림)"]], [0, 1]);
});

async function assertRejects(fn: () => Promise<unknown>, re: RegExp) {
  try { await fn(); } catch (e) { ok(re.test((e as Error).message), (e as Error).message); return; }
  ok(false, "멈추지 않음");
}

Deno.test("명령 줄 원본 읽기: 받은 루트 폴더(통합DB·학생DB JSON) + 설정·학급 평균·지시문 → parseDiag 가 직접 만든 받은 것과 같음", async () => {
  const { src, files, parsed } = await mediaSetup();
  const { manifest } = fakeMediaRoot(fakeSource());
  const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  for (const [list, dir] of [[src.folders, "R"], [src.backups, "R/백업"]] as const) {
    for (const f of list) { files.set(`${dir}/${f.folder}/통합DB_가상.json`, enc(f.bank)); files.set(`${dir}/${f.folder}/학생DB_가상.json`, enc(f.students)); }
  }
  files.set("S/설정.json", enc(src.settings)); files.set("S/평균.json", enc({ ClassAverageConfig: src.classAvg![0].rows })); files.set("S/지시문.json", enc(src.prompts));
  const fs = fakeFs(files, ["R/System_Assets", "R/A_가상 빈 폴더"]);
  const got = parseDiag(await loadSource("R", { settings: "S/설정.json", classAvg: "S/평균.json", prompts: "S/지시문.json", manifest }, fs));
  strictEqual((await compareDiag(parsed.records, got.records)).result, "같음");
  // 빈 폴더(A_가상 빈 폴더)는 시험지 목록에 없어 옮기지 않고 이름을 보고
  deepStrictEqual([got.unlisted, { ...got.notes, "시험지 목록에 없는 폴더(옮기지 않음 — 원장님 확인)": undefined }], [["A_가상 빈 폴더"], { ...parsed.notes, "시험지 목록에 없는 폴더(옮기지 않음 — 원장님 확인)": undefined }]);
  // 한 폴더에 통합DB 가 둘이면 멈춤
  files.set(`R/${src.folders[0].folder}/통합DB_사본.json`, enc(src.folders[0].bank));
  await assertRejects(() => loadSource("R", { settings: "S/설정.json", manifest }, fakeFs(files)), /통합DB 파일이 2개/);
});

Deno.test("넣기 핵심(가상 메모리 DB): plan → run(시험) → run --apply → compare → 다시 run(멱등) → 사람이 고친 줄 → undo → run", async () => {
  const p = parseDiag(fakeSource()), rs = p.records, db = memoryDb();
  const all = KINDS.reduce((a, k) => a + rs[k].length, 0);
  const pl = await planDiag(db, rs);
  deepStrictEqual(pl.total, { insert: all, update: 0, same: 0, remove: 0, skip: 0 });
  // 시험 실행: 넣고 대조한 뒤 되돌림(바뀐 것 없음)
  const dry = await runDiag(db, rs, false);
  deepStrictEqual([dry.applied, dry.compare.result, db.commits, db.rows("questions").length], [false, "같음", 0, 0]);
  const r1 = await runDiag(db, rs, true);
  deepStrictEqual([r1.applied, r1.compare.result, r1.plan.total.insert, db.commits], [true, "같음", all, 1]);
  const now = Object.fromEntries(KINDS.map((k) => [k, db.rows(k)])) as unknown as Records;
  strictEqual((await compareDiag(rs, now)).result, "같음");
  // 다시 돌려도 넣기·고치기·지우기 0
  deepStrictEqual((await runDiag(db, rs, true)).plan.total, { insert: 0, update: 0, same: all, remove: 0, skip: 0 });
  // 사람이 문항 하나를 고침 + 원본에서 응시 줄 하나가 바뀌고 코멘트 하나가 없어짐 → 고친 줄은 건너뛰고 나머지만
  const qk = rs.questions[0].key;
  db.touch("questions", qk, { ...rs.questions[0].data, note: "사람이 고침" });
  const rs2 = structuredClone(rs);
  rs2.questions[0].data.title = "원본에서 바뀜";
  rs2.attempts[0].data.total = 999;
  const gone = rs2.comments.pop()!.key;
  const r2 = await runDiag(db, rs2, true);
  deepStrictEqual([r2.plan.total.update, r2.plan.total.remove, r2.plan.total.skip, r2.skipped_diff], [1, 1, 1, 1]);
  deepStrictEqual(r2.plan.kinds.find((k) => k.kind === "questions")!.skip_keys, [qk]);
  ok(!db.rows("comments").some((c) => c.key === gone));
  // 되돌리기: 시험 실행은 그대로, 실제는 고친 줄만 남김
  const u0 = await undoDiag(db, false);
  strictEqual(db.rows("attempts").length, rs.attempts.length);
  deepStrictEqual(u0.kept_keys, [qk]);
  const u1 = await undoDiag(db, true);
  deepStrictEqual([u1.applied, u1.kept_touched, KINDS.map((k) => db.rows(k).length).reduce((a, n) => a + n, 0)], [true, { "문항": 1 }, 1]);
  // 다시 넣기: 고친 줄은 그대로(건너뜀), 나머지는 다시 같음
  const r3 = await runDiag(db, rs, true);
  deepStrictEqual([r3.plan.total.insert, r3.plan.total.skip, r3.skipped_diff], [all - 1, 1, 1]);
  strictEqual(db.rows("questions").find((q) => q.key === qk)!.data.note, "사람이 고침");
});

Deno.test("넣기 핵심: 대조가 맞지 않으면 멈추고 아무것도 넣지 않음 · 실서버는 확인 글자", async () => {
  const rs = parseDiag(fakeSource()).records, inner = memoryDb();
  // 쓰는 중에 값 하나가 바뀌는 어댑터(잘못 만든 SQL 을 흉내)
  const bad: DiagStore = { transaction: (fn, commit) => inner.transaction((tx) => fn({ ...tx, upsert: (k, recs) => tx.upsert(k, recs.map((r, i) => (k === "attempts" && i === 0 ? { key: r.key, data: { ...r.data, total: -1 } } : r))) }), commit) };
  await assertRejects(() => runDiag(bad, rs, true), /전수 대조가 맞지 않아 멈췄습니다/);
  deepStrictEqual([inner.commits, inner.rows("attempts").length], [0, 0]);
  assertDiagLiveOk("postgres://postgres@localhost:5433/postgres", []);
  throws(() => assertDiagLiveOk("postgres://u:p@db.example.test:5432/postgres", ["--apply"]), /실서버로 보입니다/);
  throws(() => assertDiagLiveOk("cli:abcdefghijklmnopqrst", ["--live-ok=틀림"]), /실서버로 보입니다/);
  assertDiagLiveOk("cli:abcdefghijklmnopqrst", [`--live-ok=${LIVE_OK}`]);
});

/** 옛 시트에서 줄을 지우거나 끼운 뒤 다시 읽은 것(DB 가 담는 꼴) */
const projected = (src: DiagSource) => projectDiag(parseDiag(src).records, 2026).records;
const refs = (db: ReturnType<typeof memoryDb>, paper: string) => db.rows("attempts").filter((a) => a.data.paper === paper).map((a) => String(a.data.legacy_ref)).sort();

Deno.test("줄 번호가 밀려도 같은 줄로 찾는다: 옛 시트에서 응시 한 줄을 지운 뒤 다시 돌려도 새 사이트에서 고친 줄의 뒤 학생이 빠지지 않음", async () => {
  const src = fakeSource(), before = projected(src), db = memoryDb(), paper = before.papers[0].key;
  await runDiag(db, before, true);
  const rows = src.folders[0].students![0].rows, gone = String(rows[2][1]), kept = String(rows[4][1]), later = String(rows[5][1]);
  // 선생님이 새 사이트에서 5번째 줄 학생을 고침 → 옛 시트에서는 3번째 줄을 지움(뒤 줄이 한 칸씩 당겨짐)
  const hit = db.rows("attempts").find((a) => a.data.paper === paper && a.data.legacy_ref === kept)!;
  db.touch("attempts", hit.key, { ...hit.data, class_name: "사람이 고친 반" });
  rows.splice(2, 1);
  const after = projected(src), pl = await planDiag(db, after);
  const n = (k: string) => { const x = pl.kinds.find((p) => p.kind === k)!; return [x.insert, x.remove]; };
  deepStrictEqual([n("attempts"), n("item_details")], [[0, 1], [0, 1]]);
  strictEqual(pl.kinds.find((p) => p.kind === "item_details")!.update, 0); // 문항 점수는 다시 쓰지 않음
  await runDiag(db, after, true);
  deepStrictEqual(refs(db, paper), rows.slice(1).map((r) => String(r[1])).sort()); // 남은 학생이 한 번씩
  ok(!refs(db, paper).includes(gone) && refs(db, paper).includes(later));
  strictEqual(db.rows("attempts").find((a) => a.data.legacy_ref === kept && a.data.paper === paper)!.data.class_name, "사람이 고친 반");
  // 코멘트도 제 학생에게 붙어 있음
  const own = new Map(after.comments.map((c) => [c.key, c.data.body]));
  for (const c of db.rows("comments")) strictEqual(c.data.body, own.get(c.key));
});

Deno.test("줄 번호가 밀려도 같은 줄로 찾는다: 옛 문항 하나를 지운 뒤 다시 돌려도 새 사이트에서 고친 문항의 뒤 문항이 빠지지 않음", async () => {
  const src = fakeSource(), before = projected(src), db = memoryDb(), paper = before.papers[0].key;
  await runDiag(db, before, true);
  const rows = src.folders[0].bank![0].rows, kept = Number(rows[8][0]);
  const hit = db.rows("questions").find((q) => q.data.paper === paper && q.data.no === kept)!;
  db.touch("questions", hit.key, { ...hit.data, title: "사람이 고친 질문" });
  rows.splice(7, 1);
  await runDiag(db, projected(src), true);
  const mine = db.rows("questions").filter((q) => q.data.paper === paper);
  deepStrictEqual(mine.map((q) => Number(q.data.no)).sort((a, b) => a - b), rows.slice(1).map((r) => Number(r[0])));
  strictEqual(mine.find((q) => q.data.no === kept)!.data.title, "사람이 고친 질문");
});

Deno.test("학생ID 가 겹치거나 비거나 낯선 글자인 응시 줄: 이름·응시일·학년으로 갈라 모두 남고, key 에 이름이 없음", async () => {
  const src = fakeSource(), rows = src.folders[0].students![0].rows, db = memoryDb();
  rows[2][1] = rows[1][1]; // 다른 학생인데 학생ID 가 같음(옛 기록에 1쌍)
  rows[3][1] = ""; rows[4][1] = "가상 손:입력";
  rows.push([...rows[5]]); // 모든 칸이 같은 줄이 둘
  const a = projected(src), paper = a.papers[0].key, mine = a.attempts.filter((x) => x.data.paper === paper);
  strictEqual(new Set(mine.map((x) => x.key)).size, rows.length - 1);
  ok(mine.every((x) => /^att:paper:[^:]+:[A-Za-z0-9_.~-]+$/.test(x.key)) && !studentNames(src).some((n) => mine.some((x) => x.key.includes(n))));
  await runDiag(db, a, true);
  strictEqual((await runDiag(db, projected(src), true)).plan.total.same, KINDS.reduce((n, k) => n + a[k].length, 0));
  // 겹친 둘 가운데 새 사이트에서 고친 앞 줄을 옛 시트에서 지워도 뒤 학생은 남는다
  const first = mine[0], second = String(rows[2][2]);
  db.touch("attempts", first.key, { ...first.data, class_name: "사람이 고친 반" });
  rows.splice(1, 1);
  await runDiag(db, projected(src), true);
  strictEqual(db.rows("attempts").filter((x) => x.data.name === second).length, 1);
});

Deno.test("학생DB 머리글: '(JSON)' 이 붙은 이름·안 붙은 이름 모두 읽고, 모르는 칸은 말없이 버리지 않고 알림", () => {
  const src = fakeSource(), real = parseDiag(src).records, n = (r: Records, kind: string) => r.comments.filter((c) => c.data.kind === kind).length;
  ok(real.item_details.length > 0 && n(real, "section") > 0 && n(real, "overall") > 0);
  const old = structuredClone(src);
  for (const f of [...old.folders, ...old.backups]) f.students![0].rows[0] = f.students![0].rows[0].map((h) => String(h).replace("(JSON)", ""));
  deepStrictEqual(parseDiag(old).records, real);
  const odd = structuredClone(src);
  odd.folders[0].students![0].rows[0][S_HEAD.indexOf("AI_영역코멘트(JSON)")] = "영역별 의견";
  strictEqual(parseDiag(odd).notes["학생DB 모르는 머리 칸(읽지 않음): 영역별 의견"], 1);
  strictEqual(Object.keys(parseDiag(src).notes).filter((k) => k.includes("모르는 머리 칸")).length, 0);
});

Deno.test("문항별상세 빈 영역·난이도: 같은 시험지·같은 번호 문제은행 문항 값으로 채움 · 적힌 값은 그대로 · 문항이 없거나 번호가 겹치면 빈칸으로 두고 셈", () => {
  const raw = parseDiag(fakeSource()).records, full = projectDiag(raw, 2026);
  deepStrictEqual(full.filled, { attempts: 0, rows: 0, left_blank: 0 });
  type It = Record<string, unknown>;
  const itemsOf = (rs: typeof raw, i: number) => rs.item_details[i].data.items as It[];
  const src = structuredClone(raw), a = itemsOf(src, 0), b = itemsOf(src, 1);
  for (const x of a) Object.assign(x, { section: "", difficulty: "" });
  Object.assign(b[0], { difficulty: "" }); // 난이도만 빈칸 → 난이도만 채움
  Object.assign(b[1], { section: "적힌영역", difficulty: "" });
  const got = projectDiag(src, 2026);
  deepStrictEqual(got.filled, { attempts: 2, rows: a.length + 2, left_blank: 0 });
  deepStrictEqual(got.records.item_details[0], full.records.item_details[0]); // 처음부터 적혀 있던 것과 같은 꼴
  deepStrictEqual(itemsOf(got.records, 1)[0], itemsOf(full.records, 1)[0]);
  deepStrictEqual([itemsOf(got.records, 1)[1].section, itemsOf(got.records, 1)[1].difficulty], ["적힌영역", itemsOf(full.records, 1)[1].difficulty]);
  // 문제은행에 그 번호가 없거나(1번) 둘이면(2번) 짐작하지 않음 — 다른 시험지의 같은 번호도 쓰지 않음
  const paper = src.item_details[0].data.paper, mine = src.questions.filter((q) => q.data.paper === paper);
  src.questions = src.questions.filter((q) => q !== mine[0]);
  src.questions.push({ key: `${mine[1].key}x`, data: { ...mine[1].data } });
  const odd = projectDiag(src, 2026), oi = itemsOf(odd.records, 0);
  deepStrictEqual([oi[0].section, oi[0].difficulty, oi[1].section, oi[1].difficulty], ["", "", "", ""]);
  strictEqual(oi[2].section, itemsOf(full.records, 0)[2].section);
  strictEqual(odd.filled.left_blank, 4); // 응시 둘 × 문항 둘
});

Deno.test("넣기 핵심: 문항별상세가 바꾼 줄 수가 미리보기와 다르면 멈추고 아무것도 넣지 않음", async () => {
  const src = projectDiag(parseDiag(fakeSource()).records, 2026).records, base = memoryDb();
  const none = { scores_relinked: 0, scores_changed: 0, scores_inserted: 0, scores_deleted: 0, items_inserted: 0, items_deleted: 0 };
  const wrap = (deleted: number): DiagStore => ({
    transaction: (fn, commit) => base.transaction((tx) => fn({ ...tx, detailPlan: () => Promise.resolve({ ...none }), detailDone: () => Promise.resolve({ ...none, scores_deleted: deleted }) }), commit),
  });
  await rejects(runDiag(wrap(3), src, true), /미리보기와 달라/);
  strictEqual(base.commits, 0);
  deepStrictEqual((await runDiag(wrap(0), src, true)).plan.details, none);
});

Deno.test("시험 학년도: 넘긴 연도를 모든 시험지에 그대로 — 만든 날·지운 날·돌린 날에서 짐작하지 않음", () => {
  const r = projectDiag(parseDiag(fakeSource()).records, 2025).records;
  deepStrictEqual([...r.papers, ...r.deleted_papers].map((p) => p.data.school_year), [2025, 2025, 2025]);
  for (const y of [0, 1999, 2101, 2026.5, Number.NaN]) throws(() => projectDiag(parseDiag(fakeSource()).records, y), /학년도/);
});
