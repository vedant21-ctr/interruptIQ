import { EmbeddingService } from './service';
import {
  cosineSimilarity,
  EmbeddingUnavailableError,
  PINNED_EMBEDDING_MODEL_VERSION,
  preprocessEmbeddingText,
} from './interfaces';

export type NotificationCategory =
  | 'URGENT_TIME_SENSITIVE'
  | 'DIRECT_REQUEST'
  | 'MENTION'
  | 'REVIEW_REQUEST'
  | 'ASSIGNMENT'
  | 'MEETING_RELATED'
  | 'SECURITY_ALERT'
  | 'GENERAL_UPDATE'
  | 'INFORMATIONAL'
  | 'UNKNOWN';

export type ClassificationSource =
  'onnx_multilingual_prototype' | 'provider_metadata' | 'model_unavailable';

export interface MultilingualClassificationResult {
  category: NotificationCategory;
  urgency: 'low' | 'medium' | 'high' | 'critical' | 'unknown';
  intent: 'request' | 'question' | 'incident' | 'fyi' | 'unknown';
  source: ClassificationSource;
  modelVersion: string;
  similarityScore: number | null;
  negationDetected: boolean;
  deferredTimeDetected: boolean;
  explanation: string;
}

const PROTOTYPE_ANCHORS: Record<Exclude<NotificationCategory, 'UNKNOWN'>, string[]> = {
  URGENT_TIME_SENSITIVE: [
    'Production outage emergency urgent fix needed immediately ASAP blocker',
    'Aaj deploy karna hai urgent production issue please check ASAP',
    'तुरंत प्रोडक्शन आउटेज ठीक करें अभी बहुत जरूरी है',
  ],
  DIRECT_REQUEST: [
    'Please review this document and send me your feedback before 5 PM today',
    'Can you please check this configuration and confirm today',
    'कृपया आज शाम तक इसकी जांच करके बताएं',
  ],
  MENTION: [
    'Hey @dev you were mentioned in a comment thread about the API schema',
    'Mentioned you in the discussion thread for your input',
    'चर्चा थ्रेड में आपका उल्लेख किया गया है',
  ],
  REVIEW_REQUEST: [
    'Pull request review requested on repository changes approve merge',
    'Please review this pull request PR changes today',
    'कृपया इस पुल रिक्वेस्ट की समीक्षा करें',
  ],
  ASSIGNMENT: [
    'You were assigned to issue ticket bug task owner',
    'Assigned this issue to you for implementation',
    'यह कार्य और टिकट आपको सौंपा गया है',
  ],
  MEETING_RELATED: [
    'Calendar meeting invite reminder standup sync starting soon in 10 minutes',
    'Team standup call zoom meeting rescheduled to 3 PM',
    'टीम मीटिंग और सिंक कॉल 10 मिनट में शुरू होगी',
  ],
  SECURITY_ALERT: [
    'Dependabot critical security vulnerability CVE alert detected in repository',
    'Security alert unauthorized access token leak detected',
    'सुरक्षा चेतावनी गंभीर भेद्यता पाई गई है',
  ],
  GENERAL_UPDATE: [
    'Repository branch merged build workflow completed CI status update',
    'Subscribed repository activity issue state changed to closed',
    'रिपॉजिटरी बिल्ड और स्टेटस अपडेट पूरा हुआ',
  ],
  INFORMATIONAL: [
    'No urgent action is required weekly newsletter FYI summary notes',
    'FYI for your information only no action needed read later',
    'केवल जानकारी के लिए किसी तुरंत कार्रवाई की आवश्यकता नहीं है',
  ],
};

// Unicode-safe boundary helpers (JS \b fails on non-Latin scripts such as Devanagari)
const U_START = '(?:^|[\\s,.;:!?()\\[\\]"\'/-])';
const U_END = '(?:$|[\\s,.;:!?()\\[\\]"\'/-])';

