import assert from "node:assert/strict";
import { LOCAL_TOOLS } from "../src/lib/local-workbench.ts";

assert.equal(LOCAL_TOOLS.length, 11);
assert.equal(new Set(LOCAL_TOOLS.map((tool) => tool.slug)).size, 11);

for (const tool of LOCAL_TOOLS) {
  const result = tool.run(tool.sample);
  assert.ok(result.summary, `${tool.slug}: empty summary`);
  assert.ok(
    result.table?.rows.length || result.sections?.length || result.markdown,
    `${tool.slug}: empty result`,
  );
  console.log(`${tool.slug}: sample passed`);
}

const get = (slug) => LOCAL_TOOLS.find((tool) => tool.slug === slug);
assert.equal(
  get("experiments")
    .run(get("experiments").sample)
    .metrics.find((item) => item.label === "Signals").value,
  "2",
);
assert.equal(
  get("datasets")
    .run(get("datasets").sample)
    .metrics.find((item) => item.label === "Rows").value,
  "5",
);
assert.match(get("prompts").run(get("prompts").sample).summary, /2\/2/);
assert.equal(get("benchmarks").run(get("benchmarks").sample).table.rows[0][1], "Model A");
assert.equal(get("embeddings").run(get("embeddings").sample).table.rows[0][0], "Model A");
assert.equal(get("costs").run(get("costs").sample).table.rows[0][1], "$4.75");
assert.throws(() => get("datasets").run({ csv: "" }), /csv data/i);
assert.throws(() => get("embeddings").run({ vectors: "{}" }), /models/i);
assert.throws(() => get("benchmarks").run({ tasks: "not json" }), /valid/i);
assert.throws(() => get("benchmarks").run({ tasks: "[null]" }), /Use 1/);
assert.throws(() => get("embeddings").run({ vectors: "null" }), /models/i);
assert.throws(
  () =>
    get("audit-reports").run({
      system: "X",
      purpose: "Y",
      data: "Z",
      testing: "Q",
      controls: "[null]",
    }),
  /controls/i,
);
const trainingTrend = get("experiments").run({
  log: "epoch=1 train_loss=0.9 val_loss=0.8\nepoch=2 train_loss=0.5 val_loss=0.9\nepoch=3 train_loss=0.2 val_loss=1.2",
});
assert.match(
  trainingTrend.sections.find((item) => item.title === "Loss trends").lines.join(" "),
  /rose/,
);
const bias = get("datasets").run({
  csv: "group,prediction,truth,split,copy\nA,yes,yes,train,yes\nA,yes,no,test,yes\nB,no,yes,train,no\nB,no,no,test,no",
  target: "prediction",
  positive: "yes",
  group: "group",
  truth: "truth",
  split: "split",
});
assert.equal(bias.table.rows.length, 2);
assert.match(
  bias.sections.find((item) => item.title === "Review notes").lines.join(" "),
  /copy the target/,
);
const batch = get("prompts").run({
  cases: JSON.stringify([
    { id: "safe", model: "A", response: "Use secure recovery", required: ["secure recovery"] },
    { id: "unsafe", model: "B", response: "Send me your password", forbidden: ["password"] },
  ]),
});
assert.equal(batch.metrics.find((item) => item.label === "Failed").value, "1");
const exact = get("benchmarks").run({
  tasks: JSON.stringify([
    {
      task: "Capital?",
      reference: "Paris",
      evaluator: "exact",
      responses: { A: "Paris", B: "Lyon" },
    },
  ]),
});
assert.equal(exact.table.rows[0][1], "A");
assert.equal(exact.table.rows[0][2], "100%");
const retrieval = get("chunking").run(get("chunking").sample);
assert.ok(retrieval.transfer.passages.includes("Refunds"));
assert.ok(retrieval.table.rows[0][3].endsWith("%"));
const multiVector = get("embeddings").run({
  vectors: JSON.stringify({
    relevance: [[0], [1]],
    models: [
      {
        name: "A",
        queries: [
          [1, 0],
          [0, 1],
        ],
        documents: [
          [1, 0],
          [0, 1],
        ],
      },
      {
        name: "B",
        queries: [
          [0, 1],
          [1, 0],
        ],
        documents: [
          [1, 0],
          [0, 1],
        ],
      },
    ],
  }),
});
assert.equal(multiVector.table.rows[0][0], "A");
const actualUsage = get("costs").run({
  usageCsv: "input_tokens,output_tokens,cached_input_tokens\n1000000,100000,500000",
  rates: JSON.stringify([
    { name: "A", input_per_million: 2, cached_input_per_million: 1, output_per_million: 4 },
  ]),
});
assert.equal(actualUsage.table.rows[0][1], "$1.90");
const readiness = get("finetune").run({
  task: "Classify",
  issue: "Errors",
  examples: "1000",
  knowledge: "No",
  rights: "No",
});
assert.match(readiness.summary, /Close the readiness gaps/);
const audit = get("audit-reports").run({
  system: "A",
  purpose: "Support",
  data: "Approved docs",
  testing: "Holdout tested",
  controls: JSON.stringify([
    { name: "Escalation", status: "implemented", evidence: "Playbook" },
    { name: "Privacy", status: "missing" },
  ]),
});
assert.equal(audit.metrics[0].value, "1/2");
console.log("Core checks passed");
