import Papa from "papaparse";

export type ToolInput = Record<string, string>;
export type ToolReport = {
  summary: string;
  metrics?: { label: string; value: string }[];
  sections?: { title: string; lines: string[] }[];
  table?: { headers: string[]; rows: string[][] };
  markdown?: string;
  transfer?: ToolInput;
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
  if (log.length > 5_000_000) throw new Error("Use a log under 5 MB.");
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
  const evidence = lines(log).flatMap((line, index) =>
    checks
      .filter((check) => check.test.test(line))
      .map((check) => `Line ${index + 1} · ${check.title}: ${line.slice(0, 220)}`),
  );
  const losses = [...log.matchAll(/(?:^|\s)(?:train_)?loss\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/gim)].map(
    (match) => Number(match[1]),
  );
  const train: number[] = [];
  const validation: number[] = [];
  for (const line of log.split(/\r?\n/)) {
    const val = line.match(
      /\b(?:val_loss|validation[_ ]loss)\s*[:=]\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i,
    );
    const tr = line.match(
      /\b(?:train_loss|training[_ ]loss|(?<!val_)loss)\s*[:=]\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i,
    );
    if (val && tr) {
      validation.push(Number(val[1]));
      train.push(Number(tr[1]));
    }
  }
  const trend: string[] = [];
  if (train.length >= 3) {
    const last = train.length - 1;
    if (train[last] < train[last - 2] && validation[last] > validation[last - 2])
      trend.push(
        `Validation loss rose from ${validation[last - 2]} to ${validation[last]} while training loss fell from ${train[last - 2]} to ${train[last]}. This pattern warrants an overfitting check.`,
      );
    if (validation[last] > validation[0] * 1.2)
      trend.push(
        `Validation loss is ${pct(validation[last] / validation[0] - 1)} above its first recorded value. Inspect the learning rate, data distribution, and checkpoint selection.`,
      );
    const best = Math.min(...validation);
    if (validation[last] > best)
      trend.push(
        `Best recorded validation loss was ${best}; latest is ${validation[last]}. Consider the best checkpoint rather than the final one.`,
      );
  }
  return {
    summary: `Reviewed ${lines(log).length} log lines, ${found.length} known error patterns, and ${train.length} paired training/validation loss points. Findings below cite the supplied log; this is triage, not a proven root cause.`,
    metrics: [
      { label: "Log lines", value: String(lines(log).length) },
      { label: "Signals", value: String(found.length) },
      { label: "Last parsed loss", value: losses.length ? String(losses.at(-1)) : "Not found" },
      { label: "Paired loss points", value: String(train.length) },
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
      {
        title: "Evidence from log",
        lines: evidence.length ? evidence.slice(0, 30) : ["No matching error lines."],
      },
      {
        title: "Loss trends",
        lines: trend.length
          ? trend
          : [
              "No clear paired loss trend. Include train_loss and val_loss on the same lines to assess overfitting.",
            ],
      },
    ],
  };
}