const NEGATION_URGENCY_PATTERNS = [
  new RegExp(`${U_START}no\\s+urgent${U_END}`, 'i'),
  new RegExp(`${U_START}not\\s+urgent${U_END}`, 'i'),
  new RegExp(`${U_START}non[-\\s]?urgent${U_END}`, 'i'),
  new RegExp(
    `${U_START}no\\s+(?:immediate\\s+)?action\\s+(?:is\\s+)?(?:required|needed)${U_END}`,
    'i'
  ),
  new RegExp(`${U_START}fyi\\s+only${U_END}`, 'i'),
  new RegExp(`${U_START}(?:koi\\s+jaldi\\s+nahi|urgent\\s+nahi\\s+hai)${U_END}`, 'i'),
  new RegExp(`${U_START}(?:जरूरी\\s+नहीं|आवश्यकता\\s+नहीं|जरूरत\\s+नहीं)${U_END}`, 'u'),
];

const DEFERRED_TIME_PATTERNS = [
  new RegExp(
    `${U_START}(?:tomorrow|next\\s+week|no\\s+rush|whenever\\s+you\\s+have\\s+time)${U_END}`,
    'i'
  ),
  new RegExp(`${U_START}kal(?:\\s+(?:dekh|check|kar|review))?${U_END}`, 'i'),
  new RegExp(`${U_START}(?:कल|अगले\\s+सप्ताह)${U_END}`, 'u'),
];

// Explicit critical-incident / security phrases that must NOT be downgraded by unrelated negation
const POSITIVE_CRITICAL_INCIDENT_PATTERNS = [
  new RegExp(
    `${U_START}(?:production\\s+outage|service\\s+down|sev[-\\s]?[01]|data\\s+breach|security\\s+(?:alert|incident|vulnerability)|cve-\\d{4}-\\d+)${U_END}`,
    'i'
  ),
  new RegExp(`${U_START}(?:प्रोडक्शन\\s+आउटेज|सुरक्षा\\s+चेतावनी)${U_END}`, 'u'),
];

export class MultilingualNotificationClassifier {
  private readonly embeddingService: EmbeddingService;
  private prototypeVectorsPromise: Promise<
    Array<{ category: Exclude<NotificationCategory, 'UNKNOWN'>; vectors: number[][] }>
  > | null = null;

  constructor(embeddingService: EmbeddingService) {
    this.embeddingService = embeddingService;
  }

  private async getPrototypeVectors() {
    if (!this.prototypeVectorsPromise) {
      this.prototypeVectorsPromise = (async () => {
        const entries = Object.entries(PROTOTYPE_ANCHORS) as Array<
          [Exclude<NotificationCategory, 'UNKNOWN'>, string[]]
        >;
        const result: Array<{
          category: Exclude<NotificationCategory, 'UNKNOWN'>;
          vectors: number[][];
        }> = [];
        for (const [category, texts] of entries) {
          const vectors: number[][] = [];
          for (const text of texts) {
            vectors.push(
              await this.embeddingService.getEmbedding(text, { scope: 'public:prototype' })
            );
          }
          result.push({ category, vectors });
        }
        return result;
      })().catch((err) => {
        this.prototypeVectorsPromise = null;
        throw err;
      });
    }
    return this.prototypeVectorsPromise;
  }

