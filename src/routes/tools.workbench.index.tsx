import { createFileRoute, Link } from "@tanstack/react-router";
import { PublicToolLayout } from "@/components/PublicToolLayout";
import { LOCAL_TOOLS } from "@/lib/local-workbench";

export const Route = createFileRoute("/tools/workbench/")({
  head: () => ({ meta: [{ title: "ML Workspace — ML Inspector AI" }] }),
  component: WorkbenchIndex,
});

function WorkbenchIndex() {
  return (
    <PublicToolLayout
      title="ML Workspace"
      category="Eleven practical tools"
      description="Import real logs, CSV files, response sets, vectors, and usage data. Run repeatable analyses, save work on this device, and export reports."
    >
      <p className="mb-6 max-w-3xl rounded-xl border border-border bg-secondary/50 p-4 text-sm text-ink-soft">
        Core analyses run in your browser with no key. Prompt and benchmark tools can also call real
        models when you supply an OpenRouter key. Those requests send your prompts and key through
        this app to OpenRouter. Saved runs stay on this device. Review the method and evidence in
        each result before making decisions.
      </p>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {LOCAL_TOOLS.map((tool, index) => (
          <Link
            key={tool.slug}
            to="/tools/workbench/$slug"
            params={{ slug: tool.slug }}
            className="rounded-2xl border border-border bg-surface p-6 transition hover:shadow-pop focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span className="font-mono text-xs text-ink-soft">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h2 className="mt-4 text-lg font-semibold">{tool.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{tool.description}</p>
            <span className="mt-5 block text-xs font-semibold">Open tool →</span>
          </Link>
        ))}
      </div>
    </PublicToolLayout>
  );
}
