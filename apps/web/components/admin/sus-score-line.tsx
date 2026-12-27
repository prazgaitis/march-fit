/** How unusual an activity is. Only admins receive the score. */
export function SusScoreLine({ score, reasons }: { score: number; reasons: string[] }) {
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      <span className={`font-mono font-semibold ${score >= 60 ? "text-amber-500" : ""}`}>Sus score {score}</span>
      {reasons.length > 0 && ` ${reasons.join(", ")}`}
    </p>
  );
}
