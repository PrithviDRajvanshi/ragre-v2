# RAGRE v2

RAGRE measures how well a retrieval system ranks labelled documents. It saves the configuration, ranked hits and timings of each run. Open a claim to see which documents were missed, compare compatible runs or gate a build with the CLI. Answer generation and model training are outside its scope.

## User manual

[Read the illustrated manual](MANUAL.md) or [download the PDF](public/RAGRE-V2-Manual.pdf). Import the [Help Desk practice dataset](public/examples/help-desk.zip) to run two short evaluations without an API key. The guide walks through the results claim by claim.

## Ten-minute quick start

Use Node.js 24 LTS, npm and Docker Compose v2. Allow outbound access to npm, Docker Hub, TU Darmstadt and Hugging Face. Start in the directory containing package.json.

```sh
npm ci
npm run setup
npm start
```

Open <http://127.0.0.1:3000>. Setup starts PostgreSQL 17 with pgvector on loopback port 55432, builds the interface, applies the schema and imports both BEIR archives. It runs full-text and BM25 on each dataset, prepares SciFact with MiniLM L6 and runs dense and hybrid retrieval. The initial model download and embedding pass can exceed ten minutes on a CPU. Subsequent setup runs reuse saved vectors and completed seed jobs. Stop the server before setup or seeding.

For the quick route without model downloads, run these after `npm ci` instead of the full setup.

```sh
docker compose up -d --wait
npm run build
npm run seed
npm start
```

1. Open **New run**, choose SciFact and continue with no embedding model. Choose BM25, keep top K at 10 and start.
2. Open a result to inspect the ranked list and its relevance labels. Use **Compare** to choose a baseline and candidate, then inspect the improved and regressed claims.
3. In **Models**, select a dataset version. Prepare document vectors before starting a dense or hybrid run. Each chunk configuration needs its own vectors.
4. Use **Datasets → Import dataset** for private data. The in-app **Manual** includes a minimal example.

The local database uses a named volume. For an existing PostgreSQL instance with permission to enable pgvector, set DATABASE_URL and setup will skip Docker. Copy .env.example to .env for overrides. The npm configuration selects the CPU runtime. If your npm version ignores that option, set ONNXRUNTIME_NODE_INSTALL_CUDA=skip before installing. With an HTTP proxy and Node 24, set NODE_USE_ENV_PROXY=1 for downloads. Archives can also be placed in .cache/scifact.zip and .cache/nfcorpus.zip, with the SHA-256 checksums in server/catalog.ts.

## Data contract

Upload three UTF-8 files together or as one ZIP. Each line of corpus.jsonl has a string _id, title and text. Each line of queries.jsonl has a string _id and text. The tab-separated qrels/test.tsv header is `query-id`, `corpus-id`, `score`. Scores must be finite and between 0 and 100. Positive grades count as relevant. The validator reports malformed lines, duplicates and missing references. It lists unlabelled queries separately and excludes them from evaluation. File limits are 32 MiB per upload part and 64 MiB for selected unpacked entries.

A version uses SHA-256 over the file names, lengths and bytes in fixed order. Identical bytes reuse the same version within an account. Reimport under the same name after editing a file to create another version. Deleting a private version cascades to documents, vectors, labels, jobs, cases and gate rules.

## How it runs

```mermaid
flowchart LR
  UI[React and Vite] --> API[Express and Zod]
  API --> DB[(PostgreSQL and pgvector)]
  DB --> Worker[In-process job worker]
  Worker --> Search[Local retrieval or HTTP adapter]
  Search --> Scores[Per-query metrics]
  Scores --> DB
  DB --> CLI[Gate CLI]
```

A single worker holds a PostgreSQL advisory lock and claims jobs with FOR UPDATE SKIP LOCKED. It persists each case and its progress together. Cancellation is cooperative between queries or batches. Startup fails interrupted work explicitly because credentials cannot be recovered. Create a new run to retry. Repeating embedding preparation fills missing vectors. Ranking ties use document IDs. External results preserve provider ordering.

