import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EmbeddingCache,
  EmbeddingGenerator,
  EmbeddingService,
  MultilingualNotificationClassifier,
} from '../dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const datasetPath = path.join(__dirname, 'dataset.json');
const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));

function deterministicBaselineUrgency(text) {
  const lower = text.toLowerCase();
  if (/(urgent|asap|blocker|critical|outage|security|cve)/.test(lower)) {
    return 'high';
  }
  return 'low';
}

const tLoadStart = performance.now();
const gen = new EmbeddingGenerator({ inferenceTimeoutMs: 30_000 });
const svc = new EmbeddingService(gen, new EmbeddingCache(512));
const clf = new MultilingualNotificationClassifier(svc);

// Measure cold start via first inference
await clf.classify('warmup initialization');
const coldStartMs = gen.getStatus().coldStartMs ?? Math.round(performance.now() - tLoadStart);

const results = [];
const tInfStart = performance.now();
for (const item of dataset) {
  const pred = await clf.classify(item.text, 'eval:benchmark');
  const baselineUrgency = deterministicBaselineUrgency(item.text);
  results.push({
    ...item,
    predicted: pred.category,
    urgency: pred.urgency,
    baselineUrgency,
  });
}
const totalInfMs = Math.round(performance.now() - tInfStart);

const categories = [...new Set(dataset.map((d) => d.expected))];
const perCategory = {};
for (const cat of categories) {
  const tp = results.filter((r) => r.expected === cat && r.predicted === cat).length;
  const fp = results.filter((r) => r.expected !== cat && r.predicted === cat).length;
  const fn = results.filter((r) => r.expected === cat && r.predicted !== cat).length;
  const precision = tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(3)) : 0;
  const recall = tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(3)) : 0;
  const f1 =
    precision + recall > 0 ? Number(((2 * precision * recall) / (precision + recall)).toFixed(3)) : 0;
  perCategory[cat] = { count: tp + fn, tp, fp, fn, precision, recall, f1 };
}

const byLanguage = {};
for (const lang of [...new Set(dataset.map((d) => d.lang))]) {
  const subset = results.filter((r) => r.lang === lang);
  const exact = subset.filter((r) => r.predicted === r.expected).length;
  byLanguage[lang] = {
    count: subset.length,
    exactAccuracy: Number((exact / subset.length).toFixed(3)),
  };
}

const criticalItems = results.filter((r) => r.critical);
const criticalFalseNegatives = criticalItems.filter(
  (r) => r.urgency === 'low' || r.urgency === 'unknown'
);
const baselineCriticalFalseNegatives = criticalItems.filter(
  (r) => r.baselineUrgency === 'low'
);

const abstentions = results.filter((r) => r.predicted === 'UNKNOWN').length;
const exactMatches = results.filter((r) => r.predicted === r.expected).length;

// Confusion matrix (expected -> predicted counts)
const confusionMatrix = {};
for (const r of results) {
  confusionMatrix[r.expected] = confusionMatrix[r.expected] || {};
  confusionMatrix[r.expected][r.predicted] = (confusionMatrix[r.expected][r.predicted] || 0) + 1;
}

console.log(
  JSON.stringify(
    {
      datasetSize: dataset.length,
      coldStartMs,
      totalInfMs,
      avgWarmLatencyMs: Number((totalInfMs / dataset.length).toFixed(2)),
      rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      overallExactAccuracy: Number((exactMatches / dataset.length).toFixed(3)),
      abstentionCount: abstentions,
      abstentionRate: Number((abstentions / dataset.length).toFixed(3)),
      criticalTotal: criticalItems.length,
      aiCriticalFalseNegatives: criticalFalseNegatives.length,
      baselineCriticalFalseNegatives: baselineCriticalFalseNegatives.length,
      byLanguage,
      perCategory,
      confusionMatrix,
    },
    null,
    2
  )
);
