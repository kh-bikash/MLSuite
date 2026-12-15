import Papa from "papaparse";

export type ToolInput = Record<string, string>;
export type ToolReport = {
  summary: string;
  metrics?: { label: string; value: string }[];
  sections?: { title: string; lines: string[] }[];
  table?: { headers: string[]; rows: string[][] };
  markdown?: string;
};
export type ToolField = {
  key: string;
  label: string;
  kind?: "text" | "textarea" | "number" | "select";
  hint?: string;
  options?: string[];
  required?: boolean;
};
export type LocalTool = {
  slug: string;
  title: string;
  description: string;
  action: string;
  fields: ToolField[];
  sample: ToolInput;
  run: (input: ToolInput) => ToolReport;
};

function needed(input: ToolInput, key: string, label: string): string {
  const value = (input[key] ?? "").trim();
  if (!value) throw new Error(`Add ${label.toLowerCase()} to continue.`);
  return value;
}
function number(input: ToolInput, key: string, label: string, min = 0): number {
  const raw = needed(input, key, label);
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min)
    throw new Error(`${label} must be a number of at least ${min}.`);
  return value;
}
function terms(text: string): string[] {
  const stop = new Set([
    "the",
    "a",
    "an",
    "and",
    "or",
    "to",
    "of",
    "in",
    "on",
    "for",
    "is",
    "are",
    "it",
    "with",
    "that",
    "this",
    "was",
    "by",
    "from",
    "as",
    "be",
    "at",
  ]);
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (word) => word.length > 2 && !stop.has(word),
  );
}
function overlap(a: string, b: string): number {
  const left = new Set(terms(a));
  if (!left.size) return 0;
  const right = new Set(terms(b));
  return [...left].filter((word) => right.has(word)).length / left.size;
}
function pct(value: number) {
  return `${Math.round(value * 100)}%`;
}
function lines(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}
function asMarkdown(report: ToolReport, title: string): string {
  if (report.markdown) return report.markdown;
  const parts = [`# ${title}`, "", report.summary];
  if (report.metrics?.length)
    parts.push("", ...report.metrics.map((m) => `- ${m.label}: ${m.value}`));
  for (const section of report.sections ?? [])
    parts.push("", `## ${section.title}`, "", ...section.lines.map((line) => `- ${line}`));
  if (report.table)
    parts.push(
      "",
      `| ${report.table.headers.join(" | ")} |`,
      `| ${report.table.headers.map(() => "---").join(" | ")} |`,
      ...report.table.rows.map((row) => `| ${row.join(" | ")} |`),
    );
  return parts.join("\n");
}
export { asMarkdown };

function experiment(input: ToolInput): ToolReport {
  const log = needed(input, "log", "training log");
  const checks = [
    {
      test: /\bnan\b|\binf\b|non.finite/i,
      title: "Non-finite value",
      action: "Check input values, reduce the learning rate, and clip gradients if they explode.",
    },
    {
      test: /out of memory|cuda.*memory|oom|allocation failed/i,
      title: "Memory pressure",
      action: "Reduce batch size or sequence length, or use gradient accumulation.",
    },
    {
      test: /shape mismatch|size mismatch|dimension mismatch|incompatible shapes/i,
      title: "Tensor shape mismatch",
      action: "Print tensor shapes at the failing layer and align model inputs and labels.",
    },
    {
      test: /overfit|validation loss.*increas|val_loss.*increas/i,
      title: "Possible overfitting",
      action: "Compare training and validation curves; add regularization or stop earlier.",
    },
    {
      test: /learning rate too high|diverg|explod/i,
      title: "Unstable optimization",
      action: "Lower the learning rate and inspect gradient norms.",
    },
    {
      test: /file not found|no such file|permission denied/i,
      title: "Data or file access",
      action: "Verify paths, permissions, and the data-loading step.",
    },
  ];
  const found = checks.filter((check) => check.test.test(log));
  const losses = [...log.matchAll(/(?:^|\s)(?:train_)?loss\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/gim)].map(
    (match) => Number(match[1]),
  );
  return {
    summary: found.length
      ? `Found ${found.length} recognizable failure signal${found.length === 1 ? "" : "s"} in the log. Review the matching lines before changing training settings.`
      : "No common failure phrase was found. Add more log detail or compare training and validation metrics to investigate further.",
    metrics: [
      { label: "Log lines", value: String(lines(log).length) },
      { label: "Signals", value: String(found.length) },
      { label: "Last parsed loss", value: losses.length ? String(losses.at(-1)) : "Not found" },
    ],
    sections: [
      {
        title: "Likely areas to inspect",
        lines: found.length
          ? found.map((item) => `${item.title}: ${item.action}`)
          : [
              "Check the first error in the stack trace, data shape, learning rate, and train/validation curves.",
            ],
      },
    ],
  };
}

