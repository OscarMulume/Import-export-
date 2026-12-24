import { formatCdf, formatUsd, type Money } from "@/lib/money";

const SIZES = {
  sm: { usd: "text-sm", cdf: "text-xs" },
  md: { usd: "text-base", cdf: "text-xs" },
  lg: { usd: "text-xl", cdf: "text-sm" },
} as const;

/**
 * Prix sur deux lignes : le montant en dollars d'abord, le montant en francs congolais dessous.
 * Les chiffres sont alignés (tabular-nums) pour se comparer d'un coup d'œil dans une liste.
 */
export function PriceStack({
  price,
  size = "md",
  align = "right",
}: {
  price: Money;
  size?: keyof typeof SIZES;
  align?: "left" | "right";
}) {
  const s = SIZES[size];
  return (
    <span className={`inline-flex flex-col leading-tight ${align === "right" ? "items-end text-right" : "items-start"}`}>
      <span className={`text-price ${s.usd}`}>{formatUsd(price.usd)}</span>
      <span className={`text-price font-medium text-muted ${s.cdf}`}>{formatCdf(price.cdf)}</span>
    </span>
  );
}