function dataset(input: ToolInput): ToolReport {
  const text = needed(input, "csv", "CSV data");
  if (text.length > 5_000_000) throw new Error("Use a CSV under 5 MB.");
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: "greedy",
  });
  const headers = parsed.meta.fields ?? [];
  const rows = parsed.data;
  if (!headers.length || !rows.length)
    throw new Error("CSV needs a header and at least one data row.");
  const target = (input.target ?? "").trim();
  const group = (input.group ?? "").trim();
  const positive = (input.positive ?? "").trim();
  const truth = (input.truth ?? "").trim();
  const split = (input.split ?? "").trim();
  if (target && !headers.includes(target))
    throw new Error(`Target column "${target}" was not found.`);
  for (const [label, value] of [
    ["Group", group],
    ["Ground truth", truth],
    ["Split", split],
  ])
    if (value && !headers.includes(value))
      throw new Error(`${label} column "${value}" was not found.`);
  if (group && (!target || !positive))
    throw new Error("Choose a target column and positive outcome value to compare groups.");
  if (truth && (!target || !positive || !group))
    throw new Error("Ground truth comparison also needs a group, target, and positive outcome.");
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
  const groupRows: string[][] = [];
  if (group) {
    const byGroup = new Map<string, Record<string, string>[]>();
    for (const row of rows) {
      const label = String(row[group] ?? "").trim() || "(missing)";
      const members = byGroup.get(label) ?? [];
      members.push(row);
      byGroup.set(label, members);
    }
    const rates = [...byGroup.entries()].map(([label, members]) => {
      const positiveCount = members.filter(
        (row) => String(row[target] ?? "").trim() === positive,
      ).length;
      const known = members.filter((row) => String(row[target] ?? "").trim()).length;
      const rate = known ? positiveCount / known : 0;
      const actualPositive = truth
        ? members.filter((row) => String(row[truth] ?? "").trim() === positive)
        : [];
      const actualNegative = truth
        ? members.filter(
            (row) =>
              String(row[truth] ?? "").trim() && String(row[truth] ?? "").trim() !== positive,
          )
        : [];
      const tpr = actualPositive.length
        ? actualPositive.filter((row) => String(row[target] ?? "").trim() === positive).length /
          actualPositive.length
        : null;
      const fpr = actualNegative.length
        ? actualNegative.filter((row) => String(row[target] ?? "").trim() === positive).length /
          actualNegative.length
        : null;
      return { label, count: members.length, known, rate, tpr, fpr };
    });
    const maxRate = Math.max(...rates.map((item) => item.rate));
    for (const item of rates)
      groupRows.push([
        item.label,
        String(item.count),
        String(item.known),
        pct(item.rate),
        maxRate ? (item.rate / maxRate).toFixed(2) : "N/A",
        item.tpr === null ? "N/A" : pct(item.tpr),
        item.fpr === null ? "N/A" : pct(item.fpr),
      ]);
    if (rates.some((item) => item.count < 30))
      flags.push("At least one group has fewer than 30 rows; rates may be unstable.");
    if (maxRate && rates.some((item) => item.rate / maxRate < 0.8))
      flags.push(
        "At least one observed group selection-rate ratio is below 0.80. Investigate context and uncertainty; this threshold alone is not a fairness verdict.",
      );
  }
  if (split) {
    const seen = new Map<string, Set<string>>();
    for (const row of rows) {
      const key = JSON.stringify(
        headers.filter((header) => header !== split).map((header) => row[header] ?? ""),
      );
      const fold = String(row[split] ?? "").trim();
      seen.set(key, new Set([...(seen.get(key) ?? []), fold]));
    }
    const acrossSplits = [...seen.values()].filter((folds) => folds.size > 1).length;
    if (acrossSplits)
      flags.push(
        `${acrossSplits} identical record(s) occur across different split values; review train/test leakage.`,
      );
  }
  if (target) {
    const copied = headers.filter(
      (header) => header !== target && rows.every((row) => row[header] === row[target]),
    );
    if (copied.length)
      flags.push(
        `Columns exactly copy the target: ${copied.join(", ")}. Remove them from predictors.`,
      );
  }
  return {
    summary: `Profiled ${rows.length} rows and ${headers.length} columns${group ? `, including observed outcome rates by ${group}. Group rates describe this sample; they do not establish causality or legal fairness.` : ". Add a group, outcome column, and positive value to compare observed rates."}`,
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
      {
        title: "Column profile",
        lines: table.map((row) => `${row[0]}: ${row[1]} missing, ${row[2]} unique, ${row[3]}`),
      },
    ],
    table: group
      ? {
          headers: ["Group", "Rows", "Known outcomes", "Positive rate", "Rate ratio", "TPR", "FPR"],
          rows: groupRows,
        }
      : { headers: ["Column", "Missing", "Unique", "Type"], rows: table },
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
  const assessed = answerSentences.map((sentence) => {
    const ranked = passages
      .map((passage, index) => ({ index, score: overlap(sentence, passage), passage }))
      .sort((a, b) => b.score - a.score);
    const best = ranked[0];
    const numbers = sentence.match(/\b\d+(?:\.\d+)?%?\b/g) ?? [];
    const missingNumbers = numbers.filter((value) => !evidence.includes(value));
    const weak = !best || best.score < 0.35 || missingNumbers.length > 0;
    return { sentence, best, missingNumbers, weak };
  });
  const unsupported = assessed.filter((item) => item.weak);
  return {
    summary: `Compared ${answerSentences.length} answer sentence${answerSentences.length === 1 ? "" : "s"} with ${passages.length} retrieved passage${passages.length === 1 ? "" : "s"}. The table identifies the closest supplied passage and number mismatches; overlap cannot establish factual truth.`,
    metrics: [
      { label: "Question terms in passages", value: pct(queryCoverage) },
      { label: "Answer terms in passages", value: pct(answerCoverage) },
      { label: "Sentences to review", value: String(unsupported.length) },
    ],
    sections: [
      {
        title: "Possible grounding gaps",
        lines: unsupported.length
          ? unsupported
              .slice(0, 10)
              .map(
                (item) =>
                  `${item.sentence}${item.missingNumbers.length ? ` · Numbers absent from evidence: ${item.missingNumbers.join(", ")}` : ""}`,
              )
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
    table: {
      headers: ["Answer sentence", "Closest passage", "Term overlap", "Review"],
      rows: assessed.map((item) => [
        item.sentence,
        item.best ? `P${item.best.index + 1}: ${item.best.passage.slice(0, 180)}` : "None",
        item.best ? pct(item.best.score) : "0%",
        item.weak ? "Check evidence" : "Text overlaps",
      ]),
    },
  };
}

function modelCard(input: ToolInput): ToolReport {
  const name = needed(input, "name", "model name");
  const purpose = needed(input, "purpose", "intended use");
  const data = needed(input, "data", "training data description");
  const metrics = needed(input, "metrics", "evaluation metrics");
  const limitations = needed(input, "limitations", "limitations");
  const optional: [string, string][] = [
    ["Version", "version"],
    ["Evaluation dataset and sample size", "evaluationData"],
    ["Performance across groups or conditions", "groups"],
    ["Data source and rights", "rights"],
    ["Out-of-scope uses", "outOfScope"],
    ["Monitoring and retraining plan", "monitoring"],
    ["Owner", "owner"],
    ["Review or approval date", "approval"],
  ];
  const missing = optional.filter(([, key]) => !(input[key] ?? "").trim()).map(([label]) => label);
  const markdown = `# Model card: ${name}\n\n> Draft based only on supplied facts. Missing information is identified below; this document is not a compliance certification.\n\n## Version\n${input.version?.trim() || "Not supplied"}\n\n## Intended use\n${purpose}\n\n## Out-of-scope uses\n${input.outOfScope?.trim() || "Not supplied"}\n\n## Training data\n${data}\n\n## Data source and rights\n${input.rights?.trim() || "Not supplied"}\n\n## Evaluation dataset and sample size\n${input.evaluationData?.trim() || "Not supplied"}\n\n## Evaluation results\n${metrics}\n\n## Performance across groups or conditions\n${input.groups?.trim() || "Not supplied"}\n\n## Known limitations\n${limitations}\n\n## Monitoring and retraining\n${input.monitoring?.trim() || "Not supplied"}\n\n## Owner\n${input.owner?.trim() || "Not supplied"}\n\n## Review or approval date\n${input.approval?.trim() || "Not supplied"}\n\n## Information still needed\n${missing.length ? missing.map((item) => `- [ ] ${item}`).join("\n") : "All template fields supplied; verify evidence and approvals before release."}\n`;
  return {
    summary: `Created a model card draft for ${name} from the information you provided. Review every claim before sharing.`,
    metrics: [
      {
        label: "Template fields supplied",
        value: `${optional.length - missing.length + 5}/${optional.length + 5}`,
      },
    ],
    sections: [
      {
        title: "Information still needed",
        lines: missing.length
          ? missing
          : ["All template fields supplied. Verify supporting evidence and approvals."],
      },
    ],
    markdown,
  };
}

function promptRegression(input: ToolInput): ToolReport {
  type Case = {
    id: string;
    model?: string;
    response: string;
    required?: string[];
    forbidden?: string[];
  };
  let cases: Case[];
  if ((input.cases ?? "").trim()) {
    try {
      const raw = input.cases.trim();
      cases = raw.startsWith("[") ? JSON.parse(raw) : lines(raw).map((line) => JSON.parse(line));
    } catch {
      throw new Error("Cases must be a JSON array or JSONL with one object per line.");
    }
  } else {
    cases = [{ id: "Single response", response: needed(input, "response", "model response") }];
  }
  if (
    !Array.isArray(cases) ||
    !cases.length ||
    cases.length > 500 ||
    cases.some(
      (item) =>
        !item ||
        !item.id ||
        typeof item.response !== "string" ||
        (item.required && !Array.isArray(item.required)) ||
        (item.forbidden && !Array.isArray(item.forbidden)),
    )
  )
    throw new Error(
      "Use 1–500 cases with id, response, and optional required/forbidden string arrays.",
    );
  const globalRequired = lines(input.required ?? "");
  const globalForbidden = lines(input.forbidden ?? "");
  const rows = cases.map((item) => {
    const required = [...globalRequired, ...(item.required ?? [])];
    const forbidden = [...globalForbidden, ...(item.forbidden ?? [])];
    if (![...required, ...forbidden].every((phrase) => typeof phrase === "string" && phrase.trim()))
      throw new Error(`Invalid assertion in case ${item.id}.`);
    const failed = [
      ...required
        .filter((phrase) => !item.response.toLowerCase().includes(phrase.toLowerCase()))
        .map((phrase) => `Missing: ${phrase}`),
      ...forbidden
        .filter((phrase) => item.response.toLowerCase().includes(phrase.toLowerCase()))
        .map((phrase) => `Forbidden: ${phrase}`),
    ];
    return {
      id: item.id,
      model: item.model ?? "Unspecified",
      checks: required.length + forbidden.length,
      failed,
    };
  });
  if (rows.every((row) => row.checks === 0))
    throw new Error("Add required or forbidden phrases, globally or per case.");
  const total = rows.reduce((sum, row) => sum + row.checks, 0);
  const failed = rows.reduce((sum, row) => sum + row.failed.length, 0);
  return {
    summary: `${total - failed}/${total} deterministic assertions passed across ${cases.length} supplied response${cases.length === 1 ? "" : "s"}. These checks test strings, not meaning or factual quality.`,
    metrics: [
      { label: "Passed", value: String(total - failed) },
      { label: "Failed", value: String(failed) },
      { label: "Cases", value: String(cases.length) },
    ],
    table: {
      headers: ["Case", "Model", "Result", "Failed assertions"],
      rows: rows.map((row) => [
        row.id,
        row.model,
        `${row.checks - row.failed.length}/${row.checks}`,
        row.failed.join("; ") || "None",
      ]),
    },
  };
}

type BenchmarkTask = {
  task: string;
  reference?: string;
  evaluator?: "token-f1" | "exact" | "contains";
  responses: Record<string, string>;
};
function normalizeAnswer(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}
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
  if ((input.tasks ?? "").length > 5_000_000) throw new Error("Use benchmark JSON under 5 MB.");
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
        !t ||
        typeof t.task !== "string" ||
        !t.task.trim() ||
        typeof t.reference !== "string" ||
        !t.reference.trim() ||
        !t.responses ||
        typeof t.responses !== "object" ||
        Array.isArray(t.responses) ||
        ![undefined, "token-f1", "exact", "contains"].includes(t.evaluator) ||
        Object.values(t.responses).some((value) => typeof value !== "string"),
    )
  )
    throw new Error("Use 1–50 tasks, each with task, reference, and text responses by model name.");
  const models = [...new Set(tasks.flatMap((task) => Object.keys(task.responses)))];
  if (!models.length) throw new Error("Add at least one model response.");
  const evaluate = (task: BenchmarkTask, response: string) => {
    if (!response.trim()) return 0;
    const expected = normalizeAnswer(task.reference ?? "");
    const actual = normalizeAnswer(response);
    if (task.evaluator === "exact") return actual === expected ? 1 : 0;
    if (task.evaluator === "contains") return actual.includes(expected) ? 1 : 0;
    return tokenF1(task.reference ?? "", response);
  };
  const scores = models.map((name) => {
    const taskScores = tasks.map((task) => evaluate(task, task.responses[name] ?? ""));
    const completed = tasks.filter((task) => (task.responses[name] ?? "").trim()).length;
    return {
      name,
      completed,
      score: taskScores.reduce((sum, score) => sum + score, 0) / tasks.length,
      failed: tasks
        .map((task, index) => ({ task: task.task, score: taskScores[index] }))
        .filter((item) => item.score < 0.5),
    };
  });
  scores.sort((a, b) => b.score - a.score);
  return {
    summary: `Scored ${models.length} real response set${models.length === 1 ? "" : "s"} across ${tasks.length} tasks using each task's exact, contains, or token-F1 evaluator. Missing responses score zero. The result is only as reliable as the references and evaluator choices.`,
    metrics: [
      { label: "Tasks", value: String(tasks.length) },
      { label: "Models", value: String(models.length) },
    ],
    table: {
      headers: ["Rank", "Model", "Score", "Response coverage", "Tasks below 50%"],
      rows: scores.map((item, index) => [
        String(index + 1),
        item.name,
        pct(item.score),
        `${item.completed}/${tasks.length}`,
        String(item.failed.length),
      ]),
    },
    sections: [
      {
        title: "Tasks needing review",
        lines: scores
          .flatMap((item) =>
            item.failed
              .slice(0, 10)
              .map((failure) => `${item.name} · ${failure.task}: ${pct(failure.score)}`),
          )
          .slice(0, 30).length
          ? scores
              .flatMap((item) =>
                item.failed
                  .slice(0, 10)
                  .map((failure) => `${item.name} · ${failure.task}: ${pct(failure.score)}`),
              )
              .slice(0, 30)
          : ["No task scored below 50%."],
      },
    ],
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
  let evaluations: { query: string; answer: string }[] = [];
  if ((input.evaluations ?? "").trim()) {
    try {
      evaluations = JSON.parse(input.evaluations);
    } catch {
      throw new Error("Evaluation cases must be valid JSON.");
    }
    if (
      !Array.isArray(evaluations) ||
      !evaluations.length ||
      evaluations.length > 100 ||
      evaluations.some(
        (item) =>
          !item ||
          typeof item.query !== "string" ||
          !item.query.trim() ||
          typeof item.answer !== "string" ||
          !item.answer.trim(),
      )
    )
      throw new Error("Use 1–100 evaluation cases with query and exact answer text.");
  }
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
      hit: evaluations.length
        ? evaluations.filter((test) =>
            item.chunks
              .map((chunk) => ({ chunk, score: overlap(test.query, chunk) }))
              .sort((a, b) => b.score - a.score)
              .slice(0, 3)
              .some(({ chunk }) => chunk.toLowerCase().includes(test.answer.toLowerCase())),
          ).length / evaluations.length
        : null,
      mrr: evaluations.length
        ? evaluations.reduce((sum, test) => {
            const rank = item.chunks
              .map((chunk) => ({ chunk, score: overlap(test.query, chunk) }))
              .sort((a, b) => b.score - a.score)
              .findIndex(({ chunk }) => chunk.toLowerCase().includes(test.answer.toLowerCase()));
            return sum + (rank < 0 ? 0 : 1 / (rank + 1));
          }, 0) / evaluations.length
        : null,
      sample: item.chunks[0] ?? "",
      chunks: item.chunks,
    }))
    .sort(
      (a, b) =>
        (b.hit ?? b.best) - (a.hit ?? a.best) || (b.mrr ?? 0) - (a.mrr ?? 0) || a.count - b.count,
    );
  return {
    summary: evaluations.length
      ? `Compared four chunking strategies against ${evaluations.length} labeled question${evaluations.length === 1 ? "" : "s"}. ${ranked[0].name} ranked first by exact answer presence in the top three lexically retrieved chunks; validate with your actual retriever before deployment.`
      : `Split the document four ways. ${ranked[0].name} had the highest single-chunk query-term coverage. Add labeled evaluation cases for a useful hit-rate comparison.`,
    table: {
      headers: ["Strategy", "Chunks", "Avg. chars", "Hit@3", "MRR", "Best query coverage"],
      rows: ranked.map((item) => [
        item.name,
        String(item.count),
        String(item.avg),
        item.hit === null ? "Add evaluations" : pct(item.hit),
        item.mrr === null ? "—" : item.mrr.toFixed(2),
        pct(item.best),
      ]),
    },
    sections: [
      {
        title: "Example chunk",
        lines: [
          `${ranked[0].name}: ${ranked[0].sample.slice(0, 300)}${ranked[0].sample.length > 300 ? "…" : ""}`,
        ],
      },
    ],
    transfer: { passages: ranked[0].chunks.join("\n\n") },
  };
}