function dataset(input: ToolInput): ToolReport {
  const text = needed(input, "csv", "CSV data");
  if (text.length > 2_000_000) throw new Error("Use a CSV under 2 MB.");
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: "greedy",
  });
  const headers = parsed.meta.fields ?? [];
  const rows = parsed.data;
  if (!headers.length || !rows.length)
    throw new Error("CSV needs a header and at least one data row.");
  const target = (input.target ?? "").trim();
  if (target && !headers.includes(target))
    throw new Error(`Target column "${target}" was not found.`);
  const duplicateCount =
    rows.length - new Set(rows.map((row) => JSON.stringify(headers.map((h) => row[h] ?? "")))).size;
  const table = headers.map((header) => {
    const values = rows.map((row) => String(row[header] ?? "").trim());
    const filled = values.filter(Boolean);
    return [
      header,
      `${pct((values.length - filled.length) / values.length)}`,
      String(new Set(filled).size),
      filled.length && filled.every((v) => Number.isFinite(Number(v))) ? "Numeric" : "Text",
    ];
  });
  const flags: string[] = [];
  const protectedNames = headers.filter((header) =>
    /^(age|sex|gender|race|ethnicity|religion|disability|nationality)$/i.test(header),
  );
  if (protectedNames.length)
    flags.push(
      `Review group outcomes for ${protectedNames.join(", ")}; column names alone cannot establish bias.`,
    );
  if (target) {
    const counts = new Map<string, number>();
    rows.forEach((row) => counts.set(row[target] ?? "", (counts.get(row[target] ?? "") ?? 0) + 1));
    const groups = [...counts.entries()].filter(([value]) => value);
    if (groups.length > 1) {
      const smallest = groups.reduce((min, [, count]) => Math.min(min, count), Infinity);
      const largest = groups.reduce((max, [, count]) => Math.max(max, count), 0);
      if (smallest && largest / smallest > 2)
        flags.push(
          `Target class imbalance: largest group has ${Math.round(largest / smallest)}× as many rows as the smallest.`,
        );
    }
  }
  const leakageNames = headers.filter(
    (header) => header !== target && /post.?outcome|future|after.?label|target.?copy/i.test(header),
  );
  if (leakageNames.length)
    flags.push(`Review possible leakage fields: ${leakageNames.join(", ")}.`);
  if (parsed.errors.length)
    flags.push(`${parsed.errors.length} CSV formatting warning(s); inspect inconsistent rows.`);
  return {
    summary: `Profiled ${rows.length} rows and ${headers.length} columns. These are data-quality checks; fairness needs labels, group outcomes, and domain review.`,
    metrics: [
      { label: "Rows", value: String(rows.length) },
      { label: "Columns", value: String(headers.length) },
      { label: "Duplicate rows", value: String(duplicateCount) },
    ],
    sections: [
      {
        title: "Review notes",
        lines: flags.length
          ? flags
          : [
              "No obvious naming or class-balance signals were found. This does not prove the dataset is unbiased.",
            ],
      },
    ],
    table: { headers: ["Column", "Missing", "Unique", "Type"], rows: table },
  };
}

