"use client";

import { useState } from "react";

interface GameIconProps {
  src: string | null | undefined;
  alt: string;
  size?: number;
  className?: string;
}

export function GameIcon({
  src,
  alt,
  size = 40,
  className = "",
}: GameIconProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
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
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded-md border border-slate-700 bg-slate-900 object-contain ${className}`}
    />
  );
}
