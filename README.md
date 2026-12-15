# ML Inspector AI

[Open the live workspace](https://ml-suite.vercel.app/tools/workbench)

ML Inspector AI includes eleven browser tools for ML engineering work and three quick utilities. Core analyses run locally without an account or API key. Users can import files, explicitly save runs in their browser with IndexedDB, and export results as Markdown. Model cards and AI audit reports also export PDF. Prompt and benchmark tools optionally run actual models with a visitor-supplied OpenRouter key; prompts and the key pass through the app server to OpenRouter and are not saved by the app.

## Browser workspace

| Tool                        | What it does                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| Experiment Failure Analyst  | Finds error evidence and checks paired training/validation loss trends.                                  |
| Dataset Bias Auditor        | Profiles CSV quality, group outcome rates, TPR/FPR with truth labels, and exact cross-split duplicates.  |
| RAG Pipeline Debugger       | Maps answer sentences to supplied passages and flags weak overlap or unsupported numbers.                |
| Model Card Generator        | Builds a PDF or Markdown model card and identifies missing evidence fields.                              |
| Prompt Regression Tester    | Runs actual models with a user key or tests imported JSON/JSONL responses against repeatable assertions. |
| Benchmark Suite             | Scores actual responses with exact, contains, and token-F1 evaluators; creates read-only report links.   |
| Chunking Strategy Simulator | Measures Hit@3 and MRR on labeled retrieval questions, then passes chunks to the RAG debugger.           |
| Embedding Model Comparator  | Scores supplied vectors across labeled queries using cosine similarity, P@3, R@5, MRR, and nDCG@5.       |
| LLM Cost Estimator          | Calculates charges from usage CSV or projected volume and can fetch current OpenRouter token rates.      |
| Fine-tuning Readiness       | Checks data rights, holdout evaluation, baseline, label stability, and example count.                    |
| AI Product Audit Report     | Builds a PDF or Markdown evidence coverage report with open control actions.                             |

The [CSV Profiler](https://ml-suite.vercel.app/tools/csv-profiler), [Gradient Descent Explorer](https://ml-suite.vercel.app/tools/gradient-descent), and [Prompt Builder](https://ml-suite.vercel.app/tools/prompt-builder) are also available from the home page.

The metrics are aids for engineering review. Word overlap does not prove factual grounding; observed group rates do not establish fairness; token F1 is a lexical baseline; and the audit report is not a compliance certification. The cost tool's built-in example rates are illustrative; fetch current OpenRouter rates or supply your contract rates before budgeting.

Read-only benchmark links encode the report in the URL fragment. Anyone with the link can read its contents; the app does not store a shared report on a server. These links are limited to compact reports.

## Run locally

Requires Node.js 24 or later.

```bash
npm install
npm run dev
```

Open the URL printed by Vite and choose **ML Workspace**. The browser workspace does not need cloud credentials.

To check the eleven example calculations:

```bash
node --experimental-strip-types scripts/local-workbench-check.mjs
```

## Optional cloud features

The repository also contains older account-based pages backed by Supabase and NVIDIA NIM. They need a configured Supabase project, applied database migrations, and production environment variables before their account, persistence, and AI actions can work. The main navigation routes visitors to the browser workspace while those services are unavailable.

Legacy benchmark and embedding actions that generated simulated model results have been disabled. Use actual response sets and vectors in the workspace instead.

For those older pages, configure these server variables in Vercel: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `OPENAI_API_KEY` (an NVIDIA NIM key used through its OpenAI-compatible endpoint). The browser build also needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Some admin operations need `SUPABASE_SERVICE_ROLE_KEY`; keep it server-side only. Apply the SQL migrations under `supabase/migrations/` and verify row-level security before enabling account workflows.

## Stack

React 19, TanStack Start, TypeScript, Tailwind CSS, Papa Parse, Supabase for optional account features, and Vercel for deployment.