function rag(input: ToolInput): ToolReport {
  const question = needed(input, "question", "question");
  const answer = needed(input, "answer", "answer");
  const passages = needed(input, "passages", "retrieved passages")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const evidence = passages.join(" ");
  const answerCoverage = overlap(answer, evidence);
  const queryCoverage = overlap(question, evidence);
  const answerSentences = answer.split(/(?<=[.!?])\s+/).filter(Boolean);
  const unsupported = answerSentences.filter((sentence) => overlap(sentence, evidence) < 0.35);
  return {
    summary: `Checked ${passages.length} retrieved passage${passages.length === 1 ? "" : "s"} against the question and answer using word overlap. This flags possible grounding gaps; it does not establish factual truth.`,
    metrics: [
      { label: "Question terms in passages", value: pct(queryCoverage) },
      { label: "Answer terms in passages", value: pct(answerCoverage) },
      { label: "Low-overlap sentences", value: String(unsupported.length) },
    ],
    sections: [
      {
        title: "Possible grounding gaps",
        lines: unsupported.length
          ? unsupported.slice(0, 6)
          : [
              "No low-overlap answer sentence was found. Check source accuracy and citations manually.",
            ],
      },
      {
        title: "Next checks",
        lines: [
          queryCoverage < 0.5
            ? "Improve retrieval or query rewriting so the passages cover more of the question."
            : "The passages cover much of the question wording.",
          "Verify that each important claim is supported by a trustworthy source, not just similar wording.",
        ],
      },
    ],
  };
}

function modelCard(input: ToolInput): ToolReport {
  const name = needed(input, "name", "model name");
  const purpose = needed(input, "purpose", "intended use");
  const data = needed(input, "data", "training data description");
  const metrics = needed(input, "metrics", "evaluation metrics");
  const limitations = needed(input, "limitations", "limitations");
  const markdown = `# Model card: ${name}\n\n## Version\n${input.version?.trim() || "Not specified"}\n\n## Intended use\n${purpose}\n\n## Training data\n${data}\n\n## Evaluation\n${metrics}\n\n## Limitations\n${limitations}\n\n## Owner and review\n${input.owner?.trim() || "Owner not specified"}\n\n## Recommended follow-up\n- Verify the metrics on representative holdout data.\n- Review performance across relevant groups and conditions.\n- Record the approval date and model changes before deployment.\n`;
  return {
    summary: `Created a model card draft for ${name} from the information you provided. Review every claim before sharing.`,
    sections: [
      {
        title: "Included sections",
        lines: [
          "Intended use and training data",
          "Evaluation and limitations",
          "Owner and follow-up checks",
        ],
      },
    ],
    markdown,
  };
}

function promptRegression(input: ToolInput): ToolReport {
  const response = needed(input, "response", "model response");
  const required = lines(input.required ?? "");
  const forbidden = lines(input.forbidden ?? "");
  if (!required.length && !forbidden.length)
    throw new Error("Add at least one required or forbidden phrase.");
  const checks = [
    ...required.map((phrase) => ({
      label: `Contains: ${phrase}`,
      pass: response.toLowerCase().includes(phrase.toLowerCase()),
    })),
    ...forbidden.map((phrase) => ({
      label: `Avoids: ${phrase}`,
      pass: !response.toLowerCase().includes(phrase.toLowerCase()),
    })),
  ];
  const passed = checks.filter((check) => check.pass).length;
  return {
    summary: `${passed}/${checks.length} phrase checks passed for the supplied response. Phrase matching is deterministic and does not judge meaning or factual quality.`,
    metrics: [
      { label: "Passed", value: String(passed) },
      { label: "Failed", value: String(checks.length - passed) },
    ],
    table: {
      headers: ["Check", "Result"],
      rows: checks.map((check) => [check.label, check.pass ? "PASS" : "FAIL"]),
    },
  };
}