  async classify(text: string, cacheScope?: string): Promise<MultilingualClassificationResult> {
    const cleaned = preprocessEmbeddingText(text);
    const modelVersion = this.embeddingService.getVersion() || PINNED_EMBEDDING_MODEL_VERSION;

    if (!cleaned || cleaned.length < 3) {
      return {
        category: 'UNKNOWN',
        urgency: 'unknown',
        intent: 'unknown',
        source: 'onnx_multilingual_prototype',
        modelVersion,
        similarityScore: null,
        negationDetected: false,
        deferredTimeDetected: false,
        explanation: 'Insufficient text to classify reliably.',
      };
    }

    const negationDetected = NEGATION_URGENCY_PATTERNS.some((re) => re.test(cleaned));
    const deferredTimeDetected = DEFERRED_TIME_PATTERNS.some((re) => re.test(cleaned));
    const positiveCriticalDetected = POSITIVE_CRITICAL_INCIDENT_PATTERNS.some((re) =>
      re.test(cleaned)
    );

    try {
      const [inputVector, prototypes] = await Promise.all([
        this.embeddingService.getEmbedding(cleaned, {
          scope: cacheScope || 'public:prototype',
        }),
        this.getPrototypeVectors(),
      ]);

      const scores = prototypes
        .map((group) => {
          const maxSim = Math.max(...group.vectors.map((v) => cosineSimilarity(inputVector, v)));
          return { category: group.category, score: maxSim };
        })
        .sort((a, b) => b.score - a.score);

      let top = scores[0];
      if (!top || top.score < 0.28) {
        return {
          category: 'UNKNOWN',
          urgency: 'unknown',
          intent: 'unknown',
          source: 'onnx_multilingual_prototype',
          modelVersion,
          similarityScore: top ? Number(top.score.toFixed(4)) : null,
          negationDetected,
          deferredTimeDetected,
          explanation: 'Semantic similarity below confidence threshold; marked UNKNOWN.',
        };
      }

      // Never downgrade explicit critical security/outage signals due to unrelated negation
      if (positiveCriticalDetected) {
        if (top.category !== 'SECURITY_ALERT') {
          top = { category: 'URGENT_TIME_SENSITIVE', score: top.score };
        }
      } else if (
        negationDetected &&
        top.category !== 'SECURITY_ALERT' &&
        (top.category === 'URGENT_TIME_SENSITIVE' || top.category === 'DIRECT_REQUEST')
      ) {
        top = { category: 'INFORMATIONAL', score: top.score };
      } else if (deferredTimeDetected && top.category === 'URGENT_TIME_SENSITIVE') {
        top = { category: 'DIRECT_REQUEST', score: top.score };
      }

      const urgencyMap: Record<
        Exclude<NotificationCategory, 'UNKNOWN'>,
        MultilingualClassificationResult['urgency']
      > = {
        SECURITY_ALERT: 'critical',
        URGENT_TIME_SENSITIVE: positiveCriticalDetected
          ? 'critical'
          : negationDetected
            ? 'low'
            : deferredTimeDetected
              ? 'medium'
              : 'high',
        DIRECT_REQUEST: deferredTimeDetected ? 'medium' : 'high',
        REVIEW_REQUEST: deferredTimeDetected ? 'medium' : 'high',
        ASSIGNMENT: 'medium',
        MENTION: 'medium',
        MEETING_RELATED: 'medium',
        GENERAL_UPDATE: 'low',
        INFORMATIONAL: 'low',
      };

      const intentMap: Record<
        Exclude<NotificationCategory, 'UNKNOWN'>,
        MultilingualClassificationResult['intent']
      > = {
        SECURITY_ALERT: 'incident',
        URGENT_TIME_SENSITIVE: 'incident',
        DIRECT_REQUEST: 'request',
        REVIEW_REQUEST: 'request',
        ASSIGNMENT: 'request',
        MENTION: 'question',
        MEETING_RELATED: 'fyi',
        GENERAL_UPDATE: 'fyi',
        INFORMATIONAL: 'fyi',
      };

      return {
        category: top.category,
        urgency: urgencyMap[top.category],
        intent: intentMap[top.category],
        source: 'onnx_multilingual_prototype',
        modelVersion,
        similarityScore: Number(top.score.toFixed(4)),
        negationDetected,
        deferredTimeDetected,
        explanation: positiveCriticalDetected
          ? `Classified as ${top.category} (critical incident safeguard preserved).`
          : negationDetected
            ? `Classified as ${top.category} (negated urgency phrase detected).`
            : deferredTimeDetected
              ? `Classified as ${top.category} (deferred timeframe detected).`
              : `Classified as ${top.category} via ONNX multilingual embedding similarity (${top.score.toFixed(2)}).`,
      };
    } catch (err: any) {
      const reason =
        err instanceof EmbeddingUnavailableError
          ? err.message
          : err?.message || 'ONNX model unavailable';
      return {
        category: 'UNKNOWN',
        urgency: 'unknown',
        intent: 'unknown',
        source: 'model_unavailable',
        modelVersion,
        similarityScore: null,
        negationDetected,
        deferredTimeDetected,
        explanation: `Model unavailable: ${reason}`,
      };
    }
  }
}
