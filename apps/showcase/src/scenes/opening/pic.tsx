import { useState, type ReactNode } from "react";

/** A picture that leaves a calm place when its file is not there yet. */
export function Pic({ src, alt, className, instead = null }: { src: string; alt: string; className?: string; instead?: ReactNode }) {
  const [missing, setMissing] = useState(false);
  return missing ? <>{instead}</> : <img src={src} alt={alt} className={className} onError={() => setMissing(true)} />;
}
