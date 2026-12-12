import { StrictMode, useState, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "@marketone/ui";
import "./app.css";
import { preload } from "./preload.ts";
import { StageProvider, useStage } from "./stage.tsx";
import type { SceneId } from "./types.ts";
import { StartScreen, Voice, wantsVoice } from "./voice.tsx";
import Signup from "./scenes/signup.tsx";
import Website from "./scenes/website.tsx";
import Market from "./scenes/market.tsx";
import Connect from "./scenes/connect.tsx";
import Brief from "./scenes/brief.tsx";
import Plan from "./scenes/plan.tsx";
import Making from "./scenes/making.tsx";
import Ads from "./scenes/ads.tsx";
import Publish from "./scenes/publish.tsx";
import Results from "./scenes/results.tsx";
import Learn from "./scenes/learn.tsx";

const scenes: Record<SceneId, ComponentType> = { signup: Signup, website: Website, market: Market, connect: Connect, brief: Brief, plan: Plan, making: Making, ads: Ads, publish: Publish, results: Results, learn: Learn };
function Scene({ id }: { id: string }) { const { scene } = useStage(); const Now = scenes[scene]; return <div key={id} className="animate-fade-in"><Now /></div>; }

await preload();
function App() {
  const [started, setStarted] = useState(!wantsVoice);
  return started ? <StageProvider>{(key) => <><Scene id={key} /><Voice key={`voice-${key}`} /><Toaster /></>}</StageProvider> : <StartScreen onStart={() => setStarted(true)} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
