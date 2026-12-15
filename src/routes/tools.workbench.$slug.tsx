import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PublicToolLayout } from "@/components/PublicToolLayout";
import {
  asMarkdown,
  findLocalTool,
  type LocalTool,
  type ToolInput,
  type ToolReport,
} from "@/lib/local-workbench";

export const Route = createFileRoute("/tools/workbench/$slug")({
  head: () => ({ meta: [{ title: "ML Workspace Tool — ML Inspector AI" }] }),
  component: WorkbenchRoute,
});

function WorkbenchRoute() {
  const { slug } = Route.useParams();
  const tool = findLocalTool(slug);
  if (!tool)
    return (
      <div className="mx-auto max-w-xl p-10">
        <h1 className="text-2xl font-semibold">Tool not found</h1>
        <Link to="/tools/workbench" className="mt-4 inline-block underline">
          Back to workspace
        </Link>
      </div>
    );
  return <ToolPage key={slug} tool={tool} />;
}

function ToolPage({ tool }: { tool: LocalTool }) {
  const [input, setInput] = useState<ToolInput>({ ...tool.sample });
  const [report, setReport] = useState<ToolReport | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  const run = () => {
    try {
      setReport(tool.run(input));
      setError("");
    } catch (caught) {
      setReport(null);
      setError(caught instanceof Error ? caught.message : "Could not process this input.");
    }
  };
  const download = () => {
    if (!report) return;
    const blob = new Blob([asMarkdown(report, tool.title)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${tool.slug}-result.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const downloadPdf = async () => {
    if (!report?.markdown) return;
    try {
      const { jsPDF } = await import("jspdf");
      const pdf = new jsPDF({ unit: "pt", format: "a4" });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 54;
      const textWidth = pageWidth - margin * 2;
      let y = margin;
      const nextPage = (height: number) => {
        if (y + height > pageHeight - margin) {
          pdf.addPage();
          y = margin;
        }
      };
      for (const rawLine of report.markdown.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) {
          y += 9;
          continue;
        }
        const heading = line.startsWith("# ") || line.startsWith("## ");
        const title = line.startsWith("# ");
        const content = line.replace(/^#{1,2}\s+/, "").replace(/^>\s*/, "").replace(/^- \[ \] /, "[ ] ");
        const fontSize = title ? 20 : heading ? 13 : 10;
        const lineHeight = title ? 25 : heading ? 18 : 15;
        pdf.setFont("helvetica", heading ? "bold" : "normal");
        pdf.setFontSize(fontSize);
        pdf.setTextColor(heading ? "#172554" : "#334155");
        const wrapped = pdf.splitTextToSize(content, textWidth) as string[];
        nextPage(wrapped.length * lineHeight + 6);
        pdf.text(wrapped, margin, y, { lineHeightFactor: lineHeight / fontSize });
        y += wrapped.length * lineHeight + (heading ? 8 : 3);
      }
      const pageCount = pdf.getNumberOfPages();
      for (let page = 1; page <= pageCount; page++) {
        pdf.setPage(page);
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(8);
        pdf.setTextColor("#64748b");
        pdf.text("Draft self-assessment · Review evidence before use", margin, pageHeight - 29);
        pdf.text(`${page} / ${pageCount}`, pageWidth - margin, pageHeight - 29, { align: "right" });
      }
      pdf.save("ai-product-audit-report.pdf");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create PDF.");
    }
  };

  return (
    <PublicToolLayout title={tool.title} category="ML workspace" description={tool.description}>
      <Link
        to="/tools/workbench"
        className="mb-6 inline-flex text-sm font-medium text-ink-soft hover:text-foreground"
      >
        ← All 11 tools
      </Link>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="min-w-0 rounded-2xl border border-border bg-surface p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Inputs</h2>
              <p className="mt-1 text-sm text-ink-soft">Edit the example or enter your own data.</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!ready}
                onClick={() => {
                  setInput({ ...tool.sample });
                  setReport(null);
                  setError("");
                }}
                className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
              >
                Load example
              </button>
              <button
                type="button"
                disabled={!ready}
                onClick={() => {
                  setInput({});
                  setReport(null);
                  setError("");
                }}
                className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
              >
                Clear
              </button>
            </div>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              run();
            }}
            className="mt-6 space-y-5"
          >
            {tool.fields.map((field) => (
              <label key={field.key} className="block text-sm font-medium">
                {field.label}
                {field.required && <span className="ml-1 text-destructive">*</span>}
                {field.hint && (
                  <span className="ml-2 text-xs font-normal text-ink-soft">{field.hint}</span>
                )}
                {field.kind === "textarea" ? (
                  <textarea
                    value={input[field.key] ?? ""}
                    onChange={(event) => setInput({ ...input, [field.key]: event.target.value })}
                    rows={
                      field.key === "csv" || field.key === "vectors" || field.key === "tasks"
                        ? 12
                        : 5
                    }
                    required={field.required}
                    className="mt-2 w-full rounded-xl border border-border bg-background p-3 font-mono text-xs leading-relaxed outline-none focus:ring-2 focus:ring-ring"
                  />
                ) : field.kind === "select" ? (
                  <select
                    value={input[field.key] ?? field.options?.[0] ?? ""}
                    onChange={(event) => setInput({ ...input, [field.key]: event.target.value })}
                    className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
                  >
                    {field.options?.map((option) => (
                      <option key={option}>{option}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={field.kind === "number" ? "number" : "text"}
                    min={field.kind === "number" ? 0 : undefined}
                    step={field.kind === "number" ? "any" : undefined}
                    value={input[field.key] ?? ""}
                    onChange={(event) => setInput({ ...input, [field.key]: event.target.value })}
                    required={field.required}
                    className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
                  />
                )}
              </label>
            ))}
            <button
              type="submit"
              disabled={!ready}
              className="rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-85 disabled:cursor-wait disabled:opacity-50"
            >
              {ready ? tool.action : "Preparing tool…"}
            </button>
          </form>
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
        </section>

        <section
          aria-live="polite"
          className="min-w-0 rounded-2xl border border-border bg-surface p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Result</h2>
            {report && (
              <div className="flex gap-2">
                {tool.slug === "audit-reports" && (
                  <button
                    type="button"
                    onClick={downloadPdf}
                    className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
                  >
                    Download PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={download}
                  className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
                >
                  Download .md
                </button>
              </div>
            )}
          </div>
          {!report ? (
            <p className="mt-5 text-sm text-ink-soft">Run the tool to see its result here.</p>
          ) : (
            <>
              <p className="mt-5 text-sm leading-relaxed">{report.summary}</p>
              {report.metrics && (
                <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {report.metrics.map((metric) => (
                    <div key={metric.label} className="rounded-xl bg-secondary/60 p-4">
                      <div className="text-xl font-semibold tabular-nums">{metric.value}</div>
                      <div className="mt-1 text-xs text-ink-soft">{metric.label}</div>
                    </div>
                  ))}
                </div>
              )}
              {report.sections?.map((section) => (
                <div key={section.title} className="mt-7">
                  <h3 className="text-sm font-semibold">{section.title}</h3>
                  <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">
                    {section.lines.map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
              ))}
              {report.table && (
                <div className="mt-7 overflow-x-auto">
                  <table className="min-w-full border-collapse text-left text-xs">
                    <thead>
                      <tr>
                        {report.table.headers.map((header) => (
                          <th
                            key={header}
                            className="border-b border-border px-3 py-2 font-semibold"
                          >
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {report.table.rows.map((row, index) => (
                        <tr key={index}>
                          {row.map((value, cell) => (
                            <td
                              key={cell}
                              className="border-b border-border/60 px-3 py-2 align-top"
                            >
                              {value}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {report.markdown && (
                <div className="mt-7">
                  <h3 className="text-sm font-semibold">Generated document</h3>
                  <textarea
                    aria-label="Generated document"
                    readOnly
                    value={report.markdown}
                    rows={18}
                    className="mt-2 w-full rounded-xl border border-border bg-background p-3 font-mono text-xs leading-relaxed"
                  />
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </PublicToolLayout>
  );
}
