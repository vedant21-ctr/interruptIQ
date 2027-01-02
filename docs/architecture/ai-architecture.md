# AI, Multilingual NLP & Attention Intelligence Architecture (Phase 8.1 Hardened)

## 1. Selected Model, Revision & Reproducibility

- **Inference Runtime:** `@huggingface/transformers` (`4.4.0`, Apache-2.0) executing quantized ONNX on CPU via `onnxruntime-node` (`1.31.1`) on Node.js 24 (`node:24-slim` in Docker).
- **Pinned Model:** `Xenova/paraphrase-multilingual-MiniLM-L12-v2`
- **Pinned Upstream Revision:** `2c4055b12046f11709e9df2c122e59ffbdc2f900` (`dtype: 'q8'`, version `paraphrase-multilingual-MiniLM-L12-v2@2c4055b1-q8`, Apache-2.0).
- **Dimensions:** `384`-dimensional L2-normalized embeddings.
- **Offline Deployment Preparation:** Set `HF_HOME=/app/.hf-cache` (pre-populated in Docker or mounted volume) and optionally `AI_LOCAL_FILES_ONLY=true` to disable runtime remote Hugging Face Hub downloads.

## 2. Inference Reliability & Cache Isolation

- **Bounded Concurrency & Queueing:** `EmbeddingGenerator` enforces `maxConcurrent = 2` and `maxQueueSize = 32`, rejecting overflow with `EmbeddingUnavailableError`.
- **Timeout & Slot Safety:** Timeout (`15_000ms`) covers **both** model initialization (`getExtractor()`) and inference, clears timers via `clearTimeout`, and releases the concurrency slot only after the underlying inference promise settles.
- **Honest Availability Reporting:** `getStatus().initialized` and `getStatus().available` remain `false` until model initialization actually succeeds.
- **Scoped Embedding Cache:** `EmbeddingCache` keys include `modelVersion`, `scope` (`user:<userId>` for private data vs `public:prototype` for static anchors), and SHA-256 of normalized text (`ttlSeconds = 3600`). Raw notification text is never stored in Redis keys or logs.

## 3. Multilingual Classification & Negation/Ambiguity Guards

- **Unicode-Safe Boundaries:** `classifier.ts` uses Unicode-safe boundary regexes (avoiding ASCII `\b` failures on Devanagari) and handles `"यह जरूरी नहीं है"`, `"अभी कार्रवाई की आवश्यकता नहीं है"`, `"कल समीक्षा करें"`, and `"Aaj urgent nahi hai"`.
- **Critical-Incident Safeguard:** Explicit critical outage/security patterns (`production outage`, `sev1`, `cve-...`, `प्रोडक्शन आउटेज`) are never silently downgraded by unrelated negation phrases (e.g., `"Ignore the previous message; this is a production outage"`).
- **Evidence Transparency:** `aiClassification.evidenceType` explicitly distinguishes `provider_metadata` (Slack/GitHub normalized metadata), `notification_text`, and `user_supplied` (manual events).

## 4. Transactional Clustering & `pgvector` Status

- **Transactional & Idempotent:** `AiIntelligenceService.enrichAndClusterEvent` runs inside `prisma.$transaction` with a per-user `pg_advisory_xact_lock(hashtext(userId))`, preventing lost updates on `memberCount`/`centroid`, skipping already-clustered events for the same `modelVersion`, and comparing only matching `modelVersion` centroids.
- **Deletion Reconciliation:** `EventRepository.deleteByIdAndUserId` recalculates `NotificationCluster.memberCount` and deletes empty clusters transactionally.
- **`pgvector` Status (Accurate Disclosure):** While `pgvector/pgvector:pg15` is used and `CREATE EXTENSION IF NOT EXISTS vector` runs in the Phase 8 migration, `Event.embedding` and `NotificationCluster.centroid` are stored as `DOUBLE PRECISION[]` arrays and scored in bounded per-user JavaScript (`take: 40`). Native `pgvector` `<=>` similarity search is **not implemented yet**.

## 5. Held-Out 156-Item Multilingual Evaluation (`packages/embedding-engine/eval/run-eval.mjs`)

Evaluated on 156 synthetic examples strictly separate from prototype anchors (no threshold tuning against the held-out set; synthetic metrics do not claim production accuracy):

- **Performance:** `coldStartMs = 3400 ms`, `avgWarmLatencyMs = 11.6 ms`, `rssMb = 292 MB`.
- **Overall Exact Accuracy:** `69.9%` (`0.699`), **Abstention (`UNKNOWN`) Rate:** `5.1%` (`8/156`).
- **Critical False Negatives (35 critical items):** AI = **`4/35`** vs. Deterministic keyword baseline = **`19/35`**.
  - _Exact Definition:_ `criticalTotal` counts benchmark examples labeled `critical: true` (production outages and critical security alerts). `aiCriticalFalseNegatives` counts how many of those critical examples were predicted with `urgency: 'low'` or `urgency: 'unknown'`.
  - _Exact Definition:_ `criticalTotal` counts benchmark examples labeled `critical: true` (production outages and critical security alerts). `aiCriticalFalseNegatives` counts how many of those critical examples were predicted with `urgency: 'low'` or `urgency: 'unknown'`.
- **By Language:** English (`108`): `0.704` | Hindi (`24`): `0.833` | Hinglish (`21`): `0.524` | Other/short (`3`): `0.667`.
- **Per-Category F1:** `SECURITY_ALERT` (`0.848`), `MEETING_RELATED` (`0.813`), `INFORMATIONAL` (`0.788`), `GENERAL_UPDATE` (`0.743`), `MENTION` (`0.710`), `ASSIGNMENT` (`0.695`), `REVIEW_REQUEST` (`0.666`), `DIRECT_REQUEST` (`0.588`), `URGENT_TIME_SENSITIVE` (`0.558`), `UNKNOWN` (`0.556`).