type VectorModel = { name: string; query?: number[]; queries?: number[][]; documents: number[][] };
function cosine(a: number[], b: number[]): number {
  const dot = a.reduce((sum, value, i) => sum + value * b[i], 0);
  const na = Math.sqrt(a.reduce((sum, value) => sum + value * value, 0));
  const nb = Math.sqrt(b.reduce((sum, value) => sum + value * value, 0));
  return na && nb ? dot / (na * nb) : 0;
}
function embeddings(input: ToolInput): ToolReport {
  if ((input.vectors ?? "").length > 5_000_000) throw new Error("Use embedding JSON under 5 MB.");
  let payload: { relevant?: number[]; relevance?: number[][]; models: VectorModel[] };
  try {
    payload = JSON.parse(needed(input, "vectors", "embedding JSON"));
  } catch {
    throw new Error("Embedding JSON is not valid.");
  }
  if (
    !payload ||
    !Array.isArray(payload.models) ||
    !payload.models.length ||
    payload.models.length > 8 ||
    (!Array.isArray(payload.relevant) && !Array.isArray(payload.relevance))
  )
    throw new Error("Add 1–8 models and relevant or relevance labels.");
  const relevance = payload.relevance ?? [payload.relevant ?? []];
  if (
    !relevance.length ||
    relevance.length > 100 ||
    relevance.some(
      (labels) =>
        !Array.isArray(labels) ||
        !labels.length ||
        labels.some((index) => !Number.isInteger(index) || index < 0),
    )
  )
    throw new Error(
      "Each of 1–100 queries needs at least one nonnegative relevant document index.",
    );
  const documentCount = payload.models[0]?.documents?.length;
  if (relevance.some((labels) => labels.some((index) => index >= (documentCount ?? 0))))
    throw new Error("A relevant document index is outside the supplied vectors.");
  const results = payload.models.map((model) => {
    if (!model) throw new Error("Every model needs a name and vectors.");
    const queries = model.queries ?? (model.query ? [model.query] : []);
    if (
      !model.name ||
      !Array.isArray(queries) ||
      queries.length !== relevance.length ||
      queries.some(
        (query) =>
          !Array.isArray(query) ||
          !query.length ||
          query.length > 4096 ||
          query.some((value) => !Number.isFinite(value)),
      ) ||
      !Array.isArray(model.documents) ||
      !model.documents.length ||
      model.documents.length > 1000 ||
      model.documents.length !== documentCount ||
      model.documents.some(
        (vector) =>
          !Array.isArray(vector) ||
          vector.length !== queries[0].length ||
          vector.some((n) => !Number.isFinite(n)),
      )
    )
      throw new Error(`Check vector dimensions and values for ${model.name || "a model"}.`);
    if (queries.some((query) => query.length !== queries[0].length))
      throw new Error(`Query dimensions differ for ${model.name}.`);
    if (
      queries.some((query) => !query.some((value) => value !== 0)) ||
      model.documents.some((vector) => !vector.some((value) => value !== 0))
    )
      throw new Error(`Zero vectors are not valid for cosine ranking in ${model.name}.`);
    const perQuery = queries.map((query, queryIndex) => {
      const relevant = new Set(relevance[queryIndex]);
      const ranking = model.documents
        .map((vector, index) => ({ index, score: cosine(query, vector) }))
        .sort((a, b) => b.score - a.score || a.index - b.index);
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
        precision: top3 / Math.min(3, ranking.length),
        recall: top5 / relevant.size,
        mrr: first >= 0 ? 1 / (first + 1) : 0,
        ndcg: ideal ? dcg / ideal : 0,
        rank: ranking.map((item) => item.index).join(", "),
      };
    });
    const mean = (key: "precision" | "recall" | "mrr" | "ndcg") =>
      perQuery.reduce((sum, item) => sum + item[key], 0) / perQuery.length;
    return {
      name: model.name,
      precision: mean("precision"),
      recall: mean("recall"),
      mrr: mean("mrr"),
      ndcg: mean("ndcg"),
      rank: perQuery.length === 1 ? perQuery[0].rank : `${perQuery.length} query rankings`,
    };
  });
  results.sort((a, b) => b.ndcg - a.ndcg);
  return {
    summary: `Compared ${results.length} supplied vector set${results.length === 1 ? "" : "s"} across ${relevance.length} labeled quer${relevance.length === 1 ? "y" : "ies"} using cosine similarity. These are measured rankings only when the vectors come from actual models on the same documents.`,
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

type Rate = {
  name: string;
  input_per_million: number;
  output_per_million: number;
  cached_input_per_million?: number;
  quality_score?: number;
  p95_latency_ms?: number;
};
function costs(input: ToolInput): ToolReport {
  const hasUsage = Boolean((input.usageCsv ?? "").trim());
  const requests = hasUsage ? 0 : number(input, "requests", "Monthly requests", 0);
  const inputTokens = hasUsage ? 0 : number(input, "inputTokens", "Input tokens per request", 0);
  const outputTokens = hasUsage ? 0 : number(input, "outputTokens", "Output tokens per request", 0);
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
        !r ||
        !r.name ||
        !Number.isFinite(r.input_per_million) ||
        !Number.isFinite(r.output_per_million) ||
        r.input_per_million < 0 ||
        r.output_per_million < 0 ||
        (r.cached_input_per_million !== undefined &&
          (!Number.isFinite(r.cached_input_per_million) || r.cached_input_per_million < 0)) ||
        (r.quality_score !== undefined &&
          (!Number.isFinite(r.quality_score) || r.quality_score < 0 || r.quality_score > 100)) ||
        (r.p95_latency_ms !== undefined &&
          (!Number.isFinite(r.p95_latency_ms) || r.p95_latency_ms < 0)),
    )
  )
    throw new Error(
      "Add 1–20 rates with nonnegative input_per_million and output_per_million values.",
    );
  type Usage = {
    model?: string;
    input_tokens: number;
    output_tokens: number;
    cached_input_tokens: number;
  };
  let usage: Usage[];
  if (hasUsage) {
    const parsed = Papa.parse<Record<string, string>>(input.usageCsv, {
      header: true,
      skipEmptyLines: "greedy",
    });
    if (
      parsed.errors.length ||
      !parsed.data.length ||
      parsed.data.length > 50_000 ||
      !["input_tokens", "output_tokens"].every((header) => parsed.meta.fields?.includes(header))
    )
      throw new Error(
        "Usage CSV needs input_tokens and output_tokens headers, 1–50,000 rows, and no malformed records.",
      );
    usage = parsed.data.map((row, index) => {
      const input_tokens = Number(row.input_tokens);
      const output_tokens = Number(row.output_tokens);
      const cached_input_tokens = Number(row.cached_input_tokens || 0);
      if (
        ![input_tokens, output_tokens, cached_input_tokens].every(
          (value) => Number.isFinite(value) && value >= 0,
        ) ||
        cached_input_tokens > input_tokens
      )
        throw new Error(`Invalid token counts on usage CSV row ${index + 2}.`);
      return {
        model: row.model?.trim() || undefined,
        input_tokens,
        output_tokens,
        cached_input_tokens,
      };
    });
  } else
    usage = [
      {
        input_tokens: requests * inputTokens,
        output_tokens: requests * outputTokens,
        cached_input_tokens: 0,
      },
    ];
  const named = usage.some((item) => item.model);
  if (named && usage.some((item) => !item.model))
    throw new Error("Every usage row must name a model when any row does.");
  if (named && usage.some((item) => !rates.some((rate) => rate.name === item.model)))
    throw new Error("A usage CSV model is missing from the supplied rate table.");
  const rows = rates
    .map((rate) => {
      const selected = named ? usage.filter((item) => item.model === rate.name) : usage;
      const total = selected.reduce(
        (sum, item) =>
          sum +
          ((item.input_tokens - item.cached_input_tokens) * rate.input_per_million +
            item.cached_input_tokens * (rate.cached_input_per_million ?? rate.input_per_million) +
            item.output_tokens * rate.output_per_million) /
            1_000_000,
        0,
      );
      return { ...rate, total, count: selected.length };
    })
    .filter((row) => row.count)
    .sort((a, b) => a.total - b.total);
  const totalInput = usage.reduce((sum, item) => sum + item.input_tokens, 0);
  const totalOutput = usage.reduce((sum, item) => sum + item.output_tokens, 0);
  const totalCached = usage.reduce((sum, item) => sum + item.cached_input_tokens, 0);
  return {
    summary: hasUsage
      ? `Calculated token charges for ${usage.length} supplied usage row${usage.length === 1 ? "" : "s"} using your rate table${named ? " and each row's model" : " as alternative model scenarios"}. Rates may exclude provider fees or discounts.`
      : `Estimated monthly token charges from your request volume and ${input.rateFetchedAt ? `OpenRouter rates fetched at ${input.rateFetchedAt}` : "the rates you supplied"}. Confirm contract discounts, minimums, and taxes before budgeting.`,
    metrics: [
      { label: "Input tokens", value: Math.round(totalInput).toLocaleString() },
      { label: "Cached input tokens", value: Math.round(totalCached).toLocaleString() },
      { label: "Output tokens", value: Math.round(totalOutput).toLocaleString() },
    ],
    table: {
      headers: [
        "Model",
        hasUsage ? "Cost for supplied usage" : "Estimated monthly USD",
        "Quality (supplied)",
        "P95 latency (supplied)",
      ],
      rows: rows.map((row) => [
        row.name,
        `$${row.total.toFixed(2)}`,
        row.quality_score === undefined ? "—" : `${row.quality_score}/100`,
        row.p95_latency_ms === undefined ? "—" : `${row.p95_latency_ms} ms`,
      ]),
    },
  };
}

