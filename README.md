# ML Inspector AI

[Open the live workspace](https://ml-suite.vercel.app/tools/workbench)

ML Inspector AI includes eleven browser tools for ML engineering work and three quick utilities. The browser tools run without an account or API key. They process what you enter locally and let you download results as Markdown. The AI Product Audit Report also exports a PDF.

## Browser workspace

| Tool | What it does |
| --- | --- |
| Experiment Failure Analyst | Finds known error patterns in training logs and suggests checks. |
| Dataset Bias Auditor | Profiles a CSV for missing values, duplicate rows, target imbalance, and columns that need review. |
| RAG Pipeline Debugger | Compares answer wording with retrieved passages to flag possible grounding gaps. |
| Model Card Generator | Builds a Markdown model card from facts you supply. |
| Prompt Regression Tester | Checks a supplied response for required and forbidden phrases. |
| Benchmark Suite | Scores supplied model responses against references with token F1. |
| Chunking Strategy Simulator | Compares fixed, sliding, sentence, and paragraph chunks for a sample query. |
| Embedding Model Comparator | Scores vectors you supply using cosine similarity, P@3, R@5, MRR, and nDCG@5. |
| LLM Cost Estimator | Calculates monthly token costs using rates you supply. |
| Fine-tuning Readiness | Gives a checklist-based recommendation for prompting, retrieval, or tuning experiments. |
| AI Product Audit Report | Creates a PDF or Markdown self-assessment from supplied evidence and open risks. |

The [CSV Profiler](https://ml-suite.vercel.app/tools/csv-profiler), [Gradient Descent Explorer](https://ml-suite.vercel.app/tools/gradient-descent), and [Prompt Builder](https://ml-suite.vercel.app/tools/prompt-builder) are also available from the home page.

These checks and templates are aids for engineering review. Word overlap does not prove factual grounding; a column name does not establish fairness; a token F1 score is not a complete quality measure; and the audit report is not a compliance certification. The cost tool's example rates are illustrative. Replace them with current provider rates.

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

For those older pages, configure these server variables in Vercel: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `OPENAI_API_KEY` (an NVIDIA NIM key used through its OpenAI-compatible endpoint). The browser build also needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Some admin operations need `SUPABASE_SERVICE_ROLE_KEY`; keep it server-side only. Apply the SQL migrations under `supabase/migrations/` and verify row-level security before enabling account workflows.

## Stack

React 19, TanStack Start, TypeScript, Tailwind CSS, Papa Parse, Supabase for optional account features, and Vercel for deployment.
