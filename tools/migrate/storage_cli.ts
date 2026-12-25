// 저장소(Storage) 파일을 서비스 키 없이 다루는 길: 로그인된 supabase CLI 의 storage cp · rm 을 빌린다. storage_rest.ts 의 함수들이 store.cli 가 있으면 이쪽을 부른다.
//   키는 CLI 가 스스로 받아 쓰고 이 도구에는 오지 않는다(화면·파일·기록에 나올 값이 없음). 오류 글은 mask·redact 를 거쳐 남긴다.
//   있는지·크기·목록·저장소 설정은 읽기 전용 질의(storage.objects · storage.buckets)로 읽는다.
//   받기는 옛 사이트와 W-HUB 모두, 올리기·지우기·저장소 만들기는 W-HUB 만(assertTargetRef — CLI 를 부르기 전에 봄).
//   올리기는 파일 하나씩만 한다: CLI 3.4.0 은 하나를 올릴 때 덮지 않지만(x-upsert 없음 → 저장소가 409) --recursive 는 덮는다. 그래서 --recursive 는 쓰지 않는다.
//   CLI 3.4.0 은 실서버 쓰기(올리기 · 지우기 · 저장소 만들기)에 확인을 요구하고, 터미널이 아니거나 에이전트가 돌리면 묻지 못해 멈춘다. 그 확인(--yes)은 approveStore 로
//     --confirm-prod 와 --approval 을 확인한 저장소에만 넘긴다. 확인하지 않은 저장소에 쓰려 하면 CLI 를 부르기 전에 멈춘다. --yes 를 붙여도 하나 올리기는 덮지 않는다(3.4.0 코드: overwrite 는 --recursive 만).
//   CLI 에 넘기는 내 PC 쪽 경로는 임시 폴더 안의 이름만 쓴다('C:/…' 는 CLI 가 저장소 주소로 잘못 읽어 멈춤). 임시 폴더(whub-store-…)는 끝나면 늘 지운다.
//   목록은 저장소마다 한 번 읽어 두고 쓴다. 저장소를 다시 볼 때(bucketInfo)와 지운 뒤에는 새로 읽는다. CLI 한 번에 몇 초가 걸린다.
import { assertSourceRef, assertTargetRef, cliReadOnlyQuery, mask, runCli } from "./cli.ts";
import { assertProdMark } from "./run_opts.ts";
import { redact, type Store } from "./storage_rest.ts";

export interface BucketRule { id: string; maxBytes: number; mime: string[] }
type Sizes = Map<string, number>;
const seen = new WeakMap<Store, Map<string, Sizes>>();

/** DB 접속 값 'cli:<ref>' → 같은 프로젝트의 저장소. source 는 받기만 할 곳(옛 사이트), target 은 W-HUB */
export function cliStore(db: string | undefined, side: "source" | "target"): Store {
  if (!db?.startsWith("cli:")) throw new Error(`--storage=cli 는 --${side}=cli:<프로젝트 번호> 일 때만 씁니다(같은 프로젝트의 저장소를 엶). 아무것도 하지 않았습니다.`);
  const ref = db.slice(4);
  if (side === "target") assertTargetRef(ref); else assertSourceRef(ref);
  return { url: `cli:${ref}`, key: "", cli: ref };
}
/** 쓰기를 승인한 저장소(이 실행 안에서만). approveStore 만 더한다 */
const approved = new WeakSet<Store>();
/** 명령 줄에 --confirm-prod=<그 저장소 ref> 와 --approval="<승인 근거>" 가 모두 있으면 이 저장소에 쓰기를 허락한다. 하나라도 없거나 다르면 멈춤(CLI 를 부르기 전). CLI 길이 아닌 저장소는 확인만 한다 */
export function approveStore(s: Store, what: string, args: string[]): void {
  assertProdMark(what, s.cli ? `cli:${s.cli}` : s.url, args);
  if (s.cli) approved.add(s);
}
/** CLI 에 넘길 쓰기 확인. 승인하지 않은 저장소면 멈춤 */
function yes(s: Store): string {
  assertTargetRef(s.cli!);
  if (!approved.has(s)) throw new Error("실서버 저장소에 쓰는 승인(--confirm-prod · --approval)을 확인하지 않아 멈췄습니다. 아무것도 하지 않았습니다.");
  return "--yes";
}
/** --storage=cli 를 넘겼는지. 다른 값이면 멈춤 */
export function wantsCli(args: string[]): boolean {
  const v = args.find((a) => a === "--storage" || a.startsWith("--storage="));
  if (v === undefined) return false;
  if (v !== "--storage=cli") throw new Error("--storage 에는 cli 만 넣을 수 있습니다(--storage=cli). 아무것도 하지 않았습니다.");
  return true;
}