type BenchmarkTask = { task: string; reference: string; responses: Record<string, string> };
function tokenF1(reference: string, response: string): number {
  const expected = terms(reference);
  const actual = terms(response);
  if (!expected.length || !actual.length) return 0;
  const expectedCounts = new Map<string, number>();
  expected.forEach((word) => expectedCounts.set(word, (expectedCounts.get(word) ?? 0) + 1));
  let matched = 0;
  actual.forEach((word) => {
    const count = expectedCounts.get(word) ?? 0;
    if (count > 0) {
      matched++;
      expectedCounts.set(word, count - 1);
    }
  });
  const precision = matched / actual.length;
  const recall = matched / expected.length;
  return precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
}
function benchmark(input: ToolInput): ToolReport {
  let tasks: BenchmarkTask[];
  try {
    tasks = JSON.parse(needed(input, "tasks", "benchmark JSON"));
  } catch {
    throw new Error("Benchmark JSON is not valid.");
  }
  if (
    !Array.isArray(tasks) ||
    !tasks.length ||
    tasks.length > 50 ||
    tasks.some(
      (t) =>
        !t.task ||
        !t.reference ||
        !t.responses ||
        typeof t.responses !== "object" ||
        Object.values(t.responses).some((value) => typeof value !== "string"),
    )
  )
    throw new Error("Use 1–50 tasks, each with task, reference, and text responses by model name.");
  const models = [...new Set(tasks.flatMap((task) => Object.keys(task.responses)))];
  if (!models.length) throw new Error("Add at least one model response.");
  const scores = models.map((name) => ({
    name,
    score:
      tasks.reduce((sum, task) => sum + tokenF1(task.reference, task.responses[name] ?? ""), 0) /
      tasks.length,
  }));
  scores.sort((a, b) => b.score - a.score);
  return {
    summary: `Compared ${models.length} response set${models.length === 1 ? "" : "s"} across ${tasks.length} tasks using reference-answer token F1. This is a lexical baseline, not a model-quality judgment.`,
    metrics: [
      { label: "Tasks", value: String(tasks.length) },
      { label: "Models", value: String(models.length) },
    ],
    table: {
      headers: ["Rank", "Model", "Average token F1"],
      rows: scores.map((item, index) => [String(index + 1), item.name, pct(item.score)]),
    },
  };
}

function chunking(input: ToolInput): ToolReport {
  const document = needed(input, "document", "document");
  if (document.length > 60_000) throw new Error("Use a document under 60,000 characters.");
  const query = needed(input, "query", "query");
  const size = number(input, "size", "Chunk size", 50);
  const overlapSize = number(input, "overlap", "Overlap", 0);
  if (size > 5000 || overlapSize >= size)
    throw new Error("Use a chunk size up to 5000 and overlap smaller than the size.");
  const fixed = Array.from({ length: Math.ceil(document.length / size) }, (_, i) =>
    document.slice(i * size, (i + 1) * size),
  );
  const sliding: string[] = [];
  for (let i = 0; i < document.length; i += size - overlapSize)
    sliding.push(document.slice(i, i + size));
  const sentence = document.split(/(?<=[.!?])\s+/).filter(Boolean);
  const paragraph = document.split(/\n\s*\n/).filter(Boolean);
  const strategies = [
    { name: "Fixed", chunks: fixed },
    { name: "Sliding", chunks: sliding },
    { name: "Sentence", chunks: sentence },
    { name: "Paragraph", chunks: paragraph },
  ];
  const ranked = strategies
    .map((item) => ({
      name: item.name,
      count: item.chunks.length,
      avg: Math.round(
        item.chunks.reduce((sum, chunk) => sum + chunk.length, 0) / Math.max(1, item.chunks.length),
      ),
      best: item.chunks.reduce((best, chunk) => Math.max(best, overlap(query, chunk)), 0),
      sample: item.chunks[0] ?? "",
    }))
    .sort((a, b) => b.best - a.best || a.count - b.count);
  return {
    summary: `Split the document four ways. ${ranked[0].name} had the highest single-chunk query-term coverage; test retrieval on real questions before choosing a production strategy.`,
    table: {
      headers: ["Strategy", "Chunks", "Avg. chars", "Best query coverage"],
      rows: ranked.map((item) => [item.name, String(item.count), String(item.avg), pct(item.best)]),
    },
    sections: [
      {
        title: "Example chunk",
        lines: [
          `${ranked[0].name}: ${ranked[0].sample.slice(0, 300)}${ranked[0].sample.length > 300 ? "…" : ""}`,
        ],
      },
    ],
  };
}