- **Full-text** uses PostgreSQL English websearch_to_tsquery and ts_rank_cd with a GIN index. Its conjunction semantics can return very few hits on long claims.
- **BM25** uses Unicode letter and number tokens, unique query terms, k1 = 1.2 and b = 0.75.
- **Dense** uses exact pgvector cosine similarity on up to 20,000 documents. Local Transformers.js feature extraction tries q8 and falls back to fp32, mean pools and normalizes. Check the model's tokenizer, context limit, pooling and prompt requirements. Mutable model names and provider updates can change results.
- **Hybrid** fuses up to max(50, K) hits per component. Each ranking contributes 1 / (c + rank) with default c = 60. Inspect the component ranks in the claim drawer.
- **Chunks** use Unicode characters with overlap. The best chunk scores each document. Local reranking applies Xenova/ms-marco-MiniLM-L-6-v2 to up to 50 whole candidate documents truncated to the model window. Latency includes this stage and its mean time is also recorded separately.
- **External retrieval** posts `{"query":"text","topK":10}` and accepts `{"results":[{"id":"d1","score":0.9}]}` in rank order. Supply an optional bearer token. Duplicate IDs or oversized lists fail the case. Unknown IDs are treated as irrelevant. The service must index the same corpus independently.
- **Embedding API** takes an OpenAI-compatible base URL ending in the version path, for example https://api.openai.com/v1. RAGRE appends /embeddings. Documents go to that provider during preparation, queries during evaluation. Tokens are estimated as characters divided by four. Cost depends on the provider. Use the dedicated key field. Never put secrets in names, URLs or query text.

## Metrics

For a cutoff k and positive relevance set R, recall is hits / |R| and precision is hits / k. Reciprocal rank is 1 / first relevant rank or zero on a successful miss. MRR is its mean. DCG sums (2^grade − 1) / log2(rank + 1) through k. nDCG divides by ideal DCG. Metrics average successful labelled queries. p50 and p95 are nearest-rank successful search times in milliseconds. Error rate is failed attempts divided by all attempts.

An entirely empty or failed run has no aggregate score. A partially failed run retains its error rate. Inspect unscored cases and enforce an error limit when comparing runs with different coverage. Comparison requires the same version and query IDs. Absolute change is candidate minus baseline. Relative change divides that by the baseline and is undefined for zero. Claim movement uses reciprocal rank with a 1e-9 tolerance.

## Gate a build

Copy run IDs from **Configuration and all metrics**. Edit rules.json for the dataset. The CLI reads the database selected by DATABASE_URL and checks local and public runs in local mode, or public runs in hosted mode. Use a restricted read-only database role for CI.

```sh
./bin/ragre.mjs gate --baseline "$BASE" --candidate "$CANDIDATE" --rules rules.json --json
```

Use `npm link` if you want the `ragre` command on PATH. Exit 0 means all rules passed, 1 identifies a failed gate, and 2 means invalid inputs, missing metrics or incompatible results. The rules support min, max, max_drop in absolute units and max_increase_pct relative to baseline. At zero baseline the latter permits no positive increase. UI rules are saved per account and dataset version. Keep the corresponding rules file under version control for CI.

.github/workflows/ragre-gate.example.yml supports manual dispatch with two run IDs and the RAGRE_READONLY_URL repository secret. For a required PR check, produce the candidate run in your trusted CI pipeline and invoke the same command using its ID. Keep secrets away from untrusted fork jobs.

## Vercel and Neon

For personal workspaces, use a Vercel project with a dedicated Neon Postgres database in the same region. The Vercel function runs a submitted job in the background with `waitUntil`. It uses the submitting process so an embedding provider key stays in memory. Keep the persistent Node worker for large evaluations, local ONNX models and reranking.

1. Import the repository in Vercel. The build command, static output directory and function routes are in `vercel.json`. Use Node 24 and leave Fluid Compute enabled.
2. In the production environment, set `DATABASE_URL_UNPOOLED` to the direct TLS connection string for the new Neon database. The build role needs permission to create the vector extension. A transaction pooler cannot guarantee the session used by temporary tables and advisory locks.
3. Set `AUTH_MODE=owner`. Generate two separate secrets with `openssl rand -hex 32`. Save one as `SESSION_SECRET` and the other as `RAGRE_OWNER_KEY`. Store the owner key in a password manager. Keep both secrets and the database connection out of source control. To revoke all active sessions when rotating an owner key, rotate the session secret too.
4. Set `PUBLIC_URL` to your HTTPS origin without a trailing slash. To offer Google, enable Google in Neon Auth and trust the production origin. Set `NEON_AUTH_BASE_URL` to the branch authentication endpoint including the database and `/auth`. For GitHub, register a GitHub OAuth application with callback `PUBLIC_URL/auth/callback` and add `GITHUB_ID` and `GITHUB_SECRET`. Redeploy to pick up configuration changes. Keep the owner key private. The two providers use separate accounts, even when their email addresses match.
5. A production build creates missing tables and seeds two evaluations of the bundled Help Desk example. It leaves private records and active jobs alone. Preview builds skip setup. Use a separate initialized test database for previews.
6. Check `/health` and `/api/state`. Visitors can run the in-browser exercise at `/#try`. Open `/#login` to sign in with a configured provider, or `/#owner` for the original private owner workspace. The owner account only has access to its own workspace and public samples.
7. Choose **Datasets → Import dataset** and upload a BEIR ZIP. In **Models**, add an OpenAI-compatible embedding API or select **Connect RAG bot** to supply a retrieval endpoint. Compare runs on the same dataset version. On a finished run, **Share report → Create public link** publishes the chosen title, strategy, depth, counts, completion status and aggregate metrics. **Manage public report → Revoke link** ends access. Anyone with a link can save a copy before revocation.

