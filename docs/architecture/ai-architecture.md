# AI, Multilingual NLP & Attention Intelligence Architecture

## 1. Selected Model & Runtime

- **Inference Runtime:** `@huggingface/transformers` (`4.4.0`, Apache-2.0) executing quantized ONNX on CPU via `onnxruntime-node` (`1.31.1`).
- **Pinned Model:** `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (`dtype: 'q8'`, version `paraphrase-multilingual-MiniLM-L12-v2@q8`, Apache-2.0).
- **Dimensions:** `384`-dimensional L2-normalized embeddings.
- **Language Support:** 50+ languages including **English**, **Hindi (Devanagari)**, and **code-switched Hinglish**.
- **Why Chosen:** Runs locally on CPU with zero paid external API keys or data exfiltration, fits in ~321–492 MB RSS inside Node.js 24 & Docker (`node:24-slim`), and matches our 384-dim PostgreSQL vector schema.

## 2. Deterministic Preprocessing & Failure Behavior

- `preprocessEmbeddingText()` (`packages/embedding-engine/src/interfaces.ts`) applies Unicode `NFC` normalization, strips control characters, collapses whitespace, and bounds input to 512 characters while preserving English and Devanagari Unicode scripts.
- **No Silent Mock Fallback:** If the ONNX model is disabled (`AI_MODEL_DISABLED=true`), times out (`15_000ms`), or fails to load, `EmbeddingGenerator` throws `EmbeddingUnavailableError` and `MultilingualNotificationClassifier` returns `category: 'UNKNOWN'`, `urgency: 'unknown'`, `source: 'model_unavailable'`.

## 3. Multilingual Classification & Negation/Ambiguity Guards

`MultilingualNotificationClassifier` (`packages/embedding-engine/src/classifier.ts`) embeds incoming text and scores cosine similarity against multilingual prototype anchors across 9 actionable categories (`URGENT_TIME_SENSITIVE`, `DIRECT_REQUEST`, `MENTION`, `REVIEW_REQUEST`, `ASSIGNMENT`, `MEETING_RELATED`, `SECURITY_ALERT`, `GENERAL_UPDATE`, `INFORMATIONAL`), returning `UNKNOWN` when similarity `< 0.28`:

- **Negation Guards:** Phrases such as `"No urgent action is required"`, `"not urgent"`, `"koi jaldi nahi"`, or `"आवश्यकता नहीं"` downgrade urgency to `low` / `INFORMATIONAL`.
- **Deferral Guards:** Phrases such as `"tomorrow"`, `"next week"`, or `"kal"` downgrade immediate urgency unless a hard security/incident rule applies.
- **No Fake Probabilities:** Exposes raw cosine `similarityScore` and explicit `source` (`onnx_multilingual_prototype` vs `provider_metadata` vs `model_unavailable`).

## 4. Semantic Notification Clustering & pgvector

- **Database:** `pgvector/pgvector:pg15` in Docker Compose & CI, with additive migration `20270102000000_phase8_ai_clustering_embeddings` enabling `vector` (when supported), adding `Event.embedding`, `Event.embeddingVersion`, `Event.aiClassification`, `Event.clusterId`, and `NotificationCluster`.
- **Clustering (`AiIntelligenceService.enrichAndClusterEvent`):** Strictly scoped to `event.userId`. Combines provider group identity (`github:<repo>`, `slack:<channel>`) and cosine similarity (`>= 0.62` same group, `>= 0.78` cross-group), updating normalized cluster centroids while preserving all original `Event` rows.

## 5. Policy Integration & Privacy Boundaries

- `evaluateShadowPolicy` (`packages/shared/src/focus-report/policy.ts`) accepts `ml_model` `derivedSignals` (`AI_URGENCY_ADVISORY_DELIVER`) strictly **after** hard safety and user-preference rules (`NEVER_SUPPRESS_VIP`, `NEVER_SUPPRESS_SECURITY_ALERT`, `NEVER_SUPPRESS_PRIORITY_REPO`, `maxDelayDeadline`) in read-only shadow mode.
- **Privacy:** `analysisPaused: true` skips all AI enrichment and clustering; Redis embedding cache keys use SHA-256 hashes (never raw notification text); `GET /api/v1/users/me/export` includes `notificationClusters`; `DELETE /api/v1/users/me` cascades all clusters and embeddings.

## 6. Measured Evaluation & Performance (14-Item Multilingual Synthetic Benchmark)

Measured locally on Node.js 24 CPU with cached ONNX weights (`Xenova/paraphrase-multilingual-MiniLM-L12-v2@q8`):

- **Cold-start model load (from disk cache):** `1080 ms` (`~7606 ms` including initial Hugging Face Hub download)
- **Average inference latency:** `5.21 ms` per notification (`73 ms` total for 14 items)
- **Process RSS memory:** `321 MB` (up to `492 MB` peak during initial download/load)
- **Synthetic 14-item English/Hindi/Hinglish Accuracy:** `1.00` (`14/14`), `0/9` false negatives on important notifications, precision/recall/F1 = `1.00` across all 9 tested categories on the synthetic benchmark. _(Note: real-world production accuracy requires user feedback calibration over live traffic.)_