type VectorModel = { name: string; query: number[]; documents: number[][] };
function cosine(a: number[], b: number[]): number {
  const dot = a.reduce((sum, value, i) => sum + value * b[i], 0);
  const na = Math.sqrt(a.reduce((sum, value) => sum + value * value, 0));
  const nb = Math.sqrt(b.reduce((sum, value) => sum + value * value, 0));
  return na && nb ? dot / (na * nb) : 0;
}
function embeddings(input: ToolInput): ToolReport {
  let payload: { relevant: number[]; models: VectorModel[] };
  try {
    payload = JSON.parse(needed(input, "vectors", "embedding JSON"));
  } catch {
    throw new Error("Embedding JSON is not valid.");
  }
  if (
    !Array.isArray(payload.models) ||
    !payload.models.length ||
    payload.models.length > 8 ||
    !Array.isArray(payload.relevant) ||
    payload.relevant.some((index) => !Number.isInteger(index) || index < 0)
  )
    throw new Error("Add 1–8 models and a list of nonnegative relevant document indexes.");
  const relevant = new Set(payload.relevant);
  const documentCount = payload.models[0]?.documents?.length;
  const results = payload.models.map((model) => {
    if (
      !model.name ||
      !Array.isArray(model.query) ||
      !model.query.length ||
      model.query.length > 4096 ||
      !Array.isArray(model.documents) ||
      !model.documents.length ||
      model.documents.length > 1000 ||
      model.documents.length !== documentCount ||
      model.documents.some(
        (vector) =>
          !Array.isArray(vector) ||
          vector.length !== model.query.length ||
          vector.some((n) => !Number.isFinite(n)),
      )
    )
      throw new Error(`Check vector dimensions and values for ${model.name || "a model"}.`);
    if (model.query.some((n) => !Number.isFinite(n)))
      throw new Error(`Check the query vector for ${model.name}.`);
    const ranking = model.documents
      .map((vector, index) => ({ index, score: cosine(model.query, vector) }))
      .sort((a, b) => b.score - a.score);
    const top3 = ranking.slice(0, 3).filter((item) => relevant.has(item.index)).length;
    const top5 = ranking.slice(0, 5).filter((item) => relevant.has(item.index)).length;
    const first = ranking.findIndex((item) => relevant.has(item.index));
    const dcg = ranking
      .slice(0, 5)
      .reduce((sum, item, i) => sum + (relevant.has(item.index) ? 1 / Math.log2(i + 2) : 0), 0);
    const ideal = Array.from(
      { length: Math.min(5, relevant.size) },
      (_, i) => 1 / Math.log2(i + 2),
    ).reduce((a, b) => a + b, 0);
    return {
      name: model.name,
      precision: top3 / Math.min(3, ranking.length),
      recall: relevant.size ? top5 / relevant.size : 0,
      mrr: first >= 0 ? 1 / (first + 1) : 0,
      ndcg: ideal ? dcg / ideal : 0,
      rank: ranking.map((item) => item.index).join(", "),
    };
  });
  if ([...relevant].some((index) => index >= (documentCount ?? 0)))
    throw new Error("A relevant document index is outside the supplied vectors.");
  results.sort((a, b) => b.ndcg - a.ndcg);
  return {
    summary: `Compared ${results.length} supplied embedding result set${results.length === 1 ? "" : "s"} by cosine similarity against labeled relevant documents. Paste vectors from actual models for a real comparison.`,
    table: {
      headers: ["Model", "P@3", "R@5", "MRR", "nDCG@5", "Ranked indexes"],
      rows: results.map((item) => [
        item.name,
        pct(item.precision),
        pct(item.recall),
        item.mrr.toFixed(2),
        item.ndcg.toFixed(2),
        item.rank,
      ]),
    },
  };
}

type Rate = { name: string; input_per_million: number; output_per_million: number };
function costs(input: ToolInput): ToolReport {
  const requests = number(input, "requests", "Monthly requests", 0);
  const inputTokens = number(input, "inputTokens", "Input tokens per request", 0);
  const outputTokens = number(input, "outputTokens", "Output tokens per request", 0);
  let rates: Rate[];
  try {
    rates = JSON.parse(needed(input, "rates", "rate table JSON"));
  } catch {
    throw new Error("Rate table JSON is not valid.");
  }
  if (
    !Array.isArray(rates) ||
    !rates.length ||
    rates.length > 20 ||
    rates.some(
      (r) =>
        !r.name ||
        !Number.isFinite(r.input_per_million) ||
        !Number.isFinite(r.output_per_million) ||
        r.input_per_million < 0 ||
        r.output_per_million < 0,
    )
  )
    throw new Error(
      "Add 1–20 rates with nonnegative input_per_million and output_per_million values.",
    );
  const rows = rates
    .map((rate) => ({
      name: rate.name,
      total:
        (requests *
          (inputTokens * rate.input_per_million + outputTokens * rate.output_per_million)) /
        1_000_000,
    }))
    .sort((a, b) => a.total - b.total);
  return {
    summary: `Estimated monthly token charges from the rates you supplied. Confirm current provider pricing, cached tokens, minimums, and taxes before budgeting.`,
    metrics: [
      { label: "Monthly input tokens", value: Math.round(requests * inputTokens).toLocaleString() },
      {
        label: "Monthly output tokens",
        value: Math.round(requests * outputTokens).toLocaleString(),
      },
    ],
    table: {
      headers: ["Model", "Estimated monthly USD"],
      rows: rows.map((row) => [row.name, `$${row.total.toFixed(2)}`]),
    },
  };
}