const bucketOk = (id: string) => { if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("저장소 이름 모양이 아닙니다."); return id; };
/** 저장소 위치 → CLI 가 읽는 주소. CLI 는 주소를 한 번 풀어 쓰므로 조각마다 부호화하고, 푼 뒤에도 주소를 깨는 글자(% ? #)가 든 위치는 다루지 않는다 */
function ssUrl(bucket: string, path: string): string {
  if (!path || path.startsWith("/") || path.endsWith("/") || /[%?#\\]/.test(path) || path.split("/").some((x) => x === "" || x === "." || x === "..")) {
    throw new Error("이 길(--storage=cli)로 다룰 수 없는 글자가 든 파일 위치입니다.");
  }
  const enc = (x: string) => encodeURIComponent(x).replace(/[!'()*~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  return `ss:///${bucketOk(bucket)}/${path.split("/").map(enc).join("/")}`;
}

/** CLI 를 새 임시 폴더에서 부르고 끝나면 폴더를 지운다. 결과 JSON 을 돌려주고, 실패면 까닭만 남긴다(위치·키 없이) */
async function call<T>(s: Store, what: string, paths: string[], args: string[], use: (dir: string, out: Record<string, unknown>) => Promise<T>, before?: (dir: string) => Promise<void>): Promise<T> {
  const dir = await Deno.makeTempDir({ prefix: "whub-store-" });
  try {
    await before?.(dir);
    const r = await runCli([...args, `--remote=${s.cli}`, "--experimental", "--output-format=json", "--workdir=."], dir);
    const line = r.out.split(/\r?\n/).findLast((l) => l.startsWith("{"));
    let out: Record<string, unknown> = {};
    try { out = line ? JSON.parse(line) : {}; } catch { /* 아래에서 모양을 봄 */ }
    if (r.code !== 0 || !line) {
      const why = (out.error as { message?: string } | undefined)?.message ?? r.err.split("\n").filter((l) => l.trim()).slice(0, 3).join(" / ");
      throw new Error(`${what}(종료 ${r.code}): ${redact(mask(why), [], [...paths, dir], 200)}`);
    }
    return await use(dir, out);
  } finally {
    await Deno.remove(dir, { recursive: true }).catch(() => {});
  }
}

/** 저장소 설정(없으면 null). 읽어 둔 목록은 버린다 — 이 뒤의 목록은 지금 것 */
export async function cliBucket(s: Store, id: string): Promise<Record<string, unknown> | null> {
  seen.get(s)?.delete(id);
  const r = await cliReadOnlyQuery(s.cli!, `select (select json_build_object('public', b.public, 'file_size_limit', b.file_size_limit, 'allowed_mime_types', b.allowed_mime_types)
    from storage.buckets b where b.id = '${bucketOk(id)}') as v`);
  return (typeof r.v === "string" ? JSON.parse(r.v) : r.v ?? null) as Record<string, unknown> | null;
}
/** 그 저장소의 파일 위치 → 크기(모르면 -1) */
export async function cliSizes(s: Store, bucket: string): Promise<Sizes> {
  let all = seen.get(s);
  if (!all) seen.set(s, all = new Map());
  const had = all.get(bucket);
  if (had) return had;
  const r = await cliReadOnlyQuery(s.cli!, `select coalesce(json_agg(json_build_array(o.name, coalesce((o.metadata->>'size')::bigint, -1)) order by o.name), '[]'::json) as v
    from storage.objects o where o.bucket_id = '${bucketOk(bucket)}'`);
  const m: Sizes = new Map((typeof r.v === "string" ? JSON.parse(r.v) : r.v) as [string, number][]);
  all.set(bucket, m);
  return m;
}
/** 받기. 목록에 없으면 null, 목록에 있는데 못 받으면 멈춤(없는 것으로 치지 않음) */
export async function cliGet(s: Store, bucket: string, path: string): Promise<Uint8Array | null> {
  if (!(await cliSizes(s, bucket)).has(path)) return null;
  return await call(s, "저장소에서 파일을 받지 못했습니다", [path], ["storage", "cp", ssUrl(bucket, path), "got.bin"], (dir) => Deno.readFile(`${dir}/got.bin`));
}
/** 올리기(새 경로에만 — 이미 있으면 저장소가 거절) */
export async function cliPut(s: Store, bucket: string, path: string, bytes: Uint8Array, mime: string): Promise<void> {
  const ok = yes(s);
  if (!/^[a-z]+\/[a-z0-9.+-]+$/.test(mime)) throw new Error("파일 종류(mime) 모양이 아닙니다.");
  const sizes = await cliSizes(s, bucket);
  if (sizes.has(path)) throw new Error("이미 있는 파일이라 올리지 않았습니다(덮지 않음).");
  await call(s, "파일을 올리지 못했습니다", [path], ["storage", "cp", ok, `--content-type=${mime}`, "put.bin", ssUrl(bucket, path)], (_dir, out) => {
    if (!Array.isArray(out.uploaded) || out.uploaded.length !== 1) throw new Error("파일을 올렸다는 답이 없습니다.");
    return Promise.resolve();
  }, (dir) => Deno.writeFile(`${dir}/put.bin`, bytes));
  sizes.set(path, bytes.length);
}
/** 지우기. 지운 뒤 목록을 다시 읽어 정말 없어진 수를 돌려준다 */
export async function cliRemove(s: Store, bucket: string, paths: string[]): Promise<number> {
  const ok = yes(s);
  seen.get(s)?.delete(bucket);
  const was = await cliSizes(s, bucket), go = paths.filter((p) => was.has(p));
  // 명령 줄 길이 한도(Windows 약 8천 자) 안에서 20개씩
  try {
    for (let i = 0; i < go.length; i += 20) {
      const part = go.slice(i, i + 20);
      await call(s, "파일을 지우지 못했습니다", part, ["storage", "rm", ok, ...part.map((p) => ssUrl(bucket, p))], () => Promise.resolve());
    }
  } finally {
    seen.get(s)?.delete(bucket); // 중간에 실패해도 다음에는 지금 목록을 읽게
  }
  if (!go.length) return 0;
  const now = await cliSizes(s, bucket);
  return go.filter((p) => !now.has(p)).length;
}
/** 저장소를 서버와 같은 규칙(비공개·크기 한도·종류)으로 맞춘다. CLI 의 seed buckets 는 없으면 만들고 있으면 설정을 덮는다 */
async function seedBucket(s: Store, b: BucketRule, fail: string): Promise<void> {
  const ok = yes(s);
  const mb = b.maxBytes / 1024 / 1024;
  if (!Number.isInteger(mb)) throw new Error("저장소 크기 한도가 MB 단위가 아닙니다.");
  const toml = `project_id = "whub-store"\n[storage]\nenabled = true\nfile_size_limit = "50MiB"\n[storage.buckets.${bucketOk(b.id)}]\npublic = false\nfile_size_limit = "${mb}MiB"\nallowed_mime_types = ${JSON.stringify(b.mime)}\n`;
  await call(s, fail, [], ["seed", "buckets", ok], () => Promise.resolve(), async (dir) => {
    await Deno.mkdir(`${dir}/supabase`);
    await Deno.writeTextFile(`${dir}/supabase/config.toml`, toml);
  });
}
/** 저장소가 없으면 비공개로 만든다. 있으면 부르지 않는다 — 있는 저장소의 한도를 넓히는 것은 cliWidenBucket 만 */
export async function cliMakeBucket(s: Store, b: BucketRule): Promise<void> {
  await seedBucket(s, b, `W-HUB 저장소 ${b.id} 를 만들지 못했습니다`);
  const made = await cliBucket(s, b.id);
  if (made?.public !== false) throw new Error(`W-HUB 저장소 ${b.id} 를 비공개로 만들었는지 확인하지 못했습니다. 아무것도 올리지 않았습니다.`);
}
/** 이미 있는 저장소의 크기 한도가 서버 규칙보다 좁으면 서버 규칙으로 넓힌다(좁히지 않음). 없거나 공개면 멈춤. 바꿨으면 [전, 뒤] 바이트, 그대로면 null */
export async function cliWidenBucket(s: Store, b: BucketRule): Promise<[number, number] | null> {
  yes(s);
  const was = await cliBucket(s, b.id), old = Number(was?.file_size_limit ?? 0);
  if (was?.public !== false) throw new Error(`W-HUB 저장소 ${b.id} 가 없거나 공개로 되어 있어 한도를 바꾸지 않습니다. 아무것도 올리지 않았습니다.`);
  if (!old || old >= b.maxBytes) return null; // 0 · 빈 값 = 저장소 한도 없음
  await seedBucket(s, b, `W-HUB 저장소 ${b.id} 의 한도를 바꾸지 못했습니다`);
  const now = await cliBucket(s, b.id);
  if (now?.public !== false || Number(now.file_size_limit) !== b.maxBytes) throw new Error(`W-HUB 저장소 ${b.id} 의 한도가 바뀌었는지 확인하지 못했습니다. 아무것도 올리지 않았습니다.`);
  return [old, b.maxBytes];
}
