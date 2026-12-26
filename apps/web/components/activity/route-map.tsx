import { decodePolyline } from "@/lib/polyline";

const WIDTH = 360;
const HEIGHT = 200;
const PADDING = 22;

/**
 * The shape of a route, without streets. Drawn here so a member's location
 * is never sent to a map provider.
 */
export function RouteMap({ route }: { route: string }) {
  const points = decodePolyline(route);
  if (points.length < 2) return null;

  // A degree of longitude narrows away from the equator.
  const narrow = Math.cos((points[0][0] * Math.PI) / 180);
  const xs = points.map(([, lng]) => lng * narrow);
  const ys = points.map(([lat]) => -lat);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const height = Math.max(...ys) - top;
  const scale = Math.min(
    (WIDTH - PADDING * 2) / (width || 1e-9),
    (HEIGHT - PADDING * 2) / (height || 1e-9),
  );
  const drawn = points.map((_, i) => [
    WIDTH / 2 + (xs[i] - left - width / 2) * scale,
    HEIGHT / 2 + (ys[i] - top - height / 2) * scale,
  ]);
  const [start] = drawn;
  const end = drawn[drawn.length - 1];

  return (
    <figure className="bg-card">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="block w-full"
        role="img"
        aria-label="Your route"
      >
        <polyline
          points={drawn
            .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
            .join(" ")}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx={end[0]}
          cy={end[1]}
          r="5"
          fill="var(--primary)"
          stroke="var(--card)"
          strokeWidth="2"
        />
        <circle
          cx={start[0]}
          cy={start[1]}
          r="5"
          fill="var(--foreground)"
          stroke="var(--card)"
          strokeWidth="2"
        />
      </svg>
      <figcaption className="px-4 pb-3 text-xs text-muted-foreground">
        Only you can see your route
      </figcaption>
    </figure>
  );
}