The browser limits hosted uploads to 4.4 MB total to allow multipart overhead. Jobs check a 230-second budget between queries and batches to leave time for network requests within the 300-second function limit. A terminated job is marked failed when the owner reloads after six minutes. Start a new run to retry. Run `npm run build:vercel` followed by `node tests/hosted.mjs` and `node tests/social.mjs` with `TEST_DATABASE_URL` set to a separate database ending in `_test` to check initialization, sign-in, access controls and evaluation.

## Hosting and operations

- **none** is single-user mode. Bind only to loopback or an owner-authenticated private network. Anyone with access can compute, delete local data and target local endpoints.
- **demo** exposes seeded public records read-only. Use a dedicated database, run the quick seed steps and start with AUTH_MODE=demo.
- **github** uses GitHub OAuth with read:user. Set GITHUB_ID, GITHUB_SECRET, PUBLIC_URL without trailing slash and a random SESSION_SECRET of at least 32 characters. Register PUBLIC_URL/auth/callback. Deploy behind one trusted HTTPS proxy that sets the forwarded protocol. Session cookies are signed, secure, HTTP-only and SameSite=Lax. Use separate databases for local and hosted installations.
- Defaults for hosted use are 10,000 documents and 1,000 labelled queries per version, five private dataset versions and 20 jobs per account per UTC day. These are configurable choices. Hosted models and adapters require public HTTPS destinations. Validated addresses are pinned for each request, redirects are refused and response size is capped at 4 MiB. Search timeout is 15 seconds and embedding timeout is 45 seconds. Keys only live in memory during the job. Apply independent outbound network filtering, rate limits and resource controls before public use.
- GET /health reports database bytes and warns at 70% of DB_LIMIT_MB. Logs are JSON with request or job IDs. For Compose backups, run `docker compose exec -T db pg_dump -U ragre -Fc ragre > ragre.dump`. Encrypt backups and test restores with pg_restore into a separate pgvector database. Exclude backups from Git. Keep production secrets outside the repository.

## Verification

```sh
npm test
docker compose exec -T db createdb -U ragre ragre_test
TEST_DATABASE_URL=postgres://ragre:ragre@127.0.0.1:55432/ragre_test TEST_ONNX=1 npm test
CHROMIUM_PATH=/usr/bin/chromium npm run test:browser
```

Use a dedicated empty database ending in _test for the worker suite. The browser test expects a seeded local instance. It imports a private fixture, runs BM25, inspects a claim and deletes the fixture. Set CHROMIUM_PATH to your browser or install Playwright Chromium.

## Sources and limits

The [BEIR paper](https://arxiv.org/html/2104.08663) reports BM25 nDCG@10 of 0.665 for SciFact and 0.325 for NFCorpus. The initial local runs here measured 0.6617 and 0.3081 respectively. This is a scale check. Tokenization and graded gain conventions can differ across implementations. Results apply only to their corpus, test split, configuration and hardware. Concurrent workloads and model cold starts affect timing.

The [BEIR catalogue](https://github.com/beir-cellar/beir) supplies the archive links. The paper lists [SciFact](https://github.com/allenai/scifact) as CC BY-NC 2.0 and identifies no original licence for [NFCorpus](https://www.cl.uni-heidelberg.de/statnlpgroup/nfcorpus/). The [SciFact](https://huggingface.co/datasets/BeIR/scifact) and [NFCorpus](https://huggingface.co/datasets/BeIR/nfcorpus) mirror cards label both CC BY-SA 4.0. No corpus text or model weights are bundled. Hosted views withhold built-in query text and titles by default. Verify rights before enabling SHOW_PUBLIC_TEXT, using third-party services or redistributing content. Review upstream model licences too.

This beta builds on [RAGRE v1](https://github.com/PrithviDRajvanshi/RAGRE). See LICENSE for the code licence. Test live OAuth providers, provider billing, network controls and data rights in your own environment before a public rollout.


## Maintain the manual

Edit MANUAL.md and the screenshots in docs/images. With Pandoc and Playwright Chromium installed, run `node scripts/manual.mjs` from the repository root. Set CHROMIUM_PATH if using a system browser. Review the PDF in public/ and run `npm run build` to refresh the downloads in the app.
