# AI, ML & NLP Audit

**Scope:** `packages/ai-core`, `packages/embedding-engine`, `apps/api/src/modules/{decision,retrieval,critic}`, `packages/shared/src/focus-report`

## 1. Component Reality Matrix

| Component                                 | Implementation Type                        | Connected to App?                     | Tested?                          | Deterministic? | Production-Ready?             |
| ----------------------------------------- | ------------------------------------------ | ------------------------------------- | -------------------------------- | -------------- | ----------------------------- |
| `packages/ai-core` (`evaluateHeuristics`) | Deterministic `if` rules                   | **No** (unused by `apps/api`)         | 0 tests                          | Yes            | Prototype only                |
| `packages/ai-core/python`                 | Legacy FastAPI + OpenAI script             | **No**                                | 0 tests                          | No             | Legacy artifact               |
| `apps/api` Decision Engine                | Deterministic rule matching + priority map | **Yes** (`POST /decision/evaluate`)   | Skipped (`!userId` bug)          | Yes            | Partial (no ML/NLP)           |
| `apps/api` `DecisionExplanation`          | Template narrative + static weights        | **Yes**                               | Skipped                          | Yes            | Placeholder attributions      |
| `packages/embedding-engine`               | 384-dim word-shingle hash vector           | **Yes** (`memory` & `retrieval`)      | 0 unit tests                     | Yes            | **No** (not semantic ML)      |
| `@xenova/transformers` support            | Optional dynamic import                    | **No** (not in `package.json`)        | No                               | N/A            | Silently falls back           |
| `packages/shared` Focus Report            | Deterministic rules + replay metrics       | **Yes** (`focus-report`)              | 10 unit + 33 API tests           | Yes            | v0 shadow mode only           |
| `apps/api` `CriticService`                | Prompt builder + `Mock`/`OpenAI`/`Ollama`  | **Yes** (`POST /critic/evaluate`)     | Skipped (`!userId` bug)          | Mock only      | **No** (silent mock fallback) |
| Calibration Analysis                      | Statistical count/threshold buckets        | **Yes** (`GET /calibration-analysis`) | Tested in `focus-report.test.ts` | Yes            | Good v0 foundation            |

## 2. Key Findings

1. **No Real Machine Learning or NLP in Production Path:**
   - Urgency detection in `slack.normalizer.ts:13` is an 8-keyword uppercase substring check (`URGENT`, `ASAP`, `BLOCKER`, `CRITICAL`, `EMERGENCY`, `SEV-1`, `SEV1`, `P0`).
   - Decision evaluation in `decision.service.ts` is pure rule matching (`RuleEngine`) + `PriorityCalculator`.
   - There is no multilingual NLP, no learned personalization model, and no notification clustering.
2. **Misleading Embedding Version & Silent Fallback:**
   - `EmbeddingGenerator` (`packages/embedding-engine/src/generator.ts:4`) sets `version = 'bge-small-en-v1.5-local'` and attempts `import('@xenova/transformers')` in the constructor without awaiting it. Because `@xenova/transformers` is not installed, every embedding is actually a bag-of-words shingle hash (`generateDeterministicVector`), not a BGE transformer embedding.
3. **Silent Mock Fallback in LLM Critic:**
   - `OpenAIProvider` (`critic.providers.ts:76-123`) falls back to `MockProvider` if `OPENAI_API_KEY` is missing or any network/JSON error occurs.
   - `OllamaProvider` (`critic.providers.ts:126-162`) falls back to `MockProvider` on any error.
   - `App.tsx:253` and `useRealtimeData.ts:248` explicitly pass `provider: 'mock'`.
   - Callers receive a `200`/`201` evaluation with no indicator that a mock was substituted for a real LLM.
4. **Vector Storage & Retrieval:**
   - Embeddings are stored as `Float[]` in PostgreSQL (`MemoryEpisode.embedding`) and ranked in Node.js memory (`RankingService`), with no `pgvector` index.
