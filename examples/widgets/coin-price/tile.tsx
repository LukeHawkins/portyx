import { Muted, Stat, useFetchJson, type WidgetProps } from "portyx";

// Change these two lines to watch another coin.
// COIN is a CoinGecko id, for example "ethereum" or "solana". Also change "title" in widget.json.
const COIN = "bitcoin";
const CURRENCY = "usd";

type Market = {
  current_price: number;
  price_change_percentage_24h: number | null;
  high_24h: number | null;
  low_24h: number | null;
  sparkline_in_7d?: { price: number[] };
}[];

const URL =
  "https://api.coingecko.com/api/v3/coins/markets" +
  `?vs_currency=${CURRENCY}&ids=${COIN}&sparkline=true&price_change_percentage=24h`;

function money(value: number): string {
  const digits = value >= 100 ? 0 : value >= 1 ? 2 : 4;
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: CURRENCY.toUpperCase(),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

// A quiet 7 day line. It uses the text colour, so every theme styles it.
function Sparkline({ points }: { points: number[] }) {
  const w = 240;
  const h = 44;
  const min = Math.min(...points);
  const span = Math.max(...points) - min || 1;
  const step = w / (points.length - 1);
  const xy = points.map((p, i) => `${(i * step).toFixed(1)},${(h - 3 - ((p - min) / span) * (h - 6)).toFixed(1)}`);
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Price over the last 7 days"
      style={{ width: "100%", height: h, display: "block", color: "var(--muted-foreground)" }}
    >
      <polygon points={`0,${h} ${xy.join(" ")} ${w},${h}`} fill="currentColor" opacity={0.12} />
      <polyline
        points={xy.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export default function Tile(_props: WidgetProps) {
  const { data, error, loading } = useFetchJson<Market>(URL, { every: 60 });
  if (!data) {
    if (error) return <Muted>{error}</Muted>;
    return <Muted>{loading ? "Loading" : "No data"}</Muted>;
  }
  const coin = data[0];
  if (!coin) return <Muted>The coin id "{COIN}" was not found.</Muted>;

  const change = coin.price_change_percentage_24h;
  const down = change !== null && change < 0;
  // The arrow and the sign show the direction. The text keeps the theme colour, so it reads in every theme.
  const spark = coin.sparkline_in_7d?.price ?? [];

  return (
    <>
      <Stat label={CURRENCY.toUpperCase()} value={money(coin.current_price)} />
      <p
        style={{
          margin: 0,
          fontSize: "0.875rem",
          fontWeight: 500,
          fontVariantNumeric: "tabular-nums",
          color: "var(--foreground)",
        }}
      >
        {change === null
          ? "24 h change not available"
          : `${down ? "\u25BC" : "\u25B2"} ${change > 0 ? "+" : ""}${change.toFixed(2)}% in 24 h`}
      </p>
      {spark.length > 1 && <Sparkline points={spark} />}
      {coin.low_24h !== null && coin.high_24h !== null && (
        <Muted>
          24 h range {money(coin.low_24h)} to {money(coin.high_24h)}
        </Muted>
      )}
      {error && <Muted>Last refresh failed. Showing the last price.</Muted>}
    </>
  );
}
