// 온라인 진단 옮기기(8-C) — 받은 옛 진단 루트 폴더 읽기 · 실서버 안전장치. DB·postgres 에 닿지 않는다(명령 줄은 diag.ts).
//   DB 없는 시험(tests/migrate/diag_test.ts)이 이 파일과 diag_store.ts 만 가져온다 — run.ts(postgres)를 가져오면 시험 DB 지킴이 대상이 된다.
import { readXlsx, type ReadSheet } from "../../web/src/shared/core/xlsx_read.ts";
import { type DiagParsed, type DiagSource, type PaperFolder, sheetFromJson } from "./diag_sheet.ts";
import { attachIds, denoFs, type FsLike, type ManifestRow, scanMedia } from "./diag_media.ts";
import { assertProdMark, looksLive } from "./run_opts.ts";
import { cliStore, wantsCli } from "./storage_cli.ts";
import { ask, type Store } from "./storage_rest.ts";

/** 실서버로 보이는 곳에 run --apply · undo --apply 할 때 --live-ok=<이 글자> 가 같아야만 돈다 */
export const LIVE_OK = "원장님-승인-온라인진단-옮기기";

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const BANK_RE = /통합\s*DB.*\.(xlsx|json)$/i, STUDENT_RE = /학생\s*DB.*\.(xlsx|json)$/i;

/** 실서버로 보이면 --live-ok 가 맞아야 함(접속하기 전에) */
export function assertDiagLiveOk(target: string, args: string[]): void {
  if (!looksLive(target)) return;
  if (argVal(args, "live-ok") !== LIVE_OK) {
    throw new Error("넣는 곳이 실서버로 보입니다. 온라인 진단 옮기기를 실제로 넣거나 되돌리려면 원장님 승인 뒤 --live-ok=<확인 글자>(tools/migrate/diag_source.ts LIVE_OK)를 함께 넘기세요. 아무것도 하지 않았습니다.");
  }
}

/** 미디어 저장소(--storage=cli 면 키 없이 --target=cli:<ref> 와 같은 프로젝트의 저장소, 아니면 환경 변수 TARGET_STORAGE_URL·TARGET_STORAGE_KEY). 쓰기(write)인데 저장소나 also(DB 주소)가 실서버로 보이면
 *  --live-ok 와 --confirm-prod · --approval 이 모두 있어야 함(접속하기 전에) */
export async function storeFrom(args: string[], write: boolean, also: string[] = []): Promise<Store> {
  const s = wantsCli(args) ? cliStore(argVal(args, "target") ?? Deno.env.get("TARGET_DB_URL"), "target")
    : { url: (await ask("TARGET_STORAGE_URL")).replace(/\/+$/, ""), key: await ask("TARGET_STORAGE_KEY") };
  const live = write ? [...also, s.url].find(looksLive) : undefined;
  if (live && argVal(args, "live-ok") !== LIVE_OK) {
    throw new Error("넣는 곳이 실서버로 보입니다. 원장님 승인 뒤 --live-ok=<확인 글자>(tools/migrate/diag_source.ts LIVE_OK)를 함께 넘기세요. 아무것도 하지 않았습니다.");
  }
  if (live) assertProdMark("온라인 진단 그림·듣기", live, args);
  return s;
}

/** 짝표에 있는데 받은 폴더에 없는 파일(attachIds missing) 가운데 --allow-missing=<폴더/상자/이름> 으로 하나하나 허락하지 않은 것. 없는 파일이 아닌 이름을 허락하면 멈춤(잘못 적은 이름) */
export function missingLeft(missing: string[], args: string[]): string[] {
  const allow = new Set(args.filter((a) => a.startsWith("--allow-missing=")).map((a) => a.slice(16).normalize("NFC")));
  const odd = [...allow].filter((a) => !missing.includes(a)).length;
  if (odd) throw new Error(`--allow-missing 으로 적은 이름 ${odd}개는 없는 파일이 아닙니다(이름을 잘못 적었거나 이미 받음). diag_media_cli.ts plan 의 목록 파일에 있는 글자 그대로 적으세요. 아무것도 하지 않았습니다.`);
  return missing.filter((m) => !allow.has(m));
}
export const missingStop = (n: number) => `짝표에 있는데 받은 폴더에 없는 파일이 ${n}개 있습니다 — 그대로 넣으면 그 그림·듣기 자리가 빈칸이 됩니다. diag_media_cli.ts plan 의 목록 파일(짝표에_있는데_없는_파일)을 보고 받아 넣으세요. 빼고 넣으려면 파일마다 --allow-missing=<목록의 이름> 을 하나씩 넘겨야 합니다. 아무것도 하지 않았습니다.`;

