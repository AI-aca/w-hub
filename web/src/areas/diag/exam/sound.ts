// 응시 화면 소리 확인: 시험 전에 브라우저가 만든 짧은 소리(도레미파솔라시도)를 들려준다. 원본 playAudioTest(옛 응시 화면)와 같은 방식 —
//   파일을 받지 않고(Web Audio 발진기), 시험 시간·듣기 횟수와 상관없다(서버를 부르지 않음). 끝나면(마지막 음의 ended) done 을 부른다.
const NOTES = [261, 293, 329, 349, 392, 440, 494, 523];
const NOTE_SEC = 0.25;

/** 소리를 낸다. 낼 수 없으면(브라우저가 막음) done(오류 글) */
export function playScale(done: (err?: string) => void): void {
  const AC = globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) { done("이 브라우저는 소리 확인을 할 수 없습니다. 선생님께 알려 주세요."); return; }
  try {
    const ctx = new AC();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.connect(ctx.destination);
    let t = ctx.currentTime + 0.05;
    NOTES.forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(f, t);
      o.connect(gain);
      o.start(t);
      o.stop(t + NOTE_SEC * 0.9);
      if (i === NOTES.length - 1) o.onended = () => { void ctx.close(); done(); };
      t += NOTE_SEC;
    });
    void ctx.resume();
  } catch (e) {
    done(`소리를 내지 못했습니다(${e instanceof Error ? e.message : String(e)}). 선생님께 알려 주세요.`);
  }
}
