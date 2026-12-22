"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Quantity field with − / + buttons. Typing any whole number is allowed; the
 * value is pulled back to the minimum (or cap) when the field is left. Large
 * minimums (paper sheets) step by 50 on the buttons so nobody clicks 100 times.
 */
export function QtyInput({
  id,
  value,
  onChange,
  min,
  max,
  unitNoun,
  size = "md",
  describedBy,
}: {
  id: string;
  value: number;
  onChange: (qty: number) => void;
  min: number;
  max?: number | null;
  unitNoun: string;
  size?: "sm" | "md";
  describedBy?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const step = min >= 100 ? 50 : 1;
  const clamp = (n: number) => {
    let q = Math.max(Math.floor(n), min);
    if (max) q = Math.min(q, max);
    return q;
  };
  const commit = (raw: string) => {
    const n = Number(raw.replace(/[,\s]/g, ""));
    onChange(Number.isFinite(n) && n > 0 ? clamp(n) : min);
    setDraft(null);
  };
  const btn = cn(
    "grid shrink-0 place-items-center rounded-md border transition hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent",
    size === "sm" ? "h-8 w-8" : "h-11 w-11",
  );

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={`Decrease by ${step}`}
        className={btn}
        disabled={value <= min}
        onClick={() => onChange(clamp(value - step))}
      >
        <Minus className="h-4 w-4" />
      </button>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        aria-describedby={describedBy}
        aria-label={`Quantity in ${unitNoun}`}
        className={cn(
          "w-full min-w-0 rounded-md border bg-background text-center font-semibold tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          size === "sm" ? "h-8 max-w-24 text-sm" : "h-11 max-w-32 text-base",
        )}
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit((e.target as HTMLInputElement).value);
          }
        }}
      />
      <button
        type="button"
        aria-label={`Increase by ${step}`}
        className={btn}
        disabled={!!max && value >= max}
        onClick={() => onChange(clamp(value + step))}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}