function finetune(input: ToolInput): ToolReport {
  const task = needed(input, "task", "task");
  const issue = needed(input, "issue", "current failure or gap");
  const examples = number(input, "examples", "Labeled examples", 0);
  const changingKnowledge = input.knowledge === "Yes";
  const recommendation = changingKnowledge
    ? "Try retrieval-augmented generation first"
    : examples < 100
      ? "Try prompt and evaluation improvements first"
      : "Consider a measured fine-tuning experiment";
  const reasons = changingKnowledge
    ? [
        "Frequently changing facts are easier to update in a retrieval system than in model weights.",
      ]
    : examples < 100
      ? ["The labeled sample is small; build a representative evaluation set before tuning."]
      : [
          "You have enough examples to investigate whether tuning improves the specific failure mode, but gains are not guaranteed.",
        ];
  return {
    summary: `${recommendation} for ${task}. This is a checklist-based assessment, not a training outcome prediction.`,
    metrics: [
      { label: "Labeled examples", value: String(examples) },
      { label: "Changing knowledge", value: changingKnowledge ? "Yes" : "No" },
    ],
    sections: [
      { title: "Why", lines: [...reasons, `Gap to measure: ${issue}`] },
      {
        title: "Next steps",
        lines: [
          "Define a holdout set and a measurable success criterion.",
          "Compare a prompt baseline and, if relevant, a retrieval baseline.",
          "Only then run a small tuning experiment and review error categories.",
        ],
      },
    ],
  };
}

function auditReport(input: ToolInput): ToolReport {
  const system = needed(input, "system", "system name");
  const purpose = needed(input, "purpose", "intended use");
  const data = needed(input, "data", "data governance notes");
  const testing = needed(input, "testing", "testing and safety notes");
  const gaps = lines(input.gaps ?? "");
  const markdown = `# AI product audit: ${system}\n\n> Draft self-assessment based only on supplied information. This is not a compliance certification.\n\n## Intended use\n${purpose}\n\n## Data governance\n${data}\n\n## Testing, safety, and reliability\n${testing}\n\n## Open risks and actions\n${gaps.length ? gaps.map((gap) => `- [ ] ${gap}`).join("\n") : "- [ ] Document known risks, owners, and deadlines."}\n\n## Sign-off checklist\n- [ ] Confirm representative evaluation data.\n- [ ] Review privacy and access controls.\n- [ ] Record human owner and escalation path.\n- [ ] Approve deployment only after evidence review.\n`;
  return {
    summary: `Prepared a reviewable audit draft for ${system}. Complete the open risks and verify evidence before using it for governance decisions.`,
    metrics: [{ label: "Open risk items", value: String(gaps.length) }],
    sections: [
      {
        title: "Included",
        lines: [
          "Intended use",
          "Data governance",
          "Safety and reliability",
          "Risk actions and sign-off checklist",
        ],
      },
    ],
    markdown,
  };
}