/** 시트 파일(.xlsx · .json) → 탭들 */
export async function readSheets(path: string, fs: FsLike = denoFs): Promise<ReadSheet[]> {
  const b = await fs.readFile(path);
  if (/\.xlsx$/i.test(path)) return await readXlsx(b);
  if (!/\.json$/i.test(path)) throw new Error("시트 파일은 .xlsx 또는 .json 이어야 합니다.");
  const v = JSON.parse(new TextDecoder().decode(b));
  if (Array.isArray(v) && v.every((x) => x && typeof x === "object" && !Array.isArray(x) && "rows" in x)) return v.map((x, i) => sheetFromJson(String(x.name ?? `탭${i + 1}`), x));
  if (v && typeof v === "object" && !Array.isArray(v)) return Object.entries(v).map(([n, rows]) => sheetFromJson(n, rows));
  throw new Error("JSON 시트 파일은 [{name, rows}] 또는 {탭 이름: rows} 모양이어야 합니다.");
}

/** 시험지 폴더 하나에서 이름이 맞는 파일 하나(없으면 null, 둘 이상이면 멈춤) */
async function pick(fs: FsLike, dir: string, re: RegExp, what: string): Promise<string | null> {
  const hit = (await fs.readDir(dir)).filter((e) => e.isFile && re.test(e.name)).map((e) => e.name).sort();
  if (hit.length > 1) throw new Error(`시험지 폴더 하나에 ${what} 파일이 ${hit.length}개 있습니다(어느 것을 읽을지 모름).`);
  return hit.length ? `${dir}/${hit[0]}` : null;
}

export interface LoadOpts { settings: string; classAvg?: string; prompts?: string; manifest?: ManifestRow[] }
/** 받은 루트 폴더 + 시트 파일 → DiagSource(diag_sheet.ts 가 받는 꼴). 미디어는 diag_media scanMedia·attachIds 로 지문·드라이브 ID */
export async function loadSource(root: string, o: LoadOpts, fs: FsLike = denoFs): Promise<DiagSource> {
  return (await loadSourceFull(root, o, fs)).src;
}
/** loadSource 와 같고, 읽은 미디어 목록(scan)·짝짓기 결과(att)도 돌려준다(미디어 올리기 diag_media_cli.ts 가 같은 읽기를 한 번만 하게) */
export async function loadSourceFull(root: string, o: LoadOpts, fs: FsLike = denoFs) {
  const scan = await scanMedia(root, fs), att = attachIds(scan.files, o.manifest ?? []);
  const folder = async (dir: string, name: string): Promise<PaperFolder> => {
    const bank = await pick(fs, dir, BANK_RE, "통합DB"), students = await pick(fs, dir, STUDENT_RE, "학생DB");
    const m = att.folders.get(name) ?? { images: [], audios: [] };
    return { folder: name, bank: bank ? await readSheets(bank, fs) : null, students: students ? await readSheets(students, fs) : null, images: m.images, audios: m.audios };
  };
  const folders: PaperFolder[] = [], backups: PaperFolder[] = [];
  for (const e of (await fs.readDir(root)).filter((x) => x.isDirectory).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.name === "백업") { for (const b of (await fs.readDir(`${root}/백업`)).filter((x) => x.isDirectory)) backups.push(await folder(`${root}/백업/${b.name}`, b.name)); }
    else if (/^[AB]_/.test(e.name)) folders.push(await folder(`${root}/${e.name}`, e.name));
  }
  const prompts = o.prompts ? JSON.parse(new TextDecoder().decode(await fs.readFile(o.prompts))) : [];
  if (!Array.isArray(prompts) || prompts.some((p) => !p || typeof p.key !== "string" || typeof p.text !== "string")) throw new Error("--prompts 는 [{key, text}] JSON 이어야 합니다.");
  const src: DiagSource = {
    settings: await readSheets(o.settings, fs), classAvg: o.classAvg ? await readSheets(o.classAvg, fs) : null,
    folders, backups, brand: att.brand, prompts,
  };
  return { src, scan, att };
}

/** 받은 것 요약(개수만 — 이름·점수 없음) */
export function sourceSummary(p: DiagParsed) {
  return {
    counts: Object.fromEntries(Object.entries(p.records).map(([k, v]) => [k, v.length])),
    intentional: p.intentional.map((x) => `${x.kind} · ${x.rule} · ${x.keys.length}줄`),
    mismatches: p.mismatches.length, dup_ids: p.dupIds, unlisted_folders: p.unlisted, notes: p.notes,
    setting_keys: p.settingKeys.map((k) => `${k.key}:${k.moved ? "옮김" : "옮기지 않음"}`),
  };
}
