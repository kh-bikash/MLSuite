import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PublicToolLayout } from "@/components/PublicToolLayout";
import type { ToolReport } from "@/lib/local-workbench";

export const Route = createFileRoute("/share/workbench")({
  head: () => ({ meta: [{ title: "Shared ML Report — ML Inspector AI" }] }),
  component: SharedWorkbenchReport,
});

type SharedData = { title: string; report: ToolReport };

function SharedWorkbenchReport() {
  const [data, setData] = useState<SharedData | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    try {
      const encoded = location.hash.slice(1);
      if (!encoded || encoded.length > 12_000)
        throw new Error("This report link is missing or too large.");
      const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
      const parsed = JSON.parse(new TextDecoder().decode(bytes)) as SharedData;
      if (typeof parsed.title !== "string" || typeof parsed.report?.summary !== "string")
        throw new Error("This report link is invalid.");
      setData(parsed);
    } catch {
      setError("This report link is invalid or incomplete. Ask the sender to create a new link.");
    }
  }, []);

  return (
    <PublicToolLayout
      title={data?.title ?? "Shared ML report"}
      category="Read-only report"
      description="A snapshot shared by its creator. The report data is carried in the URL fragment and is not fetched from a server."
    >
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-destructive p-4 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {data && (
        <article className="rounded-2xl border border-border bg-surface p-6">
          <p className="text-base leading-relaxed">{data.report.summary}</p>
          {data.report.metrics && (
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {data.report.metrics.map((item) => (
                <div key={item.label} className="rounded-xl bg-secondary/60 p-4">
                  <div className="text-xl font-semibold">{item.value}</div>
                  <div className="text-xs text-ink-soft">{item.label}</div>
                </div>
              ))}
            </div>
          )}
          {data.report.table && (
            <div className="mt-7 overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead>
                  <tr>
                    {data.report.table.headers.map((item) => (
                      <th key={item} className="border-b border-border px-3 py-2">
                        {item}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.report.table.rows.map((row, index) => (
                    <tr key={index}>
                      {row.map((cell, column) => (
                        <td key={column} className="border-b border-border/60 px-3 py-2">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.report.sections?.map((section) => (
            <section key={section.title} className="mt-7">
              <h2 className="font-semibold">{section.title}</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
                {section.lines.map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </section>
          ))}
          <p className="mt-8 text-xs text-ink-soft">
            This link contains a snapshot of supplied results. Verify data provenance and evaluator
            settings with the sender before relying on it.
          </p>
        </article>
      )}
    </PublicToolLayout>
  );
}
