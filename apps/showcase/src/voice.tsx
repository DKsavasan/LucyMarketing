import { useEffect, useRef, useState } from "react";
import { Button, Wordmark } from "@marketone/ui";
import { lines } from "./data/voice.ts";
import { useElapsed, useStage } from "./stage.tsx";

/** The spoken guide. Each line belongs to one moment in one scene, so voice and picture stay together even if a scene runs slow. */
let sound: AudioContext | null = null, playing: AudioBufferSourceNode | null = null;
const clips = new Map<number, AudioBuffer>();

export const wantsVoice = new URLSearchParams(location.search).get("voice") === "1";

async function load(): Promise<void> {
  sound ??= new AudioContext();
  await Promise.all(lines.map(async (_, i) => { const r = await fetch(`media/voice/${String(i).padStart(2, "0")}.mp3`); clips.set(i, await sound!.decodeAudioData(await r.arrayBuffer())); }));
}
function say(i: number): void {
  const clip = clips.get(i); if (!sound || !clip) return;
  try { playing?.stop(); } catch { /* it had ended */ }
  playing = sound.createBufferSource(); playing.buffer = clip; playing.connect(sound.destination); playing.start();
}

/** Mounted once for each showing of a scene. Speaks only in the hands-free run. */
export function Voice() {
  const { scene, auto, paused } = useStage();
  const ms = useElapsed(), said = useRef(new Set<number>());
  useEffect(() => { if (sound) void (paused ? sound.suspend() : sound.resume()); }, [paused]);
  useEffect(() => {
    if (!wantsVoice || !auto) return;
    lines.forEach((l, i) => { if (l.scene === scene && ms >= l.at * 1000 && !said.current.has(i)) { said.current.add(i); say(i); } });
  }, [ms, scene, auto]);
  return null;
}

/** Browsers play sound only after a click, so the run with voice starts with one. */
export function StartScreen({ onStart }: { onStart(): void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { load().then(() => setReady(true), () => setReady(true)); }, []);
  return (
    <main className="grid min-h-dvh place-items-center bg-ground px-6">
      <div className="flex flex-col items-center gap-10 text-center">
        <Wordmark size={72} />
        <Button variant="primary" size="lg" disabled={!ready} onClick={() => { void sound?.resume(); onStart(); }}>Play with sound</Button>
      </div>
    </main>
  );
}