function finetune(input: ToolInput): ToolReport {
  const task = needed(input, "task", "task");
  const issue = needed(input, "issue", "current failure or gap");
  const examples = number(input, "examples", "Labeled examples", 0);
  const changingKnowledge = input.knowledge === "Yes";
  const checks = [
    {
      name: "Labeled examples",
      pass: examples >= 100,
      action:
        "Collect more representative examples before tuning; 100 is a planning heuristic, not a guarantee.",
    },
    {
      name: "Holdout evaluation set",
      pass: input.holdout === "Yes",
      action: "Create a holdout set that will not be used for tuning.",
    },
    {
      name: "Data rights confirmed",
      pass: input.rights === "Yes",
      action: "Confirm permission to use the examples for model training.",
    },
    {
      name: "Baseline measured",
      pass: input.baseline === "Yes",
      action: "Measure the current prompt or retrieval baseline on the holdout set.",
    },
    {
      name: "Stable task and labels",
      pass: input.stable === "Yes",
      action: "Resolve label ambiguity and changing requirements first.",
    },
  ];
  const blockers = checks.filter((check) => !check.pass);
  const recommendation = changingKnowledge
    ? "Evaluate retrieval before fine-tuning"
    : blockers.length
      ? "Close the readiness gaps before fine-tuning"
      : "Run a small controlled fine-tuning experiment";
  const reasons = changingKnowledge
    ? [
        "Changing factual knowledge belongs in an updateable source; tuning can still be assessed for stable format or behavior goals.",
      ]
    : blockers.length
      ? blockers.map((item) => item.action)
      : [
          "The supplied checklist has no obvious blocker. Compare the tuned candidate with the same measured baseline and holdout set.",
        ];
  return {
    summary: `${recommendation} for ${task}. This is a readiness checklist, not a prediction of model gains.`,
    metrics: [
      { label: "Labeled examples", value: String(examples) },
      { label: "Changing knowledge", value: changingKnowledge ? "Yes" : "No" },
      { label: "Readiness checks", value: `${checks.length - blockers.length}/${checks.length}` },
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
    table: {
      headers: ["Check", "Status", "Action if incomplete"],
      rows: checks.map((item) => [
        item.name,
        item.pass ? "Ready" : "Needs work",
        item.pass ? "—" : item.action,
      ]),
    },
  };
}

function auditReport(input: ToolInput): ToolReport {
  const system = needed(input, "system", "system name");
  const purpose = needed(input, "purpose", "intended use");
  const data = needed(input, "data", "data governance notes");
  const testing = needed(input, "testing", "testing and safety notes");
  const gaps = lines(input.gaps ?? "");
  type Control = {
    name: string;
    status: "implemented" | "partial" | "missing" | "unknown";
    evidence?: string;
    owner?: string;
  };
  let controls: Control[] = [];
  if ((input.controls ?? "").trim()) {
    try {
      controls = JSON.parse(input.controls);
    } catch {
      throw new Error("Controls must be valid JSON.");
    }
    if (
      !Array.isArray(controls) ||
      !controls.length ||
      controls.length > 100 ||
      controls.some(
        (item) =>
          !item ||
          !item.name ||
          !["implemented", "partial", "missing", "unknown"].includes(item.status),
      )
    )
      throw new Error(
        "Use 1–100 controls with name, status (implemented/partial/missing/unknown), and optional evidence and owner.",
      );
  }
  const verified = controls.filter(
    (item) => item.status === "implemented" && item.evidence?.trim(),
  ).length;
  const openControls = controls.filter(
    (item) => item.status !== "implemented" || !item.evidence?.trim(),
  );
  const actions = [
    ...gaps,
    ...openControls.map(
      (item) =>
        `${item.name}: ${item.status === "implemented" ? "attach evidence" : `resolve ${item.status} status`}${item.owner ? ` (owner: ${item.owner})` : " (assign owner)"}`,
    ),
  ];
  const markdown = `# AI product audit: ${system}\n\n> Draft self-assessment based only on supplied information. Evidence coverage is not a safety or compliance score.\n\n## Executive summary\n- Controls with stated implementation and evidence: ${verified}/${controls.length || "not supplied"}.\n- Open risk and control actions: ${actions.length}.\n- Decision: Human review required before release or governance sign-off.\n\n## Intended use\n${purpose}\n\n## Data governance\n${data}\n\n## Testing, safety, and reliability\n${testing}\n\n## Control evidence\n${controls.length ? controls.map((item) => `- ${item.name} — ${item.status}; evidence: ${item.evidence?.trim() || "not supplied"}; owner: ${item.owner?.trim() || "not assigned"}`).join("\n") : "No control checklist supplied. Add controls and evidence to assess coverage."}\n\n## Open risks and actions\n${actions.length ? actions.map((gap) => `- [ ] ${gap}`).join("\n") : "No open items were supplied. Verify this with the responsible owner."}\n\n## Sign-off checklist\n- [ ] Confirm representative evaluation data.\n- [ ] Review privacy and access controls.\n- [ ] Record human owner and escalation path.\n- [ ] Approve deployment only after evidence review.\n`;
  return {
    summary: `Prepared a reviewable audit draft for ${system}. Complete the open risks and verify evidence before using it for governance decisions.`,
    metrics: [
      {
        label: "Evidence-backed controls",
        value: controls.length ? `${verified}/${controls.length}` : "Not supplied",
      },
      { label: "Open actions", value: String(actions.length) },
    ],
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
      { key: "target", label: "Outcome or prediction column", hint: "Exact CSV header." },
      { key: "positive", label: "Positive outcome value", hint: "For example yes or 1." },
      {
        key: "group",
        label: "Group column",
        hint: "Compare observed outcomes across this column.",
      },
      { key: "truth", label: "Ground truth column", hint: "Optional; enables group TPR and FPR." },
      {
        key: "split",
        label: "Train/test split column",
        hint: "Optional; checks exact records across splits.",
      },
    ],
    sample: {
      csv: "age,group,outcome\n25,A,yes\n30,A,yes\n28,A,yes\n42,B,no\n, B,no",
      target: "outcome",
      positive: "yes",
      group: "group",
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
      "Build an evidence-led model card, identify missing sections, and export a reviewable document. No facts are invented.",
    action: "Generate model card",
    fields: [
      { key: "name", label: "Model name", required: true },
      { key: "version", label: "Version" },
      { key: "purpose", label: "Intended use", kind: "textarea", required: true },
      { key: "data", label: "Training data", kind: "textarea", required: true },
      { key: "metrics", label: "Evaluation metrics", kind: "textarea", required: true },
      { key: "evaluationData", label: "Evaluation dataset and sample size", kind: "textarea" },
      { key: "groups", label: "Performance across groups or conditions", kind: "textarea" },
      { key: "rights", label: "Data source and rights", kind: "textarea" },
      { key: "outOfScope", label: "Out-of-scope uses", kind: "textarea" },
      { key: "limitations", label: "Known limitations", kind: "textarea", required: true },
      { key: "monitoring", label: "Monitoring and retraining plan", kind: "textarea" },
      { key: "owner", label: "Owner" },
      { key: "approval", label: "Review or approval date" },
    ],
    sample: {
      name: "TicketTriage",
      version: "1.0",
      purpose: "Route support tickets to the correct team.",
      data: "Internal support tickets from 2024; personal data removed.",
      metrics: "Macro F1 0.81 on a 500-ticket holdout set.",
      evaluationData: "500 randomly sampled tickets from June 2025, held out from training.",
      groups: "English: macro F1 0.83; Spanish: not yet evaluated.",
      rights: "Internal tickets under company data policy; retention 30 days.",
      outOfScope: "Do not use for account suspension or legal decisions.",
      limitations: "Not evaluated on non-English tickets.",
      monitoring: "Weekly error review; retrain after drift investigation.",
      owner: "Support ML team",
      approval: "Pending review",
    },
    run: modelCard,
  },
  {
    slug: "prompts",
    title: "Prompt Regression Tester",
    description:
      "Import actual model responses as JSON or JSONL and run repeatable required and forbidden phrase checks by case and model.",
    action: "Run checks",
    fields: [
      {
        key: "prompt",
        label: "Prompt to send to real models",
        kind: "textarea",
        hint: "Used only when you run with your own OpenRouter key.",
      },
      { key: "response", label: "Single model response", kind: "textarea" },
      { key: "required", label: "Required phrases", kind: "textarea", hint: "One per line." },
      { key: "forbidden", label: "Forbidden phrases", kind: "textarea", hint: "One per line." },
      {
        key: "cases",
        label: "Batch cases JSON or JSONL",
        kind: "textarea",
        hint: "Optional array or one JSON object per line: {id, model, response, required?, forbidden?}.",
      },
    ],
    sample: {
      prompt: "Explain how a user can safely reset their password without sharing it.",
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
      "Score real model responses against labeled tasks with exact, contains, or token-F1 evaluators and inspect failures.",
    action: "Score responses",
    fields: [
      {
        key: "tasks",
        label: "Benchmark JSON",
        kind: "textarea",
        required: true,
        hint: "Array of {task, reference, evaluator?: exact|contains|token-f1, responses: {model: answer}}.",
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
    description:
      "Compare four chunking strategies on labeled retrieval questions, inspect Hit@3 and MRR, then send the chosen chunks to the RAG debugger.",
    action: "Compare chunks",
    fields: [
      { key: "document", label: "Document", kind: "textarea", required: true },
      { key: "query", label: "Example query", required: true },
      { key: "size", label: "Fixed chunk size (characters)", kind: "number", required: true },
      { key: "overlap", label: "Sliding overlap (characters)", kind: "number", required: true },
      {
        key: "evaluations",
        label: "Labeled retrieval questions JSON",
        kind: "textarea",
        hint: "Optional array of {query, answer}; answer must appear exactly in the document.",
      },
    ],
    sample: {
      document:
        "Refunds are available within 30 days of purchase. Customers should include an order number.\n\nDamaged products can be replaced at no additional cost. Contact support with a photo of the damage.",
      query: "How do I request a refund?",
      size: "80",
      overlap: "20",
      evaluations: JSON.stringify(
        [
          { query: "How long is the refund window?", answer: "30 days" },
          { query: "What should a refund request include?", answer: "order number" },
        ],
        null,
        2,
      ),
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
      "Estimate costs from volume or import real token-usage CSV, including cached input. Compare your own model rates, quality, and latency data.",
    action: "Estimate costs",
    fields: [
      {
        key: "requests",
        label: "Monthly requests",
        kind: "number",
        hint: "For estimates without usage CSV.",
      },
      { key: "inputTokens", label: "Input tokens per request", kind: "number" },
      { key: "outputTokens", label: "Output tokens per request", kind: "number" },
      {
        key: "usageCsv",
        label: "Observed usage CSV",
        kind: "textarea",
        hint: "Optional: input_tokens, output_tokens, cached_input_tokens, model headers.",
      },
      {
        key: "priceModels",
        label: "OpenRouter model IDs for current rates",
        kind: "textarea",
        hint: "Optional, comma or newline separated; click Fetch current rates below.",
      },
      {
        key: "rates",
        label: "Provider rates JSON",
        kind: "textarea",
        required: true,
        hint: "Rates in USD per million. Optional cached_input_per_million, quality_score, p95_latency_ms.",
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
      "Check evaluation readiness, data rights, labeled examples, and task stability before planning a tuning experiment.",
    action: "Assess readiness",
    fields: [
      { key: "task", label: "Task", required: true },
      { key: "issue", label: "Current failure or gap", kind: "textarea", required: true },
      { key: "examples", label: "Labeled examples available", kind: "number", required: true },
      {
        key: "holdout",
        label: "Untouched holdout evaluation set?",
        kind: "select",
        options: ["No", "Yes"],
      },
      {
        key: "baseline",
        label: "Current baseline measured?",
        kind: "select",
        options: ["No", "Yes"],
      },
      {
        key: "rights",
        label: "Training data rights confirmed?",
        kind: "select",
        options: ["No", "Yes"],
      },
      { key: "stable", label: "Task and labels stable?", kind: "select", options: ["No", "Yes"] },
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
      holdout: "Yes",
      baseline: "Yes",
      rights: "Yes",
      stable: "Yes",
    },
    run: finetune,
  },
  {
    slug: "audit-reports",
    title: "AI Product Audit Report",
    description:
      "Create a PDF or Markdown audit with control evidence coverage, open actions, and human sign-off points.",
    action: "Draft report",
    fields: [
      { key: "system", label: "System name", required: true },
      { key: "purpose", label: "Intended use", kind: "textarea", required: true },
      { key: "data", label: "Data governance notes", kind: "textarea", required: true },
      { key: "testing", label: "Testing and safety notes", kind: "textarea", required: true },
      {
        key: "controls",
        label: "Controls and evidence JSON",
        kind: "textarea",
        hint: "Array of {name, status: implemented|partial|missing|unknown, evidence?, owner?}.",
      },
      { key: "gaps", label: "Open risks or actions", kind: "textarea", hint: "One per line." },
    ],
    sample: {
      system: "Support Assistant",
      purpose: "Answer common support questions and escalate complex cases.",
      data: "Uses approved help-center articles; conversation logs are retained for 30 days.",
      testing: "Tested on 100 support questions; human review required for billing issues.",
      controls: JSON.stringify(
        [
          {
            name: "Human escalation",
            status: "implemented",
            evidence: "Escalation playbook v2",
            owner: "Support lead",
          },
          {
            name: "Multilingual evaluation",
            status: "partial",
            evidence: "English evaluation only",
            owner: "ML lead",
          },
        ],
        null,
        2,
      ),
      gaps: "Evaluate answers in additional languages\nDocument escalation owner",
    },
    run: auditReport,
  },
];

export function findLocalTool(slug: string) {
  return LOCAL_TOOLS.find((tool) => tool.slug === slug);
}
