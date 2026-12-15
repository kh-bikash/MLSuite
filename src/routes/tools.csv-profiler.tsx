import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import Papa from "papaparse";
import { PublicToolLayout } from "@/components/PublicToolLayout";

export const Route = createFileRoute("/tools/csv-profiler")({
  head: () => ({ meta: [{ title: "CSV Profiler — ML Inspector AI" }] }),
  component: CsvProfiler,
});

const EXAMPLE = `model,accuracy,latency_ms,region
baseline,0.78,240,us
candidate,0.84,180,eu
candidate,0.82,,us
test,0.81,205,eu`;
const MAX_BYTES = 2_000_000;

function CsvProfiler() {
  const [source, setSource] = useState("");
  const [filename, setFilename] = useState("");
  const [error, setError] = useState("");

  const report = useMemo(() => {
    if (!source.trim()) return null;
    if (source.length > MAX_BYTES)
      return { error: "CSV is too large. Use a file under 2 MB." } as const;
    const parsed = Papa.parse<Record<string, string>>(source, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (header) => header.trim(),
    });
    const fields = parsed.meta.fields ?? [];
    if (fields.length === 0 || parsed.data.length === 0)
      return { error: "Add a header row and at least one data row." } as const;
    const columns = fields.map((name) => {
      const values = parsed.data.map((row) => String(row[name] ?? "").trim());
      const filled = values.filter(Boolean);
      const numeric =
        filled.length > 0 &&
        filled.every((value) => value !== "" && Number.isFinite(Number(value)));
      const numbers = numeric ? filled.map(Number) : [];
      const min = numeric ? numbers.reduce((lowest, n) => Math.min(lowest, n), Infinity) : null;
      const max = numeric ? numbers.reduce((highest, n) => Math.max(highest, n), -Infinity) : null;
      return {
        name,
        missing: values.length - filled.length,
        unique: new Set(filled).size,
        kind: numeric ? "Number" : "Text",
        min,
        max,
        mean: numeric ? numbers.reduce((sum, n) => sum + n, 0) / numbers.length : null,
      };
    });
    return { rows: parsed.data, fields, columns, warnings: parsed.errors.length } as const;
  }, [source]);

  const loadFile = async (file?: File) => {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError("CSV is too large. Use a file under 2 MB.");
      return;
    }
    setError("");
    setFilename(file.name);
    setSource(await file.text());
  };

  return (
    <PublicToolLayout
      title="CSV Profiler"
      category="Data analysis"
      description="Inspect column types, missing values, and numeric ranges before you train or evaluate a model."
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <section className="rounded-2xl border border-border bg-surface p-6">
          <h2 className="text-lg font-semibold">Add your data</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Paste CSV text or open a local file (up to 2 MB).
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <label className="cursor-pointer rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-85">
              Choose CSV file
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(event) => void loadFile(event.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setSource(EXAMPLE);
                setFilename("example.csv");
                setError("");
              }}
              className="rounded-full border border-border px-4 py-2 text-sm font-medium hover:bg-secondary"
            >
              Load example
            </button>
          </div>
          {filename && <p className="mt-3 text-xs text-ink-soft">Loaded: {filename}</p>}
          <label htmlFor="csv-input" className="mt-5 block text-sm font-medium">
            CSV text
          </label>
          <textarea
            id="csv-input"
            value={source}
            onChange={(event) => {
              setSource(event.target.value);
              setFilename("");
              setError("");
            }}
            rows={12}
            spellCheck={false}
            placeholder="column_a,column_b&#10;value_1,42"
            className="mt-2 w-full rounded-xl border border-border bg-background p-3 font-mono text-xs leading-relaxed outline-none focus:ring-2 focus:ring-ring"
          />
          {(error || (report && "error" in report && report.error)) && (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {error || (report && "error" in report ? report.error : "")}
            </p>
          )}
        </section>

        <section
          aria-live="polite"
          className="min-w-0 rounded-2xl border border-border bg-surface p-6"
        >
          <h2 className="text-lg font-semibold">Profile</h2>
          {!report || "error" in report ? (
            <p className="mt-4 text-sm text-ink-soft">
              Load an example or add a CSV to see its profile.
            </p>
          ) : (
            <>
              <div className="mt-5 grid grid-cols-3 gap-3">
                <Metric label="Rows" value={report.rows.length} />
                <Metric label="Columns" value={report.fields.length} />
                <Metric
                  label="Missing cells"
                  value={report.columns.reduce((sum, c) => sum + c.missing, 0)}
                />
              </div>
              {report.warnings > 0 && (
                <p className="mt-4 text-xs text-ink-soft">
                  {report.warnings} row formatting warning(s). Check for missing or extra fields.
                </p>
              )}
              <div className="mt-6 overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-ink-soft">
                      <th className="py-2 pr-3">Column</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Missing</th>
                      <th className="py-2 pr-3">Unique</th>
                      <th className="py-2">Range / mean</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.columns.slice(0, 40).map((column) => (
                      <tr key={column.name} className="border-b border-border/60">
                        <td className="py-3 pr-3 font-medium">{column.name || "(unnamed)"}</td>
                        <td className="py-3 pr-3">{column.kind}</td>
                        <td className="py-3 pr-3">{column.missing}</td>
                        <td className="py-3 pr-3">{column.unique}</td>
                        <td className="py-3 text-xs text-ink-soft">
                          {column.mean === null
                            ? "—"
                            : `${format(column.min)}–${format(column.max)} · avg ${format(column.mean)}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.columns.length > 40 && (
                <p className="mt-2 text-xs text-ink-soft">Showing the first 40 columns.</p>
              )}
              <h3 className="mt-8 text-sm font-semibold">First five rows</h3>
              <div className="mt-2 overflow-x-auto">
                <table className="min-w-full border-collapse text-left text-xs">
                  <thead>
                    <tr>
                      {report.fields.slice(0, 12).map((field) => (
                        <th key={field} className="border-b border-border px-3 py-2">
                          {field}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.slice(0, 5).map((row, index) => (
                      <tr key={index}>
                        {report.fields.slice(0, 12).map((field) => (
                          <td key={field} className="border-b border-border/60 px-3 py-2">
                            {row[field] || "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.fields.length > 12 && (
                <p className="mt-2 text-xs text-ink-soft">Preview shows the first 12 columns.</p>
              )}
            </>
          )}
        </section>
      </div>
    </PublicToolLayout>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-secondary/60 p-4">
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-ink-soft">{label}</div>
    </div>
  );
}

function format(value: number | null) {
  return value === null ? "—" : Number(value.toFixed(3)).toLocaleString();
}
