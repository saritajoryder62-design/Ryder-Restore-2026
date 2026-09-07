import { cn } from "@/lib/utils";

interface SeatBadgeProps {
  left: number;
  capacity: number;
  tone?: "dark" | "light";
  closed?: boolean;
  className?: string;
}

/** "5 / 8 seats left" — the availability signal used everywhere on the site. */
export function SeatBadge({ left, capacity, tone = "dark", closed, className }: SeatBadgeProps) {
  const full = left === 0;
  const low = left > 0 && left <= 2;

  const label = closed
    ? "Slot closed"
    : full
      ? "Fully booked"
      : `${left} / ${capacity} seats left`;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap",
        tone === "dark"
          ? "border-white/15 bg-white/5 text-mist"
          : "border-clay bg-linen text-stone",
        low && (tone === "dark" ? "border-ember-400/40 text-clay" : "border-ember-600/40 text-stone"),
        (full || closed) && "opacity-70 line-through decoration-1",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          full || closed ? "bg-mist-dim" : low ? "bg-ember-400" : "bg-emerald-400/80",
        )}
      />
      {label}
    </span>
  );
}