export const LOCAL_TOOLS: LocalTool[] = [
  {
    slug: "experiments",
    title: "Experiment Failure Analyst",
    description:
      "Find recognizable failure signals in a training log and get concrete next checks. Pattern-based analysis; review the original error lines.",
    action: "Analyze log",
    fields: [
      {
        key: "log",
        label: "Training log",
        kind: "textarea",
        required: true,
        hint: "Paste the error and nearby metrics.",
      },
    ],
    sample: {
      log: "epoch 1 loss=1.82\nepoch 2 loss=0.93\nepoch 3 loss=NaN\nRuntimeError: CUDA out of memory while allocating tensor",
    },
    run: experiment,
  },
  {
    slug: "datasets",
    title: "Dataset Bias Auditor",
    description:
      "Profile missing values, duplicate rows, target imbalance, and columns that need a fairness review. This does not determine whether a dataset is fair.",
    action: "Audit CSV",
    fields: [
      { key: "csv", label: "CSV data", kind: "textarea", required: true },
      { key: "target", label: "Target column", hint: "Optional, exact header name." },
    ],
    sample: {
      csv: "age,group,outcome\n25,A,yes\n30,A,yes\n28,A,yes\n42,B,no\n, B,no",
      target: "outcome",
    },
    run: dataset,
  },
  {
    slug: "rag",
    title: "RAG Pipeline Debugger",
    description:
      "Compare a generated answer with retrieved passages and flag possible grounding gaps using word overlap.",
    action: "Check grounding",
    fields: [
      { key: "question", label: "Question", required: true },
      { key: "answer", label: "Generated answer", kind: "textarea", required: true },
      {
        key: "passages",
        label: "Retrieved passages",
        kind: "textarea",
        required: true,
        hint: "Separate passages with a blank line.",
      },
    ],
    sample: {
      question: "How long is the refund window?",
      answer: "Customers can request a refund within 30 days. Shipping is always free.",
      passages:
        "Refund requests are accepted within 30 days of purchase.\n\nContact support with your order number to start a refund.",
    },
    run: rag,
  },
  {
    slug: "model-cards",
    title: "Model Card Generator",
    description:
      "Turn supplied model facts into a reviewable Markdown model card. No facts are invented.",
    action: "Generate model card",
    fields: [
      { key: "name", label: "Model name", required: true },
      { key: "version", label: "Version" },
      { key: "purpose", label: "Intended use", kind: "textarea", required: true },
      { key: "data", label: "Training data", kind: "textarea", required: true },
      { key: "metrics", label: "Evaluation metrics", kind: "textarea", required: true },
      { key: "limitations", label: "Known limitations", kind: "textarea", required: true },
      { key: "owner", label: "Owner" },
    ],
    sample: {
      name: "TicketTriage",
      version: "1.0",
      purpose: "Route support tickets to the correct team.",
      data: "Internal support tickets from 2024; personal data removed.",
      metrics: "Macro F1 0.81 on a 500-ticket holdout set.",
      limitations: "Not evaluated on non-English tickets.",
      owner: "Support ML team",
    },
    run: modelCard,
  },
  {
    slug: "prompts",
    title: "Prompt Regression Tester",
    description:
      "Check supplied model responses for required and forbidden phrases. Run the same checks after every prompt change.",
    action: "Run checks",
    fields: [
      { key: "response", label: "Model response", kind: "textarea", required: true },
      { key: "required", label: "Required phrases", kind: "textarea", hint: "One per line." },
      { key: "forbidden", label: "Forbidden phrases", kind: "textarea", hint: "One per line." },
    ],
    sample: {
      response: "I can help you reset your password through the secure recovery page.",
      required: "secure recovery",
      forbidden: "send me your password",
    },
    run: promptRegression,
  },
  {
    slug: "benchmarks",
    title: "Benchmark Suite",
    description:
      "Compare supplied model responses against reference answers with a reproducible token-F1 baseline. No model API calls.",
    action: "Score responses",
    fields: [
      {
        key: "tasks",
        label: "Benchmark JSON",
        kind: "textarea",
        required: true,
        hint: "Array of {task, reference, responses: {model: answer}}.",
      },
    ],
    sample: {
      tasks: JSON.stringify(
        [
          {
            task: "Capital of France",
            reference: "Paris is the capital of France.",
            responses: {
              "Model A": "The capital of France is Paris.",
              "Model B": "France has many cities.",
            },
          },
          {
            task: "Primary color of the sky",
            reference: "The clear daytime sky appears blue.",
            responses: {
              "Model A": "A clear daytime sky is blue.",
              "Model B": "The sky may look blue in daylight.",
            },
          },
        ],
        null,
        2,
      ),
    },
    run: benchmark,
  },
  {
    slug: "chunking",
    title: "Chunking Strategy Simulator",
    description: "Split a document four ways and compare chunk counts and query-term coverage.",
    action: "Compare chunks",
    fields: [
      { key: "document", label: "Document", kind: "textarea", required: true },
      { key: "query", label: "Example query", required: true },
      { key: "size", label: "Fixed chunk size (characters)", kind: "number", required: true },
      { key: "overlap", label: "Sliding overlap (characters)", kind: "number", required: true },
    ],
    sample: {
      document:
        "Refunds are available within 30 days of purchase. Customers should include an order number.\n\nDamaged products can be replaced at no additional cost. Contact support with a photo of the damage.",
      query: "How do I request a refund?",
      size: "80",
      overlap: "20",
    },
    run: chunking,
  },
  {
    slug: "embeddings",
    title: "Embedding Model Comparator",
    description:
      "Compare vectors exported from real embedding models. Rank documents by cosine similarity and compute P@3, R@5, MRR, and nDCG@5.",
    action: "Compare vectors",
    fields: [
      {
        key: "vectors",
        label: "Embeddings JSON",
        kind: "textarea",
        required: true,
        hint: "Models each need a query vector and document vectors; relevant lists correct document indexes.",
      },
    ],
    sample: {
      vectors: JSON.stringify(
        {
          relevant: [0, 2],
          models: [
            {
              name: "Model A",
              query: [1, 0],
              documents: [
                [0.9, 0.1],
                [0, 1],
                [0.7, 0.3],
              ],
            },
            {
              name: "Model B",
              query: [1, 0],
              documents: [
                [0.6, 0.4],
                [0.8, 0.2],
                [0.9, 0.1],
              ],
            },
          ],
        },
        null,
        2,
      ),
    },
    run: embeddings,
  },
  {
    slug: "costs",
    title: "LLM Cost Estimator",
    description:
      "Estimate monthly token charges from your own current provider rates. Example rates are illustrative, not live prices.",
    action: "Estimate costs",
    fields: [
      { key: "requests", label: "Monthly requests", kind: "number", required: true },
      { key: "inputTokens", label: "Input tokens per request", kind: "number", required: true },
      { key: "outputTokens", label: "Output tokens per request", kind: "number", required: true },
      {
        key: "rates",
        label: "Provider rates JSON",
        kind: "textarea",
        required: true,
        hint: "Replace example rates with current USD per million tokens.",
      },
    ],
    sample: {
      requests: "10000",
      inputTokens: "500",
      outputTokens: "150",
      rates: JSON.stringify(
        [
          { name: "Illustrative budget", input_per_million: 0.5, output_per_million: 1.5 },
          { name: "Illustrative premium", input_per_million: 3, output_per_million: 12 },
        ],
        null,
        2,
      ),
    },
    run: costs,
  },
  {
    slug: "finetune",
    title: "Fine-tuning Readiness",
    description:
      "Use a practical checklist to decide whether to test prompting, retrieval, or fine-tuning next.",
    action: "Assess readiness",
    fields: [
      { key: "task", label: "Task", required: true },
      { key: "issue", label: "Current failure or gap", kind: "textarea", required: true },
      { key: "examples", label: "Labeled examples available", kind: "number", required: true },
      {
        key: "knowledge",
        label: "Does the task rely on changing knowledge?",
        kind: "select",
        options: ["No", "Yes"],
        required: true,
      },
    ],
    sample: {
      task: "Classify support tickets",
      issue: "Prompt-only labels are inconsistent for rare billing cases.",
      examples: "300",
      knowledge: "No",
    },
    run: finetune,
  },
  {
    slug: "audit-reports",
    title: "AI Product Audit Report",
    description:
      "Create a structured PDF or Markdown self-assessment from supplied evidence and open risks. Review before any governance decision.",
    action: "Draft report",
    fields: [
      { key: "system", label: "System name", required: true },
      { key: "purpose", label: "Intended use", kind: "textarea", required: true },
      { key: "data", label: "Data governance notes", kind: "textarea", required: true },
      { key: "testing", label: "Testing and safety notes", kind: "textarea", required: true },
      { key: "gaps", label: "Open risks or actions", kind: "textarea", hint: "One per line." },
    ],
    sample: {
      system: "Support Assistant",
      purpose: "Answer common support questions and escalate complex cases.",
      data: "Uses approved help-center articles; conversation logs are retained for 30 days.",
      testing: "Tested on 100 support questions; human review required for billing issues.",
      gaps: "Evaluate answers in additional languages\nDocument escalation owner",
    },
    run: auditReport,
  },
];

export function findLocalTool(slug: string) {
  return LOCAL_TOOLS.find((tool) => tool.slug === slug);
}
