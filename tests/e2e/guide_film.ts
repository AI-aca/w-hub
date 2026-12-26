// 사용 안내 그림 찍기(guide.spec.ts 가 GUIDE_CLIPS=1 일 때만 씀): 원래 화면 크기의 장면을 모두 받아 둔 뒤, 따로 천천히 WebM(VP9, 1초 30장)으로 줄인다.
//   예전에는 Playwright 가 찍으면서 바로 급하게 줄여(VP8, 1120x700) 글자가 흐렸다(원장님 12-26 "너무 흐려서 안 보여요" → 견줌에서 3번 '원래 화면 크기'로 정하심).
//   줄이는 도구는 Playwright 가 화면 시험용으로 받아 두는 ffmpeg 가운데 VP9 로 쓸 수 있는 것(새로 내려받지 않는다). 다른 것을 쓰려면 GUIDE_FFMPEG=<경로>.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";

/** 원래 화면(원장님 PC 의 브라우저 화면). 걸음을 눌러 보는 시험도 같은 크기로 돈다 — 지문의 자리·글이 찍을 때와 같게 */
export const SCREEN = { width: 1707, height: 897 };
const FPS = 30;
const SAME_TIME = 4; // 한꺼번에 줄이는 그림 수(찍는 브라우저가 느려지지 않을 만큼)

/** VP9 로 쓸 수 있는 ffmpeg. 없으면 찍기 전에 멈춘다(다 찍고 나서 알게 되지 않게) */
export function findFfmpeg(): string {
  const base = process.env.PLAYWRIGHT_BROWSERS_PATH || (process.platform === "win32" ? join(process.env.LOCALAPPDATA ?? "", "ms-playwright") : join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright"));
  const got = existsSync(base) ? readdirSync(base).filter((d) => /^ffmpeg-\d+$/.test(d)).sort((a, b) => Number(b.slice(7)) - Number(a.slice(7))) : [];
  const list = process.env.GUIDE_FFMPEG ? [process.env.GUIDE_FFMPEG] : got.flatMap((d) => readdirSync(join(base, d)).filter((f) => /^ffmpeg-/.test(f)).map((f) => join(base, d, f)));
  const ok = list.find((f) => /libvpx-vp9/.test(spawnSync(f, ["-hide_banner", "-encoders"], { encoding: "utf8" }).stdout ?? ""));
  if (!ok) throw new Error(`VP9 로 쓸 수 있는 ffmpeg 가 없습니다(${base} 의 ffmpeg-1013 이상, 또는 GUIDE_FFMPEG=<경로>).`);
  return ok;
}

/** 아무것도 바뀌지 않는 동안은 이만큼만 남긴다(ms): 이 PC 의 시험 서버 연결이 가끔 10초씩 멎는데, 그 기다림이 그림에 남으면 멈춘 것처럼 보인다. 동작 사이 쉼(guide_steps.ts rest)은 모두 이보다 짧다 */
const STILL = 1500;

interface Frame { t: number; data: Buffer }
/** 받아 둔 장면을 1초 30장으로 고르게 늘어놓아(바뀌지 않은 동안은 앞 장면 되풀이) 줄인다 */
function encode(ffmpeg: string, frames: Frame[], ms: number, out: string): Promise<void> {
  return new Promise((ok, bad) => {
    const p = spawn(ffmpeg, ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(FPS), "-i", "pipe:0", "-an",
      "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", "-crf", "24", "-b:v", "0", "-deadline", "good", "-cpu-used", "1", "-row-mt", "1", "-threads", "4", "-g", "300", out], { stdio: ["pipe", "ignore", "pipe"] });
    let err = "", gone = false, more = () => {};
    p.stdin.on("drain", () => more());
    p.stderr.on("data", (d: Buffer) => { err += d; });
    p.stdin.on("error", () => {}); // 도구가 먼저 끝나면 아래 close 가 까닭을 알린다
    p.on("error", bad);
    p.on("close", (code) => { gone = true; more(); if (code === 0) ok(); else bad(new Error(`그림 줄이기 실패(${out}): ${err.slice(0, 400)}`)); });
    void (async () => {
      let k = 0;
      for (let i = 0, n = Math.max(1, Math.ceil(ms / 1000 * FPS)); i < n; i++) {
        while (k + 1 < frames.length && frames[k + 1].t - frames[0].t <= i * 1000 / FPS) k++;
        if (gone) return;
        if (!p.stdin.write(frames[k].data)) await new Promise<void>((go) => { more = go; });
      }
      p.stdin.end(frames[frames.length - 1].data); // 끝 장면은 꼭 넣는다
    })();
  });
}

export class Film {
  private readonly ffmpeg = findFfmpeg();
  private readonly jobs: Promise<string>[] = [];
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private frames: Frame[] = [];
  private began = 0;
  constructor(private readonly page: Page, private readonly dir: string) {}

  async start(): Promise<void> {
    const frames: Frame[] = this.frames = [];
    // size 는 넘지 않을 한도다. 화면과 같은 값을 주면 1705x896 으로 줄여 보내 글자가 번진다 — 넉넉히 주어 화면 그대로 받는다
    await this.page.screencast.start({ size: { width: SCREEN.width * 2, height: SCREEN.height * 2 }, quality: 100, onFrame: (f) => { if (!frames.length) this.began = Date.now(); frames.push({ t: f.timestamp, data: f.data }); } });
  }
  /** 찍기를 마치고 줄이기를 뒤에서 시작한다(기다리지 않음 — done 이 모두 기다림) */
  async stop(clip: string): Promise<void> {
    await this.page.screencast.stop();
    const got = this.frames, all = Date.now() - this.began;
    if (!got.length) throw new Error(`${clip}: 장면을 하나도 받지 못함`);
    let at = 0;
    const frames = got.map((f, i) => { if (i) at += Math.min(STILL, f.t - got[i - 1].t); return { t: at, data: f.data }; });
    const ms = at + Math.min(STILL, Math.max(0, all - (got[got.length - 1].t - got[0].t)));
    const job = this.turn().then(() => encode(this.ffmpeg, frames, ms, join(this.dir, `${clip}.webm`))).finally(() => { this.running--; this.waiting.shift()?.(); });
    this.jobs.push(job.then(() => "", (e: unknown) => { console.error(String(e)); return clip; }));
  }
  private async turn(): Promise<void> {
    while (this.running >= SAME_TIME) await new Promise<void>((go) => this.waiting.push(go));
    this.running++;
  }
  /** 다 줄일 때까지 기다린다. 줄이지 못한 그림 이름을 돌려준다(나머지 그림은 버리지 않게) */
  async done(): Promise<string[]> { return (await Promise.all(this.jobs)).filter(Boolean); }
}
