import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PublicToolLayout } from "@/components/PublicToolLayout";
import { getOpenRouterRates, runOpenRouterModel } from "@/lib/openrouter.functions";
import { deleteRun, listSavedRuns, saveRun, type SavedWorkbenchRun } from "@/lib/workbench-storage";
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
  const [input, setInput] = useState<ToolInput>({});
  const [report, setReport] = useState<ToolReport | null>(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [savedRuns, setSavedRuns] = useState<SavedWorkbenchRun[]>([]);
  const [storageMessage, setStorageMessage] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [modelIds, setModelIds] = useState("");
  const [modelProgress, setModelProgress] = useState("");
  const [priceStatus, setPriceStatus] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setReady(true);
    if (tool.slug === "rag") {
      const transferred = sessionStorage.getItem("ml-workbench-rag-input");
      if (transferred) {
        try {
          setInput(JSON.parse(transferred) as ToolInput);
        } catch {
          /* Ignore invalid local transfer. */
        }
        sessionStorage.removeItem("ml-workbench-rag-input");
      }
    }
    listSavedRuns(tool.slug)
      .then(setSavedRuns)
      .catch(() => {
        setStorageMessage("Local history is unavailable in this browser.");
      });
  }, [tool.slug]);

  const run = () => {
    try {
      setReport(tool.run(input));
      setShareUrl("");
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
        const content = line
          .replace(/^#{1,2}\s+/, "")
          .replace(/^>\s*/, "")
          .replace(/^- \[ \] /, "[ ] ");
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
        pdf.text("Draft document · Review evidence before use", margin, pageHeight - 29);
        pdf.text(`${page} / ${pageCount}`, pageWidth - margin, pageHeight - 29, { align: "right" });
      }
      pdf.save(`${tool.slug}-report.pdf`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create PDF.");
    }
  };
  const saveCurrentRun = async () => {
    if (!report) return;
    try {
      await saveRun(tool.slug, input, report);
      setSavedRuns(await listSavedRuns(tool.slug));
      setStorageMessage("Saved in this browser.");
    } catch {
      setStorageMessage(
        "Could not save locally. Check browser storage settings or available space.",
      );
    }
  };

  const importFile = async (key: string, file: File | undefined) => {
    if (!file) return;
    if (file.size > 5_000_000) {
      setError("Use a file smaller than 5 MB.");
      return;
    }
    try {
      const value = await file.text();
      setInput((current) => ({
        ...current,
        [key]: value,
        ...(key === "rates" ? { rateFetchedAt: "" } : {}),
      }));
      setReport(null);
      setError("");
    } catch {
      setError("Could not read the selected file.");
    }
  };

  const runRealModels = async () => {
    const models = [
      ...new Set(
        modelIds
          .split(/[,\n]/)
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    ];
    if (
      !apiKey.trim() ||
      !models.length ||
      models.length > 3 ||
      models.some((model) => !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.:/-]+$/.test(model))
    ) {
      setError("Enter an OpenRouter key and 1–3 valid provider/model IDs.");
      return;
    }
    const outputs: {
      id: string;
      prompt: string;
      model: string;
      response: string;
      required?: string[];
      forbidden?: string[];
      durationMs: number;
      inputTokens: number | null;
      outputTokens: number | null;
    }[] = [];
    const mergeOutputs = () => {
      if (tool.slug === "prompts") {
        return {
          ...input,
          cases: JSON.stringify(
            outputs.map(({ id, prompt, model, response, required, forbidden }) => ({
              id,
              prompt,
              model,
              response,
              required,
              forbidden,
            })),
            null,
            2,
          ),
        };
      }
      const tasks = JSON.parse(input.tasks ?? "") as {
        task: string;
        responses?: Record<string, string>;
      }[];
      return {
        ...input,
        tasks: JSON.stringify(
          tasks.map((task) => ({
            ...task,
            responses: {
              ...(task.responses ?? {}),
              ...Object.fromEntries(
                outputs
                  .filter((item) => item.id === task.task)
                  .map((item) => [item.model, item.response]),
              ),
            },
          })),
          null,
          2,
        ),
      };
    };
    try {
      setError("");
      const calls: { prompt: string; id: string; required?: string[]; forbidden?: string[] }[] = [];
      if (tool.slug === "prompts") {
        if ((input.cases ?? "").trim()) {
          const raw = input.cases.trim();
          const cases = raw.startsWith("[")
            ? JSON.parse(raw)
            : raw
                .split(/\r?\n/)
                .filter(Boolean)
                .map((line) => JSON.parse(line));
          if (!Array.isArray(cases)) throw new Error("Prompt cases must be a JSON array or JSONL.");
          if (
            cases.some(
              (item) =>
                !item ||
                typeof item.id !== "string" ||
                typeof item.prompt !== "string" ||
                (item.required &&
                  (!Array.isArray(item.required) ||
                    item.required.some((value: unknown) => typeof value !== "string"))) ||
                (item.forbidden &&
                  (!Array.isArray(item.forbidden) ||
                    item.forbidden.some((value: unknown) => typeof value !== "string"))),
            )
          )
            throw new Error(
              "Each prompt case needs id, prompt, and optional string assertion arrays.",
            );
          for (const item of cases)
            calls.push({
              prompt: item.prompt,
              id: item.id,
              required: item.required,
              forbidden: item.forbidden,
            });
        } else calls.push({ prompt: input.prompt, id: "Single prompt" });
      } else {
        const tasks = JSON.parse(input.tasks ?? "");
        if (!Array.isArray(tasks)) throw new Error("Benchmark tasks must be a JSON array.");
        if (
          tasks.some(
            (task) =>
              !task ||
              typeof task.task !== "string" ||
              typeof task.reference !== "string" ||
              !task.reference.trim(),
          )
        )
          throw new Error(
            "Each benchmark task needs prompt text and a reference answer before model calls.",
          );
        for (const task of tasks) calls.push({ prompt: task.task, id: task.task });
      }
      if (
        !calls.length ||
        calls.length * models.length > 12 ||
        calls.some(
          (item) =>
            typeof item.prompt !== "string" ||
            !item.prompt.trim() ||
            typeof item.id !== "string" ||
            !item.id.trim(),
        )
      )
        throw new Error(
          "Supply 1–12 valid prompts; the total of prompts × models must be at most 12 per run.",
        );
      let completed = 0;
      for (const call of calls)
        for (const model of models) {
          setModelProgress(`Running ${++completed}/${calls.length * models.length}: ${model}`);
          const result = await runOpenRouterModel({ data: { apiKey, model, prompt: call.prompt } });
          outputs.push({
            id: call.id,
            prompt: call.prompt,
            model,
            response: result.response,
            required: call.required,
            forbidden: call.forbidden,
            durationMs: result.durationMs,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
          });
        }
      const next = mergeOutputs();
      const analyzed = tool.run(next);
      analyzed.sections = [
        ...(analyzed.sections ?? []),
        {
          title: "Actual provider calls",
          lines: outputs.map(
            (item) =>
              `${item.id} · ${item.model}: ${item.durationMs} ms, ${item.inputTokens ?? "?"} input tokens, ${item.outputTokens ?? "?"} output tokens`,
          ),
        },
      ];
      setInput(next);
      setReport(analyzed);
      setShareUrl("");
    } catch (caught) {
      if (outputs.length) {
        const partial = mergeOutputs();
        setInput(partial);
        setReport(tool.run(partial));
      }
      setError(
        `${caught instanceof Error ? caught.message : "Model run failed."}${outputs.length ? ` ${outputs.length} completed response(s) were kept.` : ""}`,
      );
    } finally {
      setModelProgress("");
    }
  };
  const loadLiveRates = async () => {
    try {
      const models = [
        ...new Set(
          (input.priceModels ?? "")
            .split(/[,\n]/)
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      ];
      if (!models.length || models.length > 20)
        throw new Error("Enter 1–20 OpenRouter model IDs to fetch rates.");
      setPriceStatus("Fetching current rates…");
      const result = await getOpenRouterRates({ data: { models } });
      setInput((current) => ({
        ...current,
        rates: JSON.stringify(result.rates, null, 2),
        rateFetchedAt: result.fetchedAt,
      }));
      setPriceStatus(
        `Fetched from OpenRouter at ${new Date(result.fetchedAt).toLocaleString()}. Review provider terms before budgeting.`,
      );
      setReport(null);
      setError("");
    } catch (caught) {
      setPriceStatus("");
      setError(caught instanceof Error ? caught.message : "Could not fetch rates.");
    }
  };
  const createShareLink = () => {
    if (!report) return;
    const payload = JSON.stringify({ title: tool.title, report });
    const encoded = btoa(
      Array.from(new TextEncoder().encode(payload), (byte) => String.fromCharCode(byte)).join(""),
    );
    if (encoded.length > 12_000) {
      setError("This report is too large for a share link. Download Markdown instead.");
      return;
    }
    setShareUrl(`${location.origin}/share/workbench#${encoded}`);
    setCopied(false);
    setError("");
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
              <p className="mt-1 text-sm text-ink-soft">
                Enter your data, import a file, or load an example to learn the format.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!ready}
                onClick={() => {
                  setInput({ ...tool.sample });
                  setReport(null);
                  setShareUrl("");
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
                  setShareUrl("");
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
                  <>
                    <textarea
                      value={input[field.key] ?? ""}
                      onChange={(event) =>
                        setInput({
                          ...input,
                          [field.key]: event.target.value,
                          ...(field.key === "rates" ? { rateFetchedAt: "" } : {}),
                        })
                      }
                      rows={
                        field.key === "csv" || field.key === "vectors" || field.key === "tasks"
                          ? 12
                          : 5
                      }
                      required={field.required}
                      className="mt-2 w-full rounded-xl border border-border bg-background p-3 font-mono text-xs leading-relaxed outline-none focus:ring-2 focus:ring-ring"
                    />
                    <span className="mt-2 block text-xs font-normal text-ink-soft">
                      Import a UTF-8 text, CSV, or JSON file (up to 5 MB)
                      <input
                        type="file"
                        accept=".txt,.log,.csv,.json,.jsonl,.md,text/*,application/json"
                        className="mt-1 block w-full text-xs"
                        onChange={(event) => void importFile(field.key, event.target.files?.[0])}
                      />
                    </span>
                  </>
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
          {(tool.slug === "prompts" || tool.slug === "benchmarks") && (
            <section className="mt-6 rounded-xl border border-border bg-background p-4">
              <h3 className="text-sm font-semibold">Run real models (optional)</h3>
              <p className="mt-1 text-xs text-ink-soft">
                Use your own OpenRouter key. Prompts and the key pass through this app's server to
                OpenRouter; the key is not saved. Provider charges may apply. Up to 12 calls per
                run.
              </p>
              <label className="mt-3 block text-xs font-medium">
                OpenRouter API key
                <input
                  type="password"
                  autoComplete="off"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-surface p-2 text-sm"
                />
              </label>
              <label className="mt-3 block text-xs font-medium">
                Model IDs (comma or newline separated; up to 3)
                <textarea
                  value={modelIds}
                  onChange={(event) => setModelIds(event.target.value)}
                  placeholder="provider/model-slug"
                  rows={2}
                  className="mt-1 w-full rounded-lg border border-border bg-surface p-2 text-sm"
                />
              </label>
              <button
                type="button"
                disabled={!ready || Boolean(modelProgress)}
                onClick={() => void runRealModels()}
                className="mt-3 rounded-full border border-border px-4 py-2 text-xs font-medium hover:bg-secondary disabled:opacity-50"
              >
                Run with OpenRouter
              </button>
              {modelProgress && (
                <p role="status" className="mt-2 text-xs">
                  {modelProgress}
                </p>
              )}
            </section>
          )}
          {tool.slug === "costs" && (
            <div className="mt-5">
              <button
                type="button"
                disabled={!ready || priceStatus === "Fetching current rates…"}
                onClick={() => void loadLiveRates()}
                className="rounded-full border border-border px-4 py-2 text-xs font-medium hover:bg-secondary disabled:opacity-50"
              >
                Fetch current OpenRouter rates
              </button>
              {priceStatus && (
                <p role="status" className="mt-2 text-xs text-ink-soft">
                  {priceStatus}
                </p>
              )}
            </div>
          )}
          <p className="mt-5 text-xs text-ink-soft">
            Inputs stay in this browser. Use Save run to keep an analysis on this device.
          </p>
        </section>

        <section
          aria-live="polite"
          className="min-w-0 rounded-2xl border border-border bg-surface p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Result</h2>
            {report && (
              <div className="flex flex-wrap gap-2">
                {tool.slug === "benchmarks" && (
                  <button
                    type="button"
                    onClick={createShareLink}
                    className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
                  >
                    Create read-only link
                  </button>
                )}
                {report.transfer && (
                  <Link
                    to="/tools/workbench/$slug"
                    params={{ slug: "rag" }}
                    onClick={() =>
                      sessionStorage.setItem(
                        "ml-workbench-rag-input",
                        JSON.stringify(report.transfer),
                      )
                    }
                    className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
                  >
                    Send chunks to RAG
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void saveCurrentRun()}
                  className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-secondary"
                >
                  Save run
                </button>
                {report.markdown && (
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
          {shareUrl && (
            <div className="mt-5 rounded-xl bg-secondary/50 p-3 text-xs">
              <p>
                Anyone with this link can read the report. Its contents are encoded in the URL; no
                report is stored on a server.
              </p>
              <input
                aria-label="Read-only report link"
                readOnly
                value={shareUrl}
                onFocus={(event) => event.target.select()}
                className="mt-2 w-full rounded-lg border border-border bg-background p-2 font-mono"
              />
              <button
                type="button"
                className="mt-2 font-medium underline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                    setCopied(true);
                  } catch {
                    setError("Could not copy automatically. Select and copy the link above.");
                  }
                }}
              >
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
          )}
        </section>
      </div>
      <section className="mt-6 rounded-2xl border border-border bg-surface p-6">
        <h2 className="text-lg font-semibold">Saved runs on this device</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Saved only in this browser. Export a report before clearing browser data or changing
          devices.
        </p>
        {storageMessage && (
          <p role="status" className="mt-3 text-sm">
            {storageMessage}
          </p>
        )}
        {savedRuns.length ? (
          <ul className="mt-4 divide-y divide-border">
            {savedRuns.map((run) => (
              <li
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <span>
                  {new Date(run.createdAt).toLocaleString()} · {run.report.summary.slice(0, 110)}
                </span>
                <span className="flex gap-3">
                  <button
                    type="button"
                    className="font-medium underline"
                    onClick={() => {
                      setInput(run.input);
                      setReport(run.report);
                      setShareUrl("");
                      setError("");
                    }}
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    className="text-destructive underline"
                    onClick={async () => {
                      await deleteRun(run.id);
                      setSavedRuns(await listSavedRuns(tool.slug));
                    }}
                  >
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-ink-soft">No saved runs yet.</p>
        )}
      </section>
    </PublicToolLayout>
  );
}
