import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PublicToolLayout } from "@/components/PublicToolLayout";

export const Route = createFileRoute("/tools/prompt-builder")({
  head: () => ({ meta: [{ title: "Prompt Builder — ML Inspector AI" }] }),
  component: PromptBuilder,
});

const example = {
  role: "You are a careful customer support assistant.",
  task: "Summarize the customer's issue and suggest the next action.",
  context: "The customer cannot access their account after changing their password.",
  constraints:
    "Do not ask for a password. If identity is uncertain, direct them to the secure recovery flow.",
};

function PromptBuilder() {
  const [role, setRole] = useState(example.role);
  const [task, setTask] = useState(example.task);
  const [context, setContext] = useState(example.context);
  const [constraints, setConstraints] = useState(example.constraints);
  const [format, setFormat] = useState("Bulleted steps");
  const [message, setMessage] = useState("");

  const prompt = useMemo(
    () =>
      [
        role.trim() && `ROLE\n${role.trim()}`,
        task.trim() && `TASK\n${task.trim()}`,
        context.trim() && `CONTEXT\n${context.trim()}`,
        constraints.trim() && `REQUIREMENTS\n${constraints.trim()}`,
        `OUTPUT FORMAT\n${format}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
    [role, task, context, constraints, format],
  );
  const wordCount = prompt.trim() ? prompt.trim().split(/\s+/).length : 0;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setMessage("Prompt copied.");
    } catch {
      setMessage("Copy failed. Select the preview text and copy it manually.");
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([prompt], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "prompt.txt";
    link.click();
    URL.revokeObjectURL(url);
    setMessage("Prompt downloaded.");
  };

  return (
    <PublicToolLayout
      title="Prompt Builder"
      category="Writing and productivity"
      description="Turn a rough request into a structured prompt with a role, task, context, requirements, and output format."
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-surface p-6">
          <h2 className="text-lg font-semibold">Compose</h2>
          <p className="mt-1 text-sm text-ink-soft">Edit the example or start with a blank form.</p>
          <div className="mt-6 space-y-5">
            <Field
              label="Role"
              value={role}
              onChange={setRole}
              hint="Who should the assistant act as?"
            />
            <Field label="Task" value={task} onChange={setTask} hint="What should it accomplish?" />
            <Field
              label="Context"
              value={context}
              onChange={setContext}
              hint="What information does it need?"
            />
            <Field
              label="Requirements"
              value={constraints}
              onChange={setConstraints}
              hint="What must it do or avoid?"
            />
            <label className="block text-sm font-medium">
              Output format
              <select
                value={format}
                onChange={(event) => setFormat(event.target.value)}
                className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
              >
                <option>Bulleted steps</option>
                <option>Short paragraph</option>
                <option>Markdown table</option>
                <option>JSON object</option>
                <option>Numbered checklist</option>
              </select>
            </label>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setRole(example.role);
                setTask(example.task);
                setContext(example.context);
                setConstraints(example.constraints);
                setFormat("Bulleted steps");
                setMessage("");
              }}
              className="rounded-full border border-border px-4 py-2 text-sm hover:bg-secondary"
            >
              Load example
            </button>
            <button
              type="button"
              onClick={() => {
                setRole("");
                setTask("");
                setContext("");
                setConstraints("");
                setFormat("Bulleted steps");
                setMessage("");
              }}
              className="rounded-full border border-border px-4 py-2 text-sm hover:bg-secondary"
            >
              Clear fields
            </button>
          </div>
        </section>

        <section className="min-w-0 rounded-2xl border border-border bg-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">Prompt preview</h2>
            <span className="text-xs text-ink-soft">
              {wordCount} words · about {Math.ceil(prompt.length / 4)} tokens
            </span>
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            Token count is a rough estimate; actual model tokenization varies.
          </p>
          <textarea
            aria-label="Prompt preview"
            readOnly
            value={prompt}
            rows={20}
            className="mt-5 w-full rounded-xl border border-border bg-background p-4 font-mono text-xs leading-relaxed outline-none focus:ring-2 focus:ring-ring"
          />
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void copy()}
              className="rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-85"
            >
              Copy prompt
            </button>
            <button
              type="button"
              onClick={download}
              className="rounded-full border border-border px-5 py-2.5 text-sm font-medium hover:bg-secondary"
            >
              Download .txt
            </button>
          </div>
          {message && (
            <p role="status" className="mt-3 text-sm text-ink-soft">
              {message}
            </p>
          )}
        </section>
      </div>
    </PublicToolLayout>
  );
}

function Field({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint: string;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <span className="ml-2 text-xs font-normal text-ink-soft">{hint}</span>
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        className="mt-2 w-full rounded-xl border border-border bg-background p-3 text-sm leading-relaxed outline-none focus:ring-2 focus:ring-ring"
      />
    </label>
  );
}
