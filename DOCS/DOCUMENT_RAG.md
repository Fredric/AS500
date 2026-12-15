# Document RAG: as500-docs and the knowledge_* MCP tools

The AI agent answers questions from the user's *My Documents*. The work is split
across two services:

- **as500-docs** (separate repo, `../as500-docs`) ingests uploaded files into
  `document_chunks` and serves retrieval over HTTP.
- **AS500** owns documents and folders and exposes retrieval to the agent as MCP
  tools. The agent decides what to search and writes the answer.

```
My Documents upload ─► documentService.enqueueIngest ─► as500-docs POST /v1/ingest ─► worker
                                                                                      │
                     document_chunks / pages / images (shared Postgres) ◄─────────────┘
                                   ▲
agent ─► MCP knowledge_search ─────┤ POST /v1/search/documents   (rewrite → hybrid → rerank)
         knowledge_find_nodes ─────┤ GET  /v1/search/nodes
         knowledge_get_page ───────┤ GET  /v1/pages/{item}/{page}
         knowledge_describe_node / knowledge_get_document / knowledge_get_chunk → AS500 DB directly
web UI  /docs-pages, /docs-images ─► proxied by server/src/index.ts to /v1/pages, /v1/image-file
```

Design and phase plan: [SPECS/Hierarchical RAG MCP Specification.md](../SPECS/Hierarchical%20RAG%20MCP%20Specification.md)
and [SPECS/Hierarchical RAG MCP TODO.md](../SPECS/Hierarchical%20RAG%20MCP%20TODO.md).

## Code

| Where | What |
|---|---|
| `server/src/app/mcp/knowledgeTools.ts` | The MCP tools (permission `documents:read`; `userId` comes from the token) |
| `server/src/app/services/docsApi.ts` | The only HTTP client for as500-docs: `/v1` prefix + `X-Docs-Ingest-Key` |
| `server/src/app/services/docsApi.types.ts` | **Generated** by as500-docs; don't edit |
| `server/src/app/services/documentService.ts` | Enqueues ingest on upload; refreshes folder embeddings on create/rename |
| `server/src/index.ts` | `/docs-pages` and `/docs-images` proxies for the UI |
| `server/src/monitor/` | Ingest monitor, including a search inspector |
| `tests/hierarchical-rag-ingest.spec.ts` | End-to-end test against running services |

When as500-docs changes its API, regenerate the types and typecheck:

```bash
cd ../as500-docs && python -m as500_docs.cli ts-types --out ../AS500/server/src/app/services/docsApi.types.ts
cd ../AS500/server && npx tsc --noEmit
```

## Configuration (AS500 server env)

| Variable | |
|---|---|
| `DOCS_API_URL` | `http://localhost:8080` (host dev) or `http://as500-docs:8080` (Docker; as500-docs joins AS500's network under that alias) |
| `DOCS_INGEST_KEY` | Shared secret; **must equal** `DOCS_INGEST_KEY` in as500-docs. Sent on every call. as500-docs trusts the `user_id` AS500 sends, so set this in any deployment where something other than AS500 can reach as500-docs. |
| `DOCS_MIN_RELEVANCE` | Optional floor (0..1) for `knowledge_search`. Leave unset unless `as500-docs eval` supports a value: correct answers from bilingual or form-like documents have scored as low as 0.02. |

as500-docs has its own `.env` (database, vLLM, Ollama, models); see its README.

## Running locally

```bash
cd ../AS500 && docker compose up -d postgres          # shared database (:5433)
cd ../as500-docs && docker compose up -d              # API :8080 + worker
# Parsing PDFs also needs vLLM (granite-docling) and Ollama; see as500-docs README.
```

Then upload a PDF in My Documents and watch `ingest_status` go to `ready` (the
ingest monitor shows the job and its result). Ask the agent about it; its trace should show
`knowledge_search`.

## Checking retrieval

```bash
cd ../as500-docs
python -m as500_docs.cli search "your question" --user-id 1
python -m as500_docs.cli eval evals/retrieval.json        # hit rate + MRR over a fixed question set
DOCS_INGEST_KEY=... ./test_prod.sh 1 "your question" http://localhost:8080   # health, auth and one search
```

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Tool error `as500-docs /search/documents returned 401` | `DOCS_INGEST_KEY` differs between AS500 and as500-docs, or is set in only one of them |
| `returned 404` on any route | as500-docs is older than 0.2.0 (no `/v1`); update it |
| `DOCS_API_URL is not configured` | Env var missing in the app container; recreate it |
| Search returns nothing for a folder | Documents not `ready`, or the wrong user; `folder_id` includes subfolders |
| First search slow (10–30 s) | Reranker and LLM loading; later searches take about 1–2 s |
| Correct document ranked low | Add the question to `evals/retrieval.json` and tune; see as500-docs `evals/README.md` |
