import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

const tools = [
  { to: "/tools/workbench", label: "ML Workspace" },
  { to: "/tools/csv-profiler", label: "CSV Profiler" },
  { to: "/tools/gradient-descent", label: "Gradient Descent" },
  { to: "/tools/prompt-builder", label: "Prompt Builder" },
] as const;

export function PublicToolLayout({
  title,
  category,
  description,
  children,
}: {
  title: string;
  category: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface/90">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <Link to="/" className="text-sm font-semibold tracking-tight hover:underline">
            ML Inspector AI
          </Link>
          <nav
            aria-label="Free tools"
            className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-ink-soft"
          >
            {tools.map((tool) => (
              <Link
                key={tool.to}
                to={tool.to}
                activeProps={{ className: "font-semibold text-foreground" }}
                className="hover:text-foreground"
              >
                {tool.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-12">
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-ink-soft">
          Free browser tool · {category}
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight md:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-ink-soft">{description}</p>
        <p className="mt-2 text-xs text-ink-soft">
          Core analyses run in your browser without an account or API key. Optional model calls
          require your own key.
        </p>
        <div className="mt-10">{children}</div>
      </main>
    </div>
  );
}
