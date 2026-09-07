"use client";

import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

interface SeatStepperProps {
  value: number;
  onChange: (next: number) => void;
  max: number;
  capacity: number;
  taken: number;
  tone?: "dark" | "light";
  className?: string;
}

/**
 * 1–8 seat selector with a live map of the bench: taken seats, your seats,
 * and what is still free.
 */
export function SeatStepper({
  value,
  onChange,
  max,
  capacity,
  taken,
  tone = "dark",
  className,
}: SeatStepperProps) {
  const dark = tone === "dark";
  const canDecrease = value > 1;
  const canIncrease = value < max;

  const buttonClass = cn(
    "grid size-11 place-items-center rounded-full border transition-colors",
    dark
      ? "border-white/20 text-bone hover:border-ember-400 hover:text-clay disabled:border-white/10 disabled:text-mist-dim"
      : "border-clay text-ink hover:border-ember-600 hover:text-ink disabled:border-linen disabled:text-clay",
    "disabled:cursor-not-allowed",
  );

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div className="flex items-center gap-5">
        <button
          type="button"
          className={buttonClass}
          onClick={() => onChange(Math.max(1, value - 1))}
          disabled={!canDecrease}
          aria-label="Remove a seat"
        >
          <Minus className="size-4" strokeWidth={1.75} />
        </button>

        <div className="min-w-20 text-center">
          <span
            className={cn(
              "font-display text-4xl font-light tabular-nums",
              dark ? "text-bone" : "text-ink",
            )}
            aria-live="polite"
          >
            {value}
          </span>
          <span className={cn("ml-2 text-sm", dark ? "text-mist-dim" : "text-stone")}>
            {value === 1 ? "seat" : "seats"}
          </span>
        </div>

        <button
          type="button"
          className={buttonClass}
          onClick={() => onChange(Math.min(max, value + 1))}
          disabled={!canIncrease}
          aria-label="Add a seat"
        >
          <Plus className="size-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex items-center gap-1.5" aria-hidden>
        {Array.from({ length: capacity }).map((_, index) => {
          const isTaken = index < taken;
          const isYours = !isTaken && index < taken + value;
          return (
            <span
              key={index}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-colors",
                isYours
                  ? "bg-ember-500"
                  : isTaken
                    ? dark
                      ? "bg-white/25"
                      : "bg-clay"
                    : dark
                      ? "bg-white/8"
                      : "bg-linen",
              )}
            />
          );
        })}
      </div>
      <p className={cn("text-xs", dark ? "text-mist-dim" : "text-stone")}>
        {taken} of {capacity} seats already taken on this session
      </p>
    </div>
  );
}
