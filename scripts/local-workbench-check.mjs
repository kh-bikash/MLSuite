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
console.log("Core checks passed");
