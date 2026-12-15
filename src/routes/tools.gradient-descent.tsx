import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PublicToolLayout } from "@/components/PublicToolLayout";

export const Route = createFileRoute("/tools/gradient-descent")({
  head: () => ({ meta: [{ title: "Gradient Descent Explorer — ML Inspector AI" }] }),
  component: GradientDescent,
});

const loss = (x: number) => (x - 3) ** 2 + 1;
const plotX = (x: number) => 40 + ((x + 5) / 16) * 620;
const plotY = (y: number) => 260 - (y / 70) * 220;

function GradientDescent() {
  const [start, setStart] = useState(-4);
  const [rate, setRate] = useState(0.15);
  const [steps, setSteps] = useState(12);

  const journey = useMemo(() => {
    const points = [start];
    for (let i = 0; i < steps; i++) points.push(points.at(-1)! - rate * 2 * (points.at(-1)! - 3));
    return points;
  }, [start, rate, steps]);
  const curve = Array.from({ length: 129 }, (_, i) => {
    const x = -5 + i / 8;
    return `${plotX(x)},${plotY(loss(x))}`;
  }).join(" ");
  const path = journey.map((x) => `${plotX(x)},${plotY(loss(x))}`).join(" ");
  const final = journey.at(-1)!;

  return (
    <PublicToolLayout
      title="Gradient Descent Explorer"
      category="AI learning"
      description="See how a learning rate moves a model toward the minimum of a loss function. Adjust the controls and watch each update."
    >
      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <section className="rounded-2xl border border-border bg-surface p-6">
          <h2 className="text-lg font-semibold">Controls</h2>
          <Control
            label="Starting position"
            value={start}
            min={-4}
            max={10}
            step={0.5}
            onChange={setStart}
          />
          <Control
            label="Learning rate"
            value={rate}
            min={0.05}
            max={0.95}
            step={0.05}
            onChange={setRate}
          />
          <Control label="Updates" value={steps} min={1} max={20} step={1} onChange={setSteps} />
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRate(0.1)}
              className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
            >
              Slow · 0.1
            </button>
            <button
              type="button"
              onClick={() => setRate(0.85)}
              className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
            >
              Bouncy · 0.85
            </button>
          </div>
          <p className="mt-6 text-sm leading-relaxed text-ink-soft">
            The example loss is <strong className="text-foreground">(x − 3)² + 1</strong>. Its
            minimum is at x = 3. Each update subtracts the learning rate times the slope, 2(x − 3).
          </p>
        </section>

        <section
          aria-live="polite"
          className="min-w-0 rounded-2xl border border-border bg-surface p-6"
        >
          <h2 className="text-lg font-semibold">Training path</h2>
          <p className="mt-1 text-sm text-ink-soft">
            The dark curve is loss; the connected dots show each update.
          </p>
          <div className="mt-5 overflow-x-auto rounded-xl bg-secondary/40 p-2">
            <svg
              viewBox="0 0 700 300"
              role="img"
              aria-label={`Gradient descent from x ${start} to x ${final.toFixed(2)} in ${steps} updates`}
              className="min-w-[500px] w-full"
            >
              <line x1="40" y1="260" x2="660" y2="260" className="stroke-border" strokeWidth="2" />
              <line
                x1={plotX(3)}
                y1="28"
                x2={plotX(3)}
                y2="260"
                className="stroke-border"
                strokeDasharray="5 5"
                strokeWidth="2"
              />
              <polyline points={curve} fill="none" className="stroke-primary" strokeWidth="3" />
              <polyline
                points={path}
                fill="none"
                className="stroke-accent"
                strokeWidth="2"
                strokeDasharray="4 3"
              />
              {journey.map((x, index) => (
                <circle
                  key={index}
                  cx={plotX(x)}
                  cy={plotY(loss(x))}
                  r={index === 0 || index === journey.length - 1 ? 6 : 3.5}
                  className="fill-accent stroke-surface"
                  strokeWidth="2"
                />
              ))}
              <text x={plotX(3) + 7} y="28" className="fill-ink-soft text-[12px]">
                minimum x = 3
              </text>
              <text x="40" y="285" className="fill-ink-soft text-[12px]">
                x = −5
              </text>
              <text x="616" y="285" className="fill-ink-soft text-[12px]">
                x = 11
              </text>
            </svg>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Metric label="Final position" value={final.toFixed(3)} />
            <Metric label="Final loss" value={loss(final).toFixed(3)} />
            <Metric label="Distance to minimum" value={Math.abs(final - 3).toFixed(3)} />
          </div>
          <p className="mt-5 text-sm text-ink-soft">
            {rate > 0.5
              ? "A larger rate crosses the minimum on each step. The updates still shrink here, but they zigzag."
              : "A smaller rate approaches the minimum from one side. More updates may be needed."}
          </p>
        </section>
      </div>
    </PublicToolLayout>
  );
}

function Control({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="mt-6 block text-sm">
      <span className="flex justify-between font-medium">
        <span>{label}</span>
        <span className="tabular-nums">{value}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="mt-3 w-full accent-primary"
      />
    </label>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-secondary/60 p-4">
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-ink-soft">{label}</div>
    </div>
  );
}
