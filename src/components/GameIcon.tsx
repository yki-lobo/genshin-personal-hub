"use client";

import { useState } from "react";
import { deriveFallbackIconUrlFromSrc } from "@/lib/shared/good-key";

interface GameIconProps {
  src: string | null | undefined;
  fallbackSrc?: string | null;
  rawIcon?: string | null;
  alt: string;
  size?: number;
  className?: string;
}

export function GameIcon({
  src,
  fallbackSrc,
  rawIcon,
  alt,
  size = 40,
  className = "",
}: GameIconProps) {
  const [errorState, setErrorState] = useState<{
    src: string | null | undefined;
    stage: 1 | 2;
  } | null>(null);

  const stage = errorState && errorState.src === src ? errorState.stage : 0;
  const secondarySrc = fallbackSrc ?? deriveFallbackIconUrlFromSrc(src, rawIcon);
  const activeSrc = stage === 0 ? src : stage === 1 ? secondarySrc : null;

  if (!activeSrc) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-400 ${className}`}
        title={alt}
      >
        {alt.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={activeSrc}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      onError={() => {
        if (stage === 0 && secondarySrc && secondarySrc !== src) {
          setErrorState({ src, stage: 1 });
        } else {
          setErrorState({ src, stage: 2 });
        }
      }}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-md border border-slate-700 bg-slate-900 object-contain ${className}`}
    />
  );
}
