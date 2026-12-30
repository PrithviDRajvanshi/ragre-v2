# RAGRE v2 user manual

**How to test a search system, understand a score and decide whether a change is safe to ship.**

RAGRE stands for RAG Reliability Engine. In retrieval-augmented generation (RAG), a search system finds documents before a language model writes an answer. RAGRE tests the search step. It can tell you whether the right document reached the top of a list. It cannot tell you whether the generated answer was accurate.

![RAGRE overview with six saved runs and a recall curve](docs/images/overview.png)

**First time here?** If the app is running, start with [Your first two runs](#your-first-two-runs). Use the [Help Desk exercise](public/examples/help-desk.zip) or download it from **Manual** in the app. For a new installation, go to [Local setup](#local-setup).

## How an evaluation works

Imagine a customer asks about a refund for a damaged purchase. You know that one article describes damage claims and another explains general returns. A useful search should find both and put the specific policy first.

| What you supply | How RAGRE uses it |
| --- | --- |
| Corpus | The documents available for search. Each has a stable ID. |
| Queries or claims | Questions or statements the search system must handle. |
| Relevance labels, called qrels | An answer key mapping each query ID to useful document IDs and grades. |
| Retriever | The method that puts documents in order. It never sees the answer key as a search input. |
| Run configuration | The dataset version, strategy, model if used, result depth and scoring settings. |

RAGRE sends each labelled query through the retriever, records the ranked IDs and looks them up in the answer key. A **case** is one query’s result. A **run** is the complete evaluation. A **gate** applies rules to two finished runs and reports whether the change passes.

### Where to go in the app

Select **Menu** in the top right to switch screens. Select the RAGRE logo to return to Overview.

Use the moon or sun beside **Menu** to switch between light and dark mode. Your browser remembers this choice when local storage is available. Select **Pause animation** to freeze the green stripes and **Play animation** to resume. Small screens, browsers without WebGL 2 and devices set to reduce motion show a still background.

| Screen | What to do there |
| --- | --- |
| Overview | Start a run, open recent results or switch datasets on the recall chart. |
| Datasets | Validate files, verify version hashes and inspect counts and licence notes. |
| Models | Register an encoder and prepare its document vectors. |
| Runs | Find a run by name, open a claim or copy the run ID. |
| Compare | Choose a baseline and candidate, inspect individual changes and apply gates. |
| Leaderboard | Sort completed runs on one dataset version by a metric you choose. |
| Manual | Find the quick reference, this guide and the practice ZIP. |

> **Reading the dashboard.** Queries evaluated counts attempts across runs with aggregate metrics. Repeating a 300-query evaluation adds another 300 attempts. The number does not represent unique questions.

## Your first two runs

Try this exercise in a writable workspace. It uses four short support documents, needs no embedding model and makes no paid API calls. Allow a few minutes. In demo mode, use the existing runs or switch to a local installation.

### 1. Import the exercise

Open **Manual → Download practice dataset**. Leave the ZIP intact. In **Datasets → Import dataset**, enter **Help Desk**, select the ZIP and wait for validation. Expect **4 documents, 4 labelled queries and 1 skipped query**. The fifth query lacks a positive label. Choose **Save version**.

### 2. Create a baseline

Choose **New run** on the Help Desk card. Select **No embedding model**, then **Full-text**. Leave chunking and reranking off. Keep **Top K** at 10 and **Cutoffs** at 1, 5, 10. Select **Continue**, enter **Desk full-text**, wait for **Preflight passed**, then choose **Start run**.

### 3. Change one setting

Repeat the steps on the same version. Select **BM25** and name the run **Desk BM25**. Keep every other option unchanged. Wait for both runs to finish, then select them under **Compare**.

![The retrieval strategy step with BM25 selected](docs/images/strategy.png)

## Check your results

These values came from running the included ZIP through both strategies with the settings on the previous page. You can reproduce the quality scores locally. Timing depends on the computer.

| Metric | Desk full-text | Desk BM25 |
| --- | ---: | ---: |
| nDCG@10 | 0.7066 | 1.0000 |
| MRR | 0.7500 | 1.0000 |
| Recall@1 | 0.6250 | 0.8750 |
| Recall@5 | 0.6250 | 1.0000 |
| Precision@10 | 0.0750 | 0.1250 |
| Error rate | 0% | 0% |

### What changed and why

- **q1, reset password.** Both methods returned the account article first. Its reciprocal rank was 1 in both runs.
- **q2, refund damaged.** Full-text found the damaged-items article. BM25 also found the general returns article. Recall rose, even though the first correct result stayed at rank 1.
- **q3, tracking link.** Both methods ranked the delivery article first.
- **q4, returns deadline.** The word “deadline” is absent from the corpus. Full-text required both terms and returned nothing. BM25 matched “returns” and recovered the relevant article.
- **q5, international delivery.** There is no positive label. RAGRE skipped the query entirely. It contributes neither a zero nor a failure.

### How to verify the comparison

Set **Desk full-text** as baseline and **Desk BM25** as candidate. Look under **Claims by reciprocal rank**. There should be **1 improved**, **0 regressed**, **3 unchanged** and **0 unscored**. Open q2 under Unchanged to see why a comparison based on first hits alone can miss improvements in coverage.

> A perfect result on four hand-written examples demonstrates that the exercise works. Before choosing a production retriever, build a representative test set with both easy and difficult queries.

## Bring your own dataset

Use the three-file BEIR format. Upload the files together in the file picker, or ZIP them with the layout shown below. Each JSONL line must be a complete JSON object. Save all three files as UTF-8.

### corpus.jsonl

```json
{"_id":"d1","title":"Accounts","text":"Reset your password here."}
{"_id":"d2","title":"Returns","text":"Return within 30 days."}
```

### queries.jsonl

```json
{"_id":"q1","text":"reset password"}
{"_id":"q2","text":"return policy"}
```

### qrels/test.tsv

```text
query-id	corpus-id	score
q1	d1	1
q2	d2	1
```

Use actual tabs between columns. Grades range from 0 to 100. A positive grade marks a relevant result. A zero means irrelevant. For an ordinary yes/no task, use 1 for each useful document. For graded relevance, use a small consistent scale such as 1 for useful and 2 for best. Add one row per query-document pair.

### Before saving

1. Keep IDs as strings of up to 256 characters. Avoid leading or trailing spaces. Check that every label points to existing IDs and no pair appears twice.
2. Supply nonempty text. An empty title is allowed. RAGRE searches the title together with the body when a title is present.
3. Check every skipped ID. A query needs at least one positive label to enter the test. The entire import needs at least one labelled query.
4. Resolve each reported file and line error before saving. The upload limit is 32 MiB per part. ZIP extraction accepts up to 64 MiB across the selected entries.

**Versioning.** The SHA-256 hash covers the file names, lengths and exact bytes. Reusing identical files under the same account returns the existing version. A changed newline can create a new version. After correcting a label, rerun both systems on the corrected version.

## Choose a retrieval strategy

Choose the strategy that tests your question. For a first benchmark, BM25 gives you a useful reference without model preparation. Then add more expensive stages one at a time.

| Strategy | What happens | When to try it |
| --- | --- | --- |
| Full-text | PostgreSQL parses the query with English web search rules and ranks matches with ts_rank_cd. | You need terms together or care about proximity. Check empty lists on long queries. |
| BM25 | Weights rare terms, discounts repeated words and adjusts for document length. | Product names, exact terminology and an inexpensive baseline. |
| Dense | Encodes the query as a vector, then compares it with every stored vector by cosine similarity. | Paraphrases, synonyms and queries that use different wording from the documents. |
| Hybrid | Combines the dense and full-text rankings by reciprocal rank fusion. | You need semantic matches while retaining exact-term evidence. |
| External | Sends the query to your service and uses the ranked IDs it returns. | You need to evaluate your actual search stack. |

### How hybrid ranking works

Reciprocal rank fusion (RRF) gives each document a contribution of **1 / (c + rank)** for each list in which it appears. The default constant is 60. The component lists each request at least 50 candidates, or more if the requested final depth exceeds 50.

A document at dense rank 2 and full-text rank 5 gets 1/62 + 1/65, approximately **0.03151**. One at rank 1 in only one list gets 1/61, approximately **0.01639**. The first document wins because both lists support it. Inspect the component ranks in the claim drawer.

### Why raw scores differ

BM25 uses k1 = 1.2 and b = 0.75 with case-folded letter and number tokens. PostgreSQL has its own text processing. Cosine similarity and RRF use different scales again. Compare ranking metrics across strategies. A BM25 score of 1.8 and a cosine score of 0.8 cannot be compared directly.

## Prepare an embedding model

An embedding is a list of numbers representing text. The same encoder must process the indexed documents and the incoming query. Dimensions describe the length of that list. RAGRE detects them from actual output.

### Option A. Run on your own computer

1. In **Models → Add model**, choose **Local Hugging Face ONNX**.
2. Enter `Xenova/all-MiniLM-L6-v2` and select **Save model**. The full local setup already registers this model.
3. Choose a dataset version. Leave character chunks off for the first run. Select **Prepare embeddings** and wait for **Ready** with zero vectors missing.
4. Select **Use in a run**. Choose **Dense** or **Hybrid** and check the model on the review screen.

The first preparation downloads model files. The local encoder tries quantized q8 weights first, with fp32 as a fallback. Transformers.js mean-pools the output and normalizes it. Other ONNX models may require different pooling, prompts or tokenizer settings. Verify compatibility before relying on their results.

### Option B. Use a provider

Choose **OpenAI-compatible API**. Supply the exact model name and the provider’s versioned base URL, such as `https://api.openai.com/v1`. RAGRE adds `/embeddings`. Enter your own key in the dedicated field and review the token estimate before confirming.

| Stage | What leaves the server | When you pay |
| --- | --- | --- |
| Prepare embeddings | Document text or overlapping chunks | When the provider processes the missing vectors |
| Dense or hybrid run | Query text | Each time query embeddings are requested |
| Reuse ready vectors | No repeat corpus upload for that configuration | Existing storage costs may still apply |

**BYOK** means bring your own key. The server holds it in memory during the job. Enter it again for later jobs. At roughly four characters per token, 80,000 characters give an estimate of 20,000 tokens. Multiply by the provider’s rate per million and divide by one million. Actual tokenization, retries and overlap can change the bill.

## Tune the run settings

### Result depth and scoring

**Top K** controls how many ranked documents the retriever can return. Choose 1 to 100. **Cutoffs** are the positions at which RAGRE calculates recall, precision and nDCG. Use up to 20 positive integers no larger than Top K. For example, with Top K = 5, change the default cutoffs to `1, 5` before review.

Some dashboard columns always show nDCG@10. A dash can mean you omitted cutoff 10. The full list appears under **Configuration and all metrics**. A gate that asks for an absent metric cannot run.

### Character chunks

Splitting helps when a long document contains the relevant passage far from the beginning. Size counts characters, including spaces. Overlap repeats some characters between neighbouring chunks so a sentence can cross a boundary.

| Setting | Effect |
| --- | --- |
| Size 800, overlap 100 | The first chunk spans characters 1–800. The next starts at 701. |
| A 1,500-character document | Two chunks cover it. Both compete for the same document ID. |
| Larger overlap | More repeated text, storage and potentially higher API charges. |
| Best-chunk scoring | The highest scoring chunk represents the document, which appears at most once. |

Valid sizes are 64–32,000 characters. Overlap must be between zero and 80% of size. There is a 200,000-chunk limit per configuration. For dense or hybrid evaluation, prepare vectors with exactly the same version, model, size and overlap. External retrieval controls its own chunking.

### Local cross-encoder reranking

Enable **Rerank the top 50** to rescore candidates with a MiniLM model that reads the query and document together. Use a built-in strategy and Top K of 50 or less. The reranker reads the start of the whole document within its 512-token window, even when initial retrieval used chunks.

Reranking can reorder a retrieved document. It cannot recover a document absent from the candidate list. Inspect the original rank and the extra time before deciding whether the improvement justifies the latency.

## Inspect a run and a claim

Open **Runs** and select a row. Check the version, query count and status first. Expand **Configuration and all metrics** to find the complete UUID in the `run` field. You will need this ID for the command line.

### What the status means

| Status | What to do |
| --- | --- |
| Queued | The worker is busy or waiting to claim the job. You may leave the page. |
| Running | Progress counts finished attempts against labelled queries. You can cancel between searches. |
| Completed | Every attempted search succeeded and at least one returned a document. |
| Completed with errors | Read the failures before trusting the averages. Failed searches have no quality score. |
| Failed | Read the job error. No aggregate is published if all searches failed or all successful lists were empty. |
| Cancelled | Partial records may remain. Start another run when ready. |

### Open the evidence

In **Desk BM25**, search the Claims table for “refund damaged” and select the claim text. The answer key shows two relevant document IDs. The ranked list puts d4 first, followed by d2. Close the drawer with the X or Escape.

![Help Desk q2 with both relevant documents in the correct order](docs/images/claim.png)

## Understand the metrics

Read a metric ending in **@k** as “using the first k positions.” Consider a query with two equally relevant documents, A and B. A system returns X, A, Y, B. X and Y are irrelevant.

| Metric | Calculation for this query | What it tells you |
| --- | --- | --- |
| Recall@3 | 1 of 2 = 0.5000 | How much of the answer key you recovered. |
| Precision@3 | 1 of 3 = 0.3333 | How many positions contained useful evidence. |
| Reciprocal rank | 1 / 2 = 0.5000 | How soon the first useful result appeared. |
| Recall@4 | 2 of 2 = 1.0000 | Both relevant documents are now present. |
| Precision@4 | 2 of 4 = 0.5000 | Two of the four positions were useful. |

**MRR** is mean reciprocal rank. A successful search with no relevant hit gets RR = 0. For the Help Desk full-text run, the four reciprocal ranks are 1, 1, 1 and 0. Their mean is 0.75. A failed request is excluded from this calculation.

### How nDCG rewards ordering

A relevance grade g at rank r contributes **(2^g − 1) / log₂(r + 1)**. Add these contributions through the cutoff for DCG. Divide by the DCG of the best possible ordering for normalized DCG, or nDCG.

In Help Desk q2 the grades are 2 and 1. The ideal score is 3 + 1/log₂(3) = 3.6309. Finding only the grade-2 document at rank 1 gives 3/3.6309 = **0.8262**. Finding both in ideal order gives **1.0000**.

### Timing and reliability

**p50** is the median successful retrieval time. **p95** is the sorted observation at position ceil(0.95 × successful searches). Both use milliseconds. Queue time and corpus preparation are separate. Reranking time is included in the total. **Error rate** is failed attempts divided by attempted queries.

> Precision@10 always divides by 10, even when only two documents are returned. A tiny corpus can produce perfect recall and low precision@10 at the same time.

## Compare two systems

Choose **Compare**. Put your established run in **Baseline** and the proposed change in **Candidate**. Reversing these choices reverses the direction of the comparison. Both runs must be complete, use the same dataset version and contain the same set of query IDs.

### Read the change columns

Absolute change is candidate minus baseline. Relative change is that difference divided by baseline and multiplied by 100. When the baseline is zero the relative change is undefined. Higher quality scores are usually desirable. Lower latency and error rates are usually desirable.

The following example uses two saved MiniLM L6 runs on the same 300 SciFact claims over 5,183 documents. Hybrid added PostgreSQL full-text retrieval to dense search.

| Metric | Dense | Hybrid | Change |
| --- | ---: | ---: | ---: |
| nDCG@10 | 0.6463 | 0.6576 | +0.0112 |
| MRR | 0.6026 | 0.6171 | +0.0145 |
| Recall@10 | 0.7947 | 0.7997 | +0.0050 |
| p95 latency | 168.3 ms | 204.9 ms | +36.5 ms |

Differences use full precision before rounding. Other embedding work was running during this test. Repeat latency measurements on your target hardware before setting a latency budget.

### Inspect the individual changes

The first relevant result moved up on **7 claims**, moved down on **3** and stayed at the same reciprocal rank on **290**. The comparison considers RR differences below 0.000000001 unchanged. A failed side appears under Unscored. Review the regressed group and the error counts before accepting an average improvement.

### Read the chart and leaderboard

**Overview → Recall by rank** plots the latest four scored runs on the selected dataset. Inspect each rank with the pointer or arrow keys. A steep early rise means useful documents arrive near the top. A plateau suggests retrieving extra positions adds little coverage.

**Leaderboard** sorts completed runs on one version by your selected metric. A lower error rate or latency ranks ahead of a higher one. Verify model, strategy and equivalent settings before treating the first row as a recommendation.

## Set regression gates

A regression gate turns your requirements into a pass or fail decision. In **Compare**, open **Configure rules**, edit the JSON and inspect the verdict. Select **Save rules** to use that set again with the same account and dataset version.

![Gate results for the Help Desk baseline and candidate](docs/images/gate.png)

### Read the default rules

| Type | Default check | Interpretation |
| --- | --- | --- |
| min | ndcg@10 ≥ 0.60 | The candidate must reach the quality floor. |
| max_drop | recall@5 drop ≤ 0.02 | A baseline of 0.80 permits a candidate of 0.78. |
| max_increase_pct | p95_ms increase ≤ 50% | A 100 ms baseline permits up to 150 ms. |
| max | error_rate ≤ 0.01 | At most 1% of attempted queries may fail. |

### Try a controlled failure

Keep the Help Desk runs selected. Copy your existing JSON first. Replace it with the following rule, then select **Desk BM25** as the baseline and **Desk full-text** as the candidate.

```json
{
  "rules": [
    {"metric":"mrr","type":"max_drop","value":0.05}
  ]
}
```

The gate fails because MRR fell from 1.00 to 0.75, an absolute drop of 0.25. Restore the original rules and run order when finished. Every rule must pass. Missing metrics make the rule set invalid. With a baseline of zero, a percentage increase rule allows no positive increase.

> Choose thresholds for your workload. A gate can pass while one critical query regresses. Include a review of business-critical cases in your release decision.

## Run a gate from the terminal

Run these commands from the project root using a shell such as Bash. Both runs must already exist in the database the CLI reads. The CLI compares saved records and does not launch new evaluations.

### 1. Copy both run IDs

In **Runs**, open each completed run and expand **Configuration and all metrics**. Copy the full value of `run`. Replace both example values below. Use a run ID rather than a model ID, dataset hash or short display prefix.

```sh
BASE="paste-the-baseline-uuid-here"
CANDIDATE="paste-the-candidate-uuid-here"

./bin/ragre.mjs gate --baseline "$BASE" \
  --candidate "$CANDIDATE" --rules rules.json --json
echo $?
```

Remove `--json` to see a table. Run `npm link` if you prefer the global command `ragre gate`. The example file is `rules.json` in the project root. Copy the same JSON from the UI if you customized it. Saving rules in the browser does not rewrite the file.

| Exit code | Meaning | Next action |
| --- | --- | --- |
| 0 | Every rule passed. | Review the claims that regressed. |
| 1 | At least one rule failed. | Find the failed metric in checks and inspect both values. |
| 2 | Input, database or compatibility problem. | Check IDs, access, shared cutoffs, rules syntax and version. |

### 2. Use GitHub Actions

The example workflow is `.github/workflows/ragre-gate.example.yml`. On a repository with Actions enabled, add the repository Actions secret `RAGRE_READONLY_URL` with a least-privilege database URL. The runner must be able to reach that database. A hosted runner cannot use the PostgreSQL instance on your laptop through localhost.

Open **Actions → Retrieval gate → Run workflow**. Enter the baseline and candidate IDs. This template uses manual dispatch. To block merges, connect the command to your trusted candidate-producing pipeline and require the resulting check in branch protection.

**Access boundary.** The CLI can read public and single-user local runs in local mode, and public runs in hosted mode. It does not inherit a browser’s GitHub session. Keep database credentials out of workflow files and untrusted fork jobs.

## Connect an external search service

Choose **New run → No embedding model → External**. Enter your search URL. Supply an optional bearer token at review. Your service must already index the same corpus using the exact document IDs in the relevance labels.

### Request and response

RAGRE sends a POST request with JSON. For the second Help Desk question, the request body is

```json
{"query":"refund damaged","topK":10}
```

Return HTTP 200 and JSON in best-first order. This response would recover both relevant documents in the ideal order.

```json
{
  "results": [
    {"id":"d4","score":0.91},
    {"id":"d2","score":0.78}
  ]
}
```

- Use unique string IDs and finite numeric scores. Return at most Top K hits. The supplied array order determines rank.
- An unfamiliar ID counts as irrelevant. Check mismatched IDs if a service looks accurate in its own interface but scores poorly in RAGRE.
- An empty results array means a successful search with no hits. A timeout, invalid response, duplicate ID or rejected request produces a failed case.
- Hosted destinations must resolve to public HTTPS addresses. Redirects are refused. Search requests time out after 15 seconds, embedding requests after 45 seconds. The response limit is 4 MiB. Use a URL without credentials, query parameters or a fragment.

### Embedding APIs use a different contract

An embedding provider receives model and input fields at the base URL plus `/embeddings`. It returns a data array of indexed vectors. RAGRE performs the ranking. An external retriever returns document IDs and scores after doing its own ranking.

> Only send documents and queries to destinations you trust and have permission to use. Use a dedicated key or token field. Run names, dataset names and endpoint URLs are saved and must never contain credentials.

## Local setup

Install Node.js 24 LTS, npm and Docker with Compose v2. Open a terminal in the folder containing package.json. The first setup needs internet access for dependencies, PostgreSQL, dataset archives and local weights.

### Full setup

```sh
npm ci
npm run setup
npm start
```

Open <http://127.0.0.1:3000>. The setup builds the interface, starts PostgreSQL 17 with pgvector, creates the tables and verifies both BEIR archives against expected checksums. It seeds full-text and BM25 results, prepares MiniLM L6 on SciFact and runs dense and hybrid retrieval. CPU preparation can take longer than ten minutes.

If you already have PostgreSQL with pgvector, set `DATABASE_URL` in a local `.env` before setup. This skips starting Docker. The Compose defaults expose the database only on 127.0.0.1 port 55432.

### Faster start without model downloads

Use this sequence instead of the full setup if you want to try the practice exercise first.

```sh
npm ci
docker compose up -d --wait
npm run build
npm run seed
npm start
```

### Stop, restart and update

Stop the web server with Ctrl+C. Use `docker compose stop` to stop the local database without removing its volume. To return, run `docker compose up -d --wait` and `npm start`. After changing interface code or public files, run `npm run build` before restarting. Stop the worker before repeating setup or seeding.

### Check the installation

Open <http://127.0.0.1:3000/health> and look for “ok”. Run `npm test` for the default test suite. The README explains the separate database, ONNX and browser tests. Use an empty test database ending in `_test`. Never point integration tests at your working database.

## Hosting and privacy

Choose an access mode with `AUTH_MODE`. Copy `.env.example` to `.env` for local settings. Keep secrets, private uploads, database backups and cached model files out of Git.

| Mode | Who can act | Operating rule |
| --- | --- | --- |
| none | Anyone who can reach the server has the same local account. | Keep it on loopback or an owner-authenticated private network. Local endpoints are allowed. |
| demo | Visitors can read public records. | Seed the database before starting. No worker accepts visitor jobs. |
| github | Visitors can browse public runs. Signed-in users own private data and jobs. | Use HTTPS and a trusted reverse proxy. Local models and local reranking are disabled. |

### Configure GitHub sign-in

1. Register a GitHub OAuth app with the callback at your public origin followed by `/auth/callback`. Set `PUBLIC_URL` to the exact HTTPS origin with no trailing slash.
2. Supply `GITHUB_ID`, `GITHUB_SECRET` and a random `SESSION_SECRET` of at least 32 characters. Set `AUTH_MODE=github` and configure a separate hosted database.
3. Build and seed, then start behind one trusted TLS proxy. Check the forwarded protocol, anonymous read-only behaviour and isolation between two real accounts before launch.

GitHub OAuth requests read:user. PostgreSQL stores sessions. Cookies are secure, HTTP-only and SameSite=Lax. App sign-in is independent of permission to push code to a repository.

### Defaults and data rights

Hosted defaults allow 10,000 documents and 1,000 labelled queries per version, five private dataset versions per user and 20 jobs per user per database day. Embedding jobs consume the same daily allowance. See MAX_DOCS, MAX_QUERIES, MAX_DATASETS and MAX_RUNS in the environment example.

Hosted views withhold built-in claim text and document titles by default. The [BEIR paper](https://arxiv.org/html/2104.08663) and the mirror cards for [SciFact](https://huggingface.co/datasets/BeIR/scifact) and [NFCorpus](https://huggingface.co/datasets/BeIR/nfcorpus) differ on licensing. Verify the applicable rights before enabling SHOW_PUBLIC_TEXT, redistributing content or sending data to a provider.

## Behind the interface

The React interface calls a Node.js and Express API. Zod checks the run configuration. PostgreSQL holds the data, jobs and results. An in-process worker claims one job at a time and calls the selected retriever. The API responds with a job ID before the evaluation completes. The interface refreshes progress while work is active.

### What is stored

| Table | Purpose |
| --- | --- |
| datasets, docs, queries | File hashes, dataset counts, document text, query text and positive relevance grades. |
| models, vectors | Provider settings and vector dimensions. A vector belongs to a document, version, model and chunk configuration. |
| jobs | Run or embedding request, owner, configuration, progress, status and aggregate metrics. |
| cases | Per-query ranked IDs, scores, timing and any error. |
| gates, usage | Saved rules by owner and version, plus daily job counts. |

### API reference

| Method and path | Purpose |
| --- | --- |
| GET /api/state | Visible datasets, runs, models, embedding status, gates and limits. |
| POST /api/datasets | Submit multipart files with name and validate. Use validate=true to check without saving. |
| POST /api/models | Register an encoder by provider, name and optional base URL. |
| POST /api/check | Validate a configuration and return readiness, token estimate and total. |
| POST /api/jobs | Submit config plus key and confirm if required. Returns a job ID. |
| GET /api/runs/:id | Load a run, its metrics and saved cases. |
| GET /api/runs/:id/claim?q=ID | Load one claim, labels and ranked documents. URL-encode the query ID. |
| POST /api/jobs/:id/cancel | Cancel a queued or running job owned by the caller. |
| POST /api/gates/:dataset | Save a rule set against a dataset version ID. |

Replace colon-prefixed path components with full UUIDs. Write requests require the header `x-ragre: v2`. Hosted writes also require a signed-in session and the configured origin. The API key for an embedding provider is separate from application authentication.

## Troubleshooting and recovery

| Symptom | What to check |
| --- | --- |
| New run is disabled | Check the account menu. Anonymous demo users can inspect results. Sign in on a hosted instance or use a local workspace to run jobs. |
| Import fails | Read every reported line. Check UTF-8, JSONL syntax, duplicate IDs, real tabs, header spelling and missing references. |
| Dense or Hybrid is disabled | Go back to Model and select an embedding model. Prepare vectors for the same version and chunk settings. |
| Embeddings missing | Open Models and check the missing count. Run preparation again. It fills gaps using saved vectors where possible. |
| All searches are empty | Try a known query. Check full-text conjunctions, your external index and query handling. Inspect whether the adapter returned empty arrays. |
| Results look wrong | Check document IDs, label quality, grade scale, version hash and the query case. A successful empty list and an API error have different meanings. |
| Comparison rejected | Select two completed runs on the exact same version and labelled query set. Check whether required cutoffs exist in both runs. |
| Server restarted | Interrupted queued or running jobs are marked failed. Submit a new job and re-enter any key. |
| Another worker owns this database | Stop the duplicate server before running setup or seed. Each database supports one active worker. |
| Storage warning | The health endpoint warns at 70% of DB_LIMIT_MB. Back up before deleting data or increasing capacity. |

### Back up before deleting

Deleting a run also removes its cases. Deleting a private version removes documents, queries, vectors, jobs, results and gate rules for that version. A copy of the source ZIP cannot restore previous timings or run IDs.

For a local Compose database, use a protected path outside the repository and test restoration into a separate pgvector database. The backup contains private records.

```sh
docker compose exec -T db pg_dump -U ragre -Fc ragre > ../ragre.dump
```

**Before shipping a change**, record both run IDs, keep the version fixed, compare coverage and timing, inspect important regressions and save the exact gate rules used for the decision.
