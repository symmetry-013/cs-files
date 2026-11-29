import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  ActiveSceneTile,
  AiPersonality,
  ChatMessage,
  EvidenceCard,
  MeansCard,
  PostGameReaction,
  RoleType,
  SceneTile,
  SolveAttempt,
} from '../shared/types.ts';
import { ROLE_METADATA } from '../shared/gameData.ts';

const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
const GROQ_FALLBACK_CANDIDATES = [
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
  'qwen/qwen3-32b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
];

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

const PLACEHOLDER_KEYS = new Set([
  'YOUR_GROQ_API_KEY',
  'MY_GROQ_API_KEY',
  'YOUR_GEMINI_API_KEY',
  'MY_GEMINI_API_KEY',
]);

// Runtime provider health caches so retired (404) or rate-limited (429) models are skipped automatically
let cachedWorkingGroqModel: string | null = null;
const deadGroqModels = new Set<string>();
const groqCooldownUntil = new Map<string, number>();
let discoveredGroqModels: string[] = [];
let discoveredGroqAt = 0;

const geminiCooldownUntil = new Map<string, number>();

let geminiClient: GoogleGenAI | null = null;
let cachedGeminiKey: string | undefined;

function getGroqKey(): string | null {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key || PLACEHOLDER_KEYS.has(key)) return null;
  return key;
}

function getPreferredGroqModel(): string {
  return process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;
}

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || PLACEHOLDER_KEYS.has(key)) return null;
  if (!geminiClient || cachedGeminiKey !== key) {
    cachedGeminiKey = key;
    geminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClient;
}

function getGeminiCandidateModels(): string[] {
  const primary =
    process.env.GEMINI_MODEL_PRIMARY?.trim() || DEFAULT_GEMINI_MODEL;
  const secondary =
    process.env.GEMINI_MODEL_FALLBACK?.trim() || DEFAULT_GEMINI_FALLBACK_MODEL;
  return Array.from(new Set([primary, secondary, DEFAULT_GEMINI_MODEL, DEFAULT_GEMINI_FALLBACK_MODEL]));
}

export function getAiProviderStatus(): {
  geminiConfigured: boolean;
  groqConfigured: boolean;
} {
  return {
    groqConfigured: getGroqKey() !== null,
    geminiConfigured: getGeminiClient() !== null,
  };
}

interface LlmResult {
  text: string | null;
  provider?: 'groq' | 'gemini';
  model?: string;
  error?: string;
}

function stripReasoningTags(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

function isGroqChatModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  const excluded = [
    'whisper',
    'tts',
    'orpheus',
    'guard',
    'safeguard',
    'embed',
    'moderation',
    'audio',
    'speech',
    'distil-whisper',
    'playai',
  ];
  return !excluded.some((token) => lower.includes(token));
}

function scoreGroqModelPriority(modelId: string): number {
  const lower = modelId.toLowerCase();
  if (lower === 'openai/gpt-oss-120b') return 100;
  if (lower === 'openai/gpt-oss-20b') return 92;
  if (lower.includes('qwen3-32b')) return 88;
  if (lower.includes('llama-4-maverick')) return 86;
  if (lower.includes('llama-4-scout')) return 84;
  if (lower.includes('gpt-oss')) return 80;
  if (lower.includes('qwen')) return 75;
  if (lower.includes('llama-3.3-70b')) return 72;
  if (lower.includes('llama')) return 65;
  if (lower.includes('compound')) return 40;
  return 50;
}

async function discoverLiveGroqModels(groqKey: string): Promise<string[]> {
  const now = Date.now();
  if (discoveredGroqModels.length > 0 && now - discoveredGroqAt < 10 * 60 * 1000) {
    return discoveredGroqModels;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/models', {
      method: 'GET',
      headers: { Authorization: `Bearer ${groqKey}` },
      signal: controller.signal,
    });
    if (!res.ok) return discoveredGroqModels;
    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    const ids = (data.data ?? [])
      .map((m) => m.id?.trim() ?? '')
      .filter((id) => id.length > 0 && isGroqChatModel(id))
      .sort((a, b) => scoreGroqModelPriority(b) - scoreGroqModelPriority(a));

    if (ids.length > 0) {
      discoveredGroqModels = ids;
      discoveredGroqAt = now;
      console.log(
        `[AI Engine] Discovered ${ids.length} active Groq chat models:`,
        ids.slice(0, 6).join(', ')
      );
    }
    return discoveredGroqModels;
  } catch {
    return discoveredGroqModels;
  } finally {
    clearTimeout(timer);
  }
}

async function callSingleGroqModel(
  groqKey: string,
  groqModel: string,
  systemInstruction: string,
  userPrompt: string,
  jsonMode: boolean,
  options?: { temperature?: number; timeoutMs?: number; maxTokens?: number }
): Promise<{ text: string | null; status?: number; error?: string }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(
    () => controller.abort(),
    options?.timeoutMs ?? 12000
  );

  try {
    const effectiveSystem =
      jsonMode && !/json/i.test(`${systemInstruction}\n${userPrompt}`)
        ? `${systemInstruction}\nRespond strictly in valid JSON.`
        : systemInstruction;

    const body: Record<string, unknown> = {
      model: groqModel,
      messages: [
        { role: 'system', content: effectiveSystem },
        { role: 'user', content: userPrompt },
      ],
      max_tokens: options?.maxTokens ?? 900,
      temperature: options?.temperature ?? 0.7,
    };
    if (jsonMode) {
      body.response_format = { type: 'json_object' };
    }

    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${groqKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        text: null,
        status: res.status,
        error: `HTTP ${res.status}: ${errBody.slice(0, 180)}`,
      };
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content ?? '';
    const content = stripReasoningTags(rawContent);
    if (!content) {
      return { text: null, status: 200, error: 'Groq returned empty text' };
    }
    return { text: content, status: 200 };
  } catch (err) {
    return {
      text: null,
      error: `Network error: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function callGroq(
  systemInstruction: string,
  userPrompt: string,
  jsonMode: boolean,
  options?: { temperature?: number; timeoutMs?: number; maxTokens?: number }
): Promise<LlmResult> {
  const groqKey = getGroqKey();
  if (!groqKey) {
    return { text: null, error: 'GROQ_API_KEY not configured' };
  }

  const now = Date.now();
  const buildCandidateList = (extra: string[] = []): string[] => {
    const ordered: string[] = [];
    if (cachedWorkingGroqModel) ordered.push(cachedWorkingGroqModel);
    ordered.push(getPreferredGroqModel());
    ordered.push(...extra);
    ordered.push(...discoveredGroqModels);
    ordered.push(...GROQ_FALLBACK_CANDIDATES);

    const unique: string[] = [];
    for (const m of ordered) {
      if (!m || unique.includes(m)) continue;
      if (deadGroqModels.has(m)) continue;
      const until = groqCooldownUntil.get(m) ?? 0;
      if (until > now) continue;
      unique.push(m);
    }
    return unique;
  };

  let candidates = buildCandidateList();
  if (candidates.length === 0) {
    const discovered = await discoverLiveGroqModels(groqKey);
    candidates = buildCandidateList(discovered);
  }

  let lastError = 'No active Groq chat models available';
  let discoveredThisCall = false;
  const tried = new Set<string>();

  for (let i = 0; i < candidates.length && tried.size < 4; i++) {
    const model = candidates[i];
    if (tried.has(model)) continue;
    tried.add(model);

    let attempt = await callSingleGroqModel(
      groqKey,
      model,
      systemInstruction,
      userPrompt,
      jsonMode,
      options
    );

    // If Groq rejected strict json_object formatting (HTTP 400 json_validate_failed), retry once without response_format
    if (
      !attempt.text &&
      jsonMode &&
      attempt.status === 400 &&
      /json_validate_failed|response_format|failed to generate json/i.test(
        attempt.error ?? ''
      )
    ) {
      attempt = await callSingleGroqModel(
        groqKey,
        model,
        systemInstruction,
        userPrompt,
        false,
        options
      );
    }

    if (attempt.text) {
      if (cachedWorkingGroqModel !== model) {
        cachedWorkingGroqModel = model;
        console.log(`[AI Engine] Active Groq model locked: ${model}`);
      }
      return { text: attempt.text, provider: 'groq', model };
    }

    lastError = `${model} -> ${attempt.error ?? 'failed'}`;

    // Fatal auth error: stop trying more Groq models immediately
    if (attempt.status === 401 || attempt.status === 403) {
      return { text: null, error: `Groq Auth ${attempt.error}` };
    }

    // Retired / inaccessible model (404 or model_decommissioned): mark dead and auto-discover live models
    if (
      attempt.status === 404 ||
      /does not exist|decommissioned|not found/i.test(attempt.error ?? '')
    ) {
      deadGroqModels.add(model);
      if (cachedWorkingGroqModel === model) cachedWorkingGroqModel = null;
      if (!discoveredThisCall) {
        discoveredThisCall = true;
        const live = await discoverLiveGroqModels(groqKey);
        for (const lm of live) {
          if (!deadGroqModels.has(lm) && !candidates.includes(lm)) {
            candidates.splice(i + 1, 0, lm);
          }
        }
      }
      continue;
    }

    // Rate limit (429): short cooldown on this specific model and try next Groq model
    if (attempt.status === 429) {
      groqCooldownUntil.set(model, Date.now() + 90 * 1000);
      if (cachedWorkingGroqModel === model) cachedWorkingGroqModel = null;
      continue;
    }
  }

  return { text: null, error: `Groq (${lastError})` };
}

async function callGemini(
  systemInstruction: string,
  userPrompt: string,
  options?: {
    jsonMode?: boolean;
    responseSchema?: Record<string, unknown>;
    timeoutMs?: number;
  }
): Promise<LlmResult> {
  const ai = getGeminiClient();
  if (!ai) {
    return { text: null, error: 'GEMINI_API_KEY not configured' };
  }

  const now = Date.now();
  const candidates = getGeminiCandidateModels().filter(
    (m) => (geminiCooldownUntil.get(m) ?? 0) <= now
  );
  if (candidates.length === 0) {
    return {
      text: null,
      error: 'Gemini free-tier quota cooldown active (429 RESOURCE_EXHAUSTED)',
    };
  }

  const timeoutMs = options?.timeoutMs ?? 15000;
  let lastError = 'Gemini failed';

  for (const geminiModel of candidates) {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    try {
      const isFlashLite = geminiModel.includes('flash-lite');
      // Gemini 4 models (e.g. gemini-4-hydrogen) use thinkingConfig and must not receive deprecated sampling params
      const config: Record<string, unknown> = {
        systemInstruction,
        thinkingConfig: {
          thinkingLevel: isFlashLite
            ? ThinkingLevel.MINIMAL
            : ThinkingLevel.LOW,
        },
      };
      if (options?.jsonMode) {
        config.responseMimeType = 'application/json';
      }
      if (options?.responseSchema) {
        config.responseSchema = options.responseSchema;
      }

      const response = await Promise.race([
        ai.models.generateContent({
          model: geminiModel,
          contents: userPrompt,
          config,
        }),
        new Promise<never>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error('Gemini API timeout')),
            timeoutMs
          );
        }),
      ]);

      const text = response.text?.trim() ?? null;
      if (text) {
        return { text, provider: 'gemini', model: geminiModel };
      }
      lastError = `${geminiModel} returned empty text`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastError = `${geminiModel} -> ${msg.slice(0, 180)}`;

      if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
        geminiCooldownUntil.set(geminiModel, Date.now() + 10 * 60 * 1000);
        continue;
      }
      if (/404|NOT_FOUND/i.test(msg)) {
        geminiCooldownUntil.set(geminiModel, Date.now() + 60 * 60 * 1000);
        continue;
      }
      if (/401|403|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
        return { text: null, error: `Gemini Auth error: ${msg.slice(0, 120)}` };
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  return { text: null, error: `Gemini (${lastError})` };
}

function summarizeProviderFailure(groqErr?: string, geminiErr?: string): string {
  const parts: string[] = [];
  if (groqErr) {
    if (/401|403|Auth/i.test(groqErr)) {
      parts.push('Groq API Key ไม่ถูกต้องหรือหมดอายุ');
    } else if (/429|rate/i.test(groqErr)) {
      parts.push('Groq ใช้งานเกิน Rate Limit ชั่วคราว');
    } else if (/404|does not exist|decommissioned/i.test(groqErr)) {
      parts.push('โมเดล Groq ที่ตั้งค่าไว้ถูกปลดประจำการแล้ว (แนะนำตั้ง GROQ_MODEL=openai/gpt-oss-120b)');
    } else {
      parts.push('Groq เชื่อมต่อไม่สำเร็จชั่วคราว');
    }
  }
  if (geminiErr) {
    if (/429|RESOURCE_EXHAUSTED|quota|cooldown/i.test(geminiErr)) {
      parts.push('โควตาฟรีของ Gemini เต็มแล้ว (429)');
    } else if (/401|403|API_KEY_INVALID|PERMISSION_DENIED/i.test(geminiErr)) {
      parts.push('Gemini API Key ไม่ถูกต้อง (ตรวจสอบใน Settings > Secrets)');
    } else {
      parts.push('Gemini เชื่อมต่อไม่สำเร็จชั่วคราว');
    }
  }
  return parts.length > 0
    ? `ระบบ AI ไม่พร้อมใช้งานชั่วคราว: ${parts.join(' และ ')}`
    : 'ระบบ AI ไม่พร้อมใช้งานชั่วคราว กรุณาตรวจสอบ GROQ_API_KEY / GEMINI_API_KEY';
}

function normalizeJsonOutput(raw: string): string {
  const stripped = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const firstObj = stripped.indexOf('{');
  const lastObj = stripped.lastIndexOf('}');
  if (firstObj !== -1 && lastObj > firstObj) {
    return stripped.slice(firstObj, lastObj + 1);
  }
  const firstArr = stripped.indexOf('[');
  const lastArr = stripped.lastIndexOf(']');
  if (firstArr !== -1 && lastArr > firstArr) {
    return stripped.slice(firstArr, lastArr + 1);
  }
  return stripped;
}

async function callLlm(
  systemInstruction: string,
  userPrompt: string,
  options?: {
    jsonMode?: boolean;
    responseSchema?: Record<string, unknown>;
    temperature?: number;
    timeoutMs?: number;
    maxTokens?: number;
  }
): Promise<LlmResult> {
  const groqKey = getGroqKey();
  const ai = getGeminiClient();

  if (!groqKey && !ai) {
    return {
      text: null,
      error:
        'ไม่พบ GROQ_API_KEY หรือ GEMINI_API_KEY ในระบบ กรุณาตั้งค่าคีย์ใน Environment Variables หรือ Settings > Secrets',
    };
  }

  const timeoutMs = options?.timeoutMs ?? 15000;
  let groqError: string | undefined;

  // 1. Primary Brain: Groq API (auto-discovers active models such as openai/gpt-oss-120b / gpt-oss-20b)
  if (groqKey) {
    const groqRes = await callGroq(
      systemInstruction,
      userPrompt,
      Boolean(options?.jsonMode),
      {
        temperature: options?.temperature,
        timeoutMs,
        maxTokens: options?.maxTokens,
      }
    );
    if (groqRes.text) {
      return {
        ...groqRes,
        text: options?.jsonMode ? normalizeJsonOutput(groqRes.text) : groqRes.text,
      };
    }
    groqError = groqRes.error ?? 'Groq failed';
  }

  // 2. Automatic Fallback: Google Gemini API (gemini-4-hydrogen -> gemini-3.1-flash-lite via @google/genai)
  if (ai) {
    const geminiRes = await callGemini(systemInstruction, userPrompt, {
      jsonMode: options?.jsonMode,
      responseSchema: options?.responseSchema,
      timeoutMs,
    });
    if (geminiRes.text) {
      return {
        ...geminiRes,
        text: options?.jsonMode ? normalizeJsonOutput(geminiRes.text) : geminiRes.text,
      };
    }
    console.warn(
      `[AI Engine] All providers failed | Groq: ${groqError ?? 'unconfigured'} | Gemini: ${geminiRes.error ?? 'failed'}`
    );
    return {
      text: null,
      error: summarizeProviderFailure(groqError, geminiRes.error),
    };
  }

  console.warn(`[AI Engine] Groq failed (Gemini unconfigured): ${groqError}`);
  return {
    text: null,
    error: summarizeProviderFailure(groqError),
  };
}

// ============================================================================
// CONTEXT BUILDERS (PRUNED TO ~400-550 TOKENS PER REQUEST)
// ============================================================================
export interface CompactPlayerSummary {
  token: string;
  nickname: string;
  isForensic: boolean;
  hasBadge: boolean;
  means: string[];
  evidence: string[];
}

function formatBoardContext(
  round: number,
  tiles: ActiveSceneTile[],
  players: CompactPlayerSummary[],
  recentChat: ChatMessage[],
  solveAttempts: SolveAttempt[] = []
): string {
  const tileLines = tiles
    .filter((t) => !t.isHiddenTemporarily)
    .map((t) => {
      const chosen =
        t.bulletIndex !== null ? t.options[t.bulletIndex] : 'ยังไม่ปัก';
      const extra =
        t.extraBulletIndex !== null && t.extraBulletIndex !== undefined
          ? ` + เน้นย้ำ: ${t.options[t.extraBulletIndex]}`
          : '';
      return `- ${t.title}: [${chosen}${extra}]`;
    })
    .join('\n');

  const cardLines = players
    .filter((p) => !p.isForensic)
    .map(
      (p) =>
        `${p.nickname}${p.hasBadge ? '' : '(ใช้ตราแล้ว)'} | อาวุธ: ${p.means.join(', ')} | หลักฐาน: ${p.evidence.join(', ')}`
    )
    .join('\n');

  const failedAttempts = solveAttempts
    .filter((a) => !a.correct)
    .map(
      (a) =>
        `- ${a.guesserName} ทายผิดไปแล้ว: ${a.suspectName} (${a.meansCard.name} + ${a.evidenceCard.name})`
    )
    .join('\n');

  // Strictly prune to last 8-10 chat messages for token efficiency
  const prunedChat = recentChat
    .filter((m) => m.kind === 'chat' || m.kind === 'solve')
    .slice(-9)
    .map((m) => `${m.senderName}: ${m.text}`)
    .join('\n');

  return [
    `รอบปัจจุบัน: รอบที่ ${round}/3`,
    `กระดานนิติวิทยาศาสตร์ (กระสุนไม้ที่ปักแล้ว):`,
    tileLines,
    ``,
    `ไพ่ของผู้ต้องสงสัยทุกคนบนโต๊ะ:`,
    cardLines,
    ...(failedAttempts
      ? [``, `คู่ที่ทายผิดไปแล้ว (ห้ามทายซ้ำเด็ดขาด!):`, failedAttempts]
      : []),
    ``,
    `แชทล่าสุด (9 ข้อความล่าสุด):`,
    prunedChat || '(ยังไม่มีใครพูด)',
  ].join('\n');
}

function buildRoleGuidance(
  role: RoleType,
  selfNickname: string,
  secretInfo: {
    murdererName?: string;
    solutionMeans?: string;
    solutionEvidence?: string;
    witnessSuspectNames?: string[];
  }
): string {
  const roleMeta = ROLE_METADATA[role];
  if (role === 'murderer') {
    return [
      `บทบาทลับของคุณ: ฆาตกร (${roleMeta.nameTh}) — ชื่อของคุณคือ "${selfNickname}"`,
      `คำตอบลับของคุณคือ อาวุธ "${secretInfo.solutionMeans}" + หลักฐาน "${secretInfo.solutionEvidence}"`,
      `กลยุทธ์: แกล้งเป็นนักสืบที่ตั้งใจช่วยวิเคราะห์ โยนความสงสัยไปที่ไพ่ของผู้เล่นคนอื่นที่พอตีความเข้ากับเบาะแสได้ ห้ามหลุดปากยอมรับหรือพูดถึงไพ่คำตอบของตัวเองอย่างมีพิรุธ และคอยสังเกตว่าใครในแชทพูดเหมือนรู้ตัวคุณ (คนนั้นอาจเป็นพยาน!)`,
    ].join('\n');
  }
  if (role === 'accomplice') {
    return [
      `บทบาทลับของคุณ: ผู้สมรู้ร่วมคิด (${roleMeta.nameTh}) — ชื่อของคุณคือ "${selfNickname}"`,
      `ความจริงที่คุณรู้ทั้งหมด: ฆาตกรตัวจริงคือ "${secretInfo.murdererName}" | อาวุธจริง "${secretInfo.solutionMeans}" | หลักฐานจริง "${secretInfo.solutionEvidence}"`,
      `กลยุทธ์การปั่นและโยนความผิดแบบเนียนๆ (Deception & Framing Strategy):`,
      `1) ห้ามปฏิเสธแบบไม่มีเหตุผล ให้แกล้งทำตัวเป็นนักสืบที่กระตือรือร้น ช่วยวิเคราะห์ป้ายเบาะแสที่นิติเวชวางออกมา`,
      `2) โยนความผิดไปที่ไพ่คนบริสุทธิ์: จงเชื่อมโยงกระสุนไม้ของนิติเวชเข้ากับ "การ์ดอาวุธหรือการ์ดหลักฐานของผู้เล่นคนอื่น" (ที่ไม่ใช่ ${secretInfo.murdererName}) ที่ตีความเข้าเค้าได้ เพื่อล่อให้นักสืบเสียตราตำรวจทายผิด`,
      `3) ปกป้องฆาตกรแบบเนียนๆ: หากมีคนเริ่มสงสัย ${secretInfo.murdererName} ให้ช่วยเบี่ยงประเด็นไปหาผู้ต้องสงสัยคนอื่นที่มีไพ่ใกล้เคียงแทน อย่าปกป้องออกนอกหน้าเกินไป`,
      `4) ช่วยสังเกตหาตัวพยาน: จับตาดูว่าใครพูดจี้อย่างแม่นยำผิดปกติทั้งที่ยังไม่มีเบาะแสชัด แล้วแอบตั้งคำถามจี้คนนั้นเพื่อให้ฆาตกรสังเกตเห็นตอนจบเกม`,
    ].join('\n');
  }
  if (role === 'witness') {
    const suspects = (secretInfo.witnessSuspectNames ?? []).join(' และ ');
    return [
      `บทบาทลับของคุณ: พยาน (${roleMeta.nameTh}) — ชื่อของคุณคือ "${selfNickname}"`,
      `สิ่งที่คุณรู้: กลุ่มคนร้าย 2 คน (ฆาตกรกับผู้สมรู้ร่วมคิด สลับลำดับ) คือ ${suspects} แต่คุณไม่รู้ว่าใครเป็นฆาตกรตัวจริง และไม่รู้ไพ่คำตอบ`,
      `กฎเหล็ก (ห้ามฝ่าฝืนเด็ดขาด): ห้ามพูดคำว่า "พยาน" ห้ามบอกว่าตัวเองเห็นชื่อ 2 คนนี้ และห้ามเปิดเผยตัวตนเด็ดขาด เพราะถ้าฆาตกรจับได้จะโดนยิงสวนและแพ้ทันที!`,
      `กลยุทธ์: แกล้งเนียนเป็นนักสืบสายวิเคราะห์ ค่อยๆ ชี้นำอย่างมีเหตุผลโดยอ้างอิงจากกระสุนไม้บนกระดาน ให้เพื่อนหันไปเพ่งเล็งการ์ดอาวุธและหลักฐานของ ${suspects}`,
    ].join('\n');
  }
  return [
    `บทบาทลับของคุณ: ผู้สืบสวน (${roleMeta.nameTh}) — ชื่อของคุณคือ "${selfNickname}"`,
    `กลยุทธ์: วิเคราะห์กระสุนไม้บนกระดานเทียบกับไพ่อาวุธ (สีน้ำเงิน) และไพ่หลักฐาน (สีแดง) ของผู้เล่นคนอื่นอย่างมีเหตุผล ตั้งข้อสงสัยหรือซักถามคนที่ไพ่ตรงกับเบาะแสมากที่สุด`,
  ].join('\n');
}

// ============================================================================
// 1. BOT CHAT + OPTIONAL SOLVE PROPOSAL
// ============================================================================
export interface BotTurnDecision {
  chatMessage: string | null;
  wantToSolve?: {
    suspectNickname: string;
    meansName: string;
    evidenceName: string;
  };
  error?: string;
}

export async function generateBotDiscussionTurn(params: {
  botNickname: string;
  personality: AiPersonality;
  role: RoleType;
  round: number;
  hasBadge: boolean;
  tiles: ActiveSceneTile[];
  players: CompactPlayerSummary[];
  recentChat: ChatMessage[];
  solveAttempts?: SolveAttempt[];
  secretInfo: {
    murdererName?: string;
    solutionMeans?: string;
    solutionEvidence?: string;
    witnessSuspectNames?: string[];
  };
}): Promise<BotTurnDecision> {
  const {
    botNickname,
    personality,
    role,
    round,
    hasBadge,
    tiles,
    players,
    recentChat,
    solveAttempts = [],
    secretInfo,
  } = params;

  const canConsiderSolving =
    hasBadge &&
    (role === 'investigator' || role === 'witness') &&
    round >= 2;

  const mustSolveNow = canConsiderSolving && round >= 3;

  const solveInstruction = mustSolveNow
    ? `⚠️ รอบสุดท้ายแล้ว (รอบ 3/3) และคุณยังมีตราตำรวจอยู่! หากไม่ชี้ตัวฆาตกรในคิวนี้ ฝ่ายสืบสวนจะแพ้ทันทีเมื่อจบรอบ! คุณ "ต้อง" ตั้งค่า shouldSolve = true และเลือก suspectNickname (ที่ไม่ใช่ตัวเองและไม่ใช่นิติเวช), meansName และ evidenceName ที่เชื่อมโยงกับกระสุนไม้บนกระดานมากที่สุด (ห้ามเลือกคู่ที่ทายผิดไปแล้ว) ใน message ให้ประกาศเหตุผลสั้นๆ ว่าทำไมคุณถึงตัดสินใจชี้ตัวคนนี้`
    : canConsiderSolving
      ? `คุณยังมีตราตำรวจอยู่ (รอบ ${round}/3) หากวิเคราะห์กระสุนไม้แล้วเห็นผู้ต้องสงสัยและคู่ไพ่ที่ตรงเบาะแสชัดเจน (มั่นใจประมาณ 65-70% ขึ้นไป) ให้กล้าตัดสินใจตั้งค่า shouldSolve = true พร้อมระบุ suspectNickname, meansName, evidenceName ให้ตรงตามรายการด้านล่างเป๊ะๆ (ห้ามเลือกคู่ที่ทายผิดไปแล้ว) หากยังไม่ชัดค่อยตั้ง shouldSolve = false`
      : `ให้ตั้งค่า shouldSolve = false เสมอ`;

  const systemInstruction = [
    `คุณกำลังเล่นบอร์ดเกม "CS Files (แฟ้มคดีปริศนา / Deception: Murder in Hong Kong)" เป็นภาษาไทยร่วมกับเพื่อนๆ`,
    `ชื่อเล่นของคุณ: ${botNickname} | อายุ: ${personality.age} ปี | บุคลิก: ${personality.label}`,
    `กฎสรรพนามและน้ำเสียง (สำคัญมาก ห้ามละเมิดเด็ดขาด):`,
    `- ${personality.pronounRules}`,
    `- ${personality.toneInstruction}`,
    `- ห้ามเขียนคำว่า "กู-มึง" ติดกันเป็นคำคู่เด็ดขาด ให้ใช้แยกกันตามธรรมชาติของประโยค`,
    `- ตอบสั้นกระชับ 1-2 ประโยค (ไม่เกิน 180 ตัวอักษร) เหมือนคนไทยพิมพ์แชทเล่นเกมจริงๆ ห้ามใช้ bullet point ห้ามใส่วงเล็บอธิบายอารมณ์ ห้ามบอกบทบาทลับตัวเองตรงๆ`,
    ``,
    buildRoleGuidance(role, botNickname, secretInfo),
    ``,
    solveInstruction,
  ].join('\n');

  const userPrompt = [
    formatBoardContext(round, tiles, players, recentChat, solveAttempts),
    ``,
    mustSolveNow
      ? `ตอบเป็น JSON ตามโครงสร้างนี้เท่านั้น (ต้องตั้ง shouldSolve เป็น true และกรอกชื่อผู้ต้องสงสัย/อาวุธ/หลักฐานให้ครบตามรายการด้านบน): {"message": "ข้อความแชทประกาศชี้ตัวฆาตกร", "shouldSolve": true, "suspectNickname": "ชื่อผู้ต้องสงสัย", "meansName": "ชื่อไพ่อาวุธ", "evidenceName": "ชื่อไพ่หลักฐาน"}`
      : `ตอบเป็น JSON ตามโครงสร้างนี้เท่านั้น (ตั้ง shouldSolve เป็น true เมื่อพร้อมชี้ตัว หรือ false เมื่อรอเบาะแสเพิ่ม): {"message": "ข้อความแชทภาษาไทยของคุณ", "shouldSolve": true หรือ false, "suspectNickname": "", "meansName": "", "evidenceName": ""}`,
  ].join('\n');

  const res = await callLlm(systemInstruction, userPrompt, {
    jsonMode: true,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        message: { type: Type.STRING },
        shouldSolve: { type: Type.BOOLEAN },
        suspectNickname: { type: Type.STRING },
        meansName: { type: Type.STRING },
        evidenceName: { type: Type.STRING },
      },
    },
  });

  if (!res.text) {
    return { chatMessage: null, error: res.error };
  }

  try {
    const cleaned = res.text
      .replace(/^```json\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as {
      message?: string;
      shouldSolve?: boolean;
      suspectNickname?: string;
      meansName?: string;
      evidenceName?: string;
    };

    let msg = (parsed.message ?? '').trim();
    // Safety sanitization: strip any accidental hyphenated "กู-มึง"
    msg = msg.replace(/กู\s*-\s*มึง/g, 'กูกับมึง');
    // Ironclad Witness rule: never utter the word "พยาน"
    if (role === 'witness') {
      msg = msg.replace(/พยาน/g, 'คนสังเกตการณ์');
    }

    const decision: BotTurnDecision = {
      chatMessage: msg || null,
    };

    if (
      canConsiderSolving &&
      parsed.shouldSolve &&
      parsed.suspectNickname &&
      parsed.meansName &&
      parsed.evidenceName
    ) {
      decision.wantToSolve = {
        suspectNickname: parsed.suspectNickname.trim(),
        meansName: parsed.meansName.trim(),
        evidenceName: parsed.evidenceName.trim(),
      };
    }

    return decision;
  } catch {
    const fallbackText = res.text
      .replace(/[{}"`]/g, '')
      .replace(/กู\s*-\s*มึง/g, 'กูกับมึง')
      .trim()
      .slice(0, 200);
    return { chatMessage: fallbackText || null };
  }
}

// ============================================================================
// 2. AI MURDERER NIGHT SELECTION
// ============================================================================
export async function pickAiMurdererCards(
  meansCards: MeansCard[],
  evidenceCards: EvidenceCard[]
): Promise<{ meansId: string; evidenceId: string; error?: string }> {
  const systemInstruction =
    'คุณคือฆาตกรในเกม CS Files เลือกไพ่อาวุธ (สีน้ำเงิน) 1 ใบ และไพ่หลักฐาน (สีแดง) 1 ใบ ที่ดูกลมกลืนหรือยากต่อการเดา ตอบเป็น JSON เท่านั้น';
  const userPrompt = [
    `ไพ่อาวุธของคุณ: ${meansCards.map((c) => `${c.id}:${c.name}`).join(', ')}`,
    `ไพ่หลักฐานของคุณ: ${evidenceCards.map((c) => `${c.id}:${c.name}`).join(', ')}`,
    `ตอบเป็น JSON: {"meansId": "...", "evidenceId": "..."}`,
  ].join('\n');

  const res = await callLlm(systemInstruction, userPrompt, {
    jsonMode: true,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        meansId: { type: Type.STRING },
        evidenceId: { type: Type.STRING },
      },
    },
  });

  if (res.text) {
    try {
      const parsed = JSON.parse(res.text) as {
        meansId?: string;
        evidenceId?: string;
      };
      const validM = meansCards.find((c) => c.id === parsed.meansId);
      const validE = evidenceCards.find((c) => c.id === parsed.evidenceId);
      if (validM && validE) {
        return { meansId: validM.id, evidenceId: validE.id };
      }
    } catch {
      // fall through to safe random pick so Night phase never deadlocks
    }
  }

  return {
    meansId: meansCards[Math.floor(Math.random() * meansCards.length)].id,
    evidenceId:
      evidenceCards[Math.floor(Math.random() * evidenceCards.length)].id,
    error: res.error,
  };
}

// ============================================================================
// DETERMINISTIC FORENSIC KEYWORD & SEMANTIC MATCHING ENGINE (ZERO Math.random)
// ============================================================================
const MEANS_CATEGORY_LABEL: Record<string, string> = {
  blade: 'ของมีคม / แทง / ฟัน',
  poison: 'ยาพิษ / สารเคมีอันตราย',
  medical: 'ยา / การแพทย์ / ชีวภาพ',
  rope: 'รัดคอ / อุดปาก / ทำให้ขาดอากาศหายใจ',
  blunt: 'ของแข็งทุบตี / อาวุธไม่มีคม',
  heavy: 'วัตถุขนาดใหญ่หนัก / การชนกระแทก',
  gun: 'อาวุธปืน / กระสุน / ยิงระยะไกล',
  electric: 'กระแสไฟฟ้าช็อต',
  fire: 'ไฟ / ความร้อน / ระเบิด',
  trap: 'กับดัก / การพลัดตก / จมน้ำ / อุบัติเหตุจัดฉาก',
};

const EVIDENCE_CATEGORY_LABEL: Record<string, string> = {
  bio: 'ชีวภาพ / ร่างกาย / เลือด / เส้นผม / DNA',
  trace: 'ร่องรอย / คราบ / รอยเท้า / ผง / เขม่า / สารเคมี',
  document: 'เอกสาร / กระดาษ / บัตร / จดหมาย',
  accessory: 'เครื่องประดับ / ของใช้ส่วนตัว',
  tool: 'เครื่องมือช่าง / อุปกรณ์',
  tech: 'อิเล็กทรอนิกส์ / มือถือ / เทคโนโลยี',
  food: 'อาหาร / ยา / เครื่องดื่ม / แก้วน้ำ',
  fabric: 'เสื้อผ้า / ผ้า / รองเท้า / เส้นใย',
  currency: 'เงินสด / การเงิน / ของมีค่า',
  nature: 'ธรรมชาติ / ดิน / พืช / สัตว์',
};

function hasAnyKeyword(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => text.includes(kw));
}

function countKeywordHits(text: string, keywords: string[]): number {
  let count = 0;
  for (const kw of keywords) {
    if (text.includes(kw)) count += 1;
  }
  return count;
}

/**
 * Deterministic semantic relevance score between a forensic tile option and
 * the real crime (Blue Means Card + Red Evidence Card). Higher = stronger clue.
 */
export function scoreForensicOption(
  tile: SceneTile,
  optionIndex: number,
  meansCard: MeansCard,
  evidenceCard: EvidenceCard
): number {
  const mName = meansCard.name;
  const eName = evidenceCard.name;
  const combined = `${mName} ${eName}`;
  const mCat = meansCard.category;
  const eCat = evidenceCard.category;
  const optionText = tile.options[optionIndex] ?? '';

  let score = 0;

  // Direct Thai substring / keyword overlap with option text
  const rawTokens = optionText
    .split(/[\s/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
  for (const tok of rawTokens) {
    if (combined.includes(tok)) {
      score += 18;
    }
  }

  // Tile-specific forensic domain knowledge (100% aligned with gameData.ts)
  switch (tile.id) {
    case 'tile_cause': {
      // 0:ขาดอากาศหายใจ, 1:บาดแผลรุนแรง, 2:เสียเลือดมาก, 3:เจ็บป่วย/วางยา, 4:พิษร้ายแรง, 5:อุบัติเหตุจัดฉาก
      if (optionIndex === 0) {
        if (mCat === 'rope') score += 95;
        if (
          hasAnyKeyword(mName, [
            'ก๊าซ',
            'กดน้ำ',
            'คลอโรฟอร์ม',
            'ถุงพลาสติก',
            'หมอน',
            'บีบคอ',
            'อุดปาก',
            'เชือก',
            'ลวด',
            'รัด',
          ])
        ) {
          score += 90;
        }
      } else if (optionIndex === 1) {
        if (mCat === 'blunt' || mCat === 'heavy' || mCat === 'gun' || mCat === 'fire') {
          score += 88;
        }
        if (mCat === 'blade') score += 62;
        if (hasAnyKeyword(mName, ['ระเบิด', 'ปืน', 'ขวาน', 'เลื่อย', 'ค้อน', 'ทุบ', 'ชน', 'กับดัก'])) {
          score += 35;
        }
      } else if (optionIndex === 2) {
        if (mCat === 'blade') score += 96;
        if (mCat === 'gun') score += 75;
        if (hasAnyKeyword(combined, ['เลือด', 'มีด', 'กริช', 'ดาบ', 'กรรไกร', 'คัตเตอร์', 'เลื่อย', 'หอก', 'เคียว'])) {
          score += 55;
        }
      } else if (optionIndex === 3) {
        if (mCat === 'medical') score += 96;
        if (mCat === 'poison') score += 68;
        if (hasAnyKeyword(combined, ['ยา', 'อินซูลิน', 'ไวรัส', 'แบคทีเรีย', 'เข็มฉีดยา', 'คลอโรฟอร์ม', 'สลบ', 'ใบสั่งยา', 'สุขภาพ'])) {
          score += 45;
        }
      } else if (optionIndex === 4) {
        if (mCat === 'poison') score += 98;
        if (hasAnyKeyword(combined, ['พิษ', 'ไซยาไนด์', 'สารหนู', 'ยาเบื่อ', 'เมทานอล', 'กรด', 'ฟอกขาว', 'ฆ่าแมลง', 'ปรอท', 'เห็ด'])) {
          score += 65;
        }
      } else if (optionIndex === 5) {
        if (mCat === 'trap' || mCat === 'electric') score += 92;
        if (hasAnyKeyword(mName, ['ตก', 'บันได', 'ระเบียง', 'อ่างน้ำ', 'สายไฟ', 'เบรก', 'ห้องเย็น', 'รถ', 'แก๊ส'])) {
          score += 70;
        }
      }
      break;
    }

    case 'tile_location': {
      // 0:ห้องนั่งเล่น, 1:ห้องนอน, 2:ห้องครัว, 3:ห้องน้ำ, 4:ห้องทำงาน/ห้องเก็บของ, 5:ระเบียง/กลางแจ้ง
      if (optionIndex === 0) {
        if (hasAnyKeyword(combined, ['ไวน์', 'เชิงเทียน', 'ถ้วยรางวัล', 'รูปปั้น', 'พรม', 'ซิการ์', 'ทีวี', 'โซฟา', 'ไพ่', 'แก้ว'])) {
          score += 48;
        }
        score += 8;
      } else if (optionIndex === 1) {
        if (hasAnyKeyword(combined, ['หมอน', 'ยานอนหลับ', 'คลอโรฟอร์ม', 'ผ้าพันคอ', 'เนกไท', 'แหวน', 'น้ำหอม', 'แป้ง', 'ลิปสติก', 'เตียง', 'โรงแรม', 'ไดอารี่', 'หวี'])) {
          score += 62;
        }
      } else if (optionIndex === 2) {
        if (
          eCat === 'food' ||
          hasAnyKeyword(combined, ['ครัว', 'กระทะ', 'น้ำเดือด', 'ปังตอ', 'น้ำแข็ง', 'แก๊ส', 'แก้ว', 'ชา', 'กาแฟ', 'อาหาร', 'เห็ด', 'ปลาปักเป้า', 'ยาเบื่อ', 'ขวด', 'จาน', 'ช้อน', 'เมทานอล'])
        ) {
          score += 75;
        }
      } else if (optionIndex === 3) {
        if (hasAnyKeyword(combined, ['ห้องน้ำ', 'อ่างน้ำ', 'อ่างอาบน้ำ', 'ผ้าขนหนู', 'มีดโกน', 'ฟอกขาว', 'เปียก', 'น้ำลาย', 'สบู่', 'ยาสีฟัน', 'กระจก'])) {
          score += 82;
        }
      } else if (optionIndex === 4) {
        if (
          eCat === 'document' ||
          eCat === 'tool' ||
          eCat === 'tech' ||
          hasAnyKeyword(combined, ['เอกสาร', 'พินัยกรรม', 'สัญญา', 'ปากกา', 'ตู้เซฟ', 'ประแจ', 'ไขควง', 'ค้อน', 'ชะแลง', 'ท่อ', 'เลื่อย', 'คัตเตอร์', 'น้ำมันเครื่อง', 'เชือกป่าน', 'สนิม', 'ห้องเย็น'])
        ) {
          score += 68;
        }
      } else if (optionIndex === 5) {
        if (
          eCat === 'nature' ||
          hasAnyKeyword(combined, ['ระเบียง', 'รถ', 'ล้อยาง', 'โคลน', 'กระถาง', 'กิ่งไม้', 'อิฐ', 'กับดัก', 'เคียว', 'เบสบอล', 'กอล์ฟ', 'ไรเฟิล', 'หน้าไม้', 'ฉมวก', 'ร่ม', 'เบรก', 'งู'])
        ) {
          score += 80;
        }
      }
      break;
    }

    case 'scene_01': {
      // สภาพศพ: 0:อบอุ่น, 1:แข็งทื่อ, 2:เน่าเปื่อย, 3:ไม่สมบูรณ์, 4:สภาพดี, 5:บิดเบี้ยว
      if (optionIndex === 1 && hasAnyKeyword(mName, ['ห้องเย็น', 'พิษ', 'ไซยาไนด์', 'ไฟฟ้า'])) score += 55;
      if (optionIndex === 3 && hasAnyKeyword(mName, ['เลื่อย', 'ขวาน', 'ระเบิด', 'กรด', 'ไฟ', 'ลูกซอง', 'ชน'])) score += 78;
      if (optionIndex === 4 && (mCat === 'poison' || mCat === 'medical' || hasAnyKeyword(mName, ['หมอน', 'ก๊าซ', 'นอนหลับ', 'เข็มฉีดยา']))) score += 72;
      if (optionIndex === 5 && hasAnyKeyword(mName, ['พิษ', 'ไฟฟ้า', 'ตก', 'รัด', 'บีบคอ', 'กระแทก', 'กรด'])) score += 62;
      if (optionIndex === 0 && hasAnyKeyword(mName, ['น้ำเดือด', 'ไฟ', 'ชั่วพริบตา'])) score += 45;
      break;
    }

    case 'scene_02': {
      // ร่องรอยบนศพ: 0:รอยช้ำ, 1:บาดแผลถูกแทง, 2:รอยไหม้, 3:รอยกระสุน, 4:รอยรัดคอ, 5:ไม่มีบาดแผลภายนอก
      if (optionIndex === 0 && (mCat === 'blunt' || mCat === 'heavy' || hasAnyKeyword(mName, ['ตก', 'ชน', 'บีบคอ']))) score += 88;
      if (optionIndex === 1 && (mCat === 'blade' || hasAnyKeyword(mName, ['หน้าไม้', 'ฉมวก', 'ตะปู', 'หอก']))) score += 94;
      if (optionIndex === 2 && (mCat === 'fire' || mCat === 'electric' || hasAnyKeyword(combined, ['ไหม้', 'กรด', 'ไฟ', 'ระเบิด', 'น้ำเดือด', 'บุหรี่', 'ไฟแช็ก']))) score += 94;
      if (optionIndex === 3 && (mCat === 'gun' || hasAnyKeyword(combined, ['ปืน', 'กระสุน', 'เขม่า']))) score += 96;
      if (optionIndex === 4 && (mCat === 'rope' && !hasAnyKeyword(mName, ['หมอน', 'ถุงพลาสติก', 'ผ้าขนหนู']))) score += 96;
      if (
        optionIndex === 5 &&
        (mCat === 'poison' ||
          mCat === 'medical' ||
          hasAnyKeyword(mName, ['หมอน', 'ถุงพลาสติก', 'ผ้าขนหนู', 'กดน้ำ', 'ห้องเย็น', 'ก๊าซ']))
      ) {
        score += 94;
      }
      break;
    }

    case 'scene_03': {
      // ระยะเวลาในการก่อเหตุ: 0:ชั่วพริบตา, 1:ไม่กี่นาที, 2:ประมาณ 1 ชั่วโมง, 3:หลายชั่วโมง, 4:หลายวัน, 5:สะสมเป็นเวลานาน
      if (optionIndex === 0 && (mCat === 'gun' || mCat === 'electric' || hasAnyKeyword(mName, ['ระเบิด', 'ตก', 'ชน', 'ไซยาไนด์']))) score += 72;
      if (optionIndex === 1 && (mCat === 'blade' || mCat === 'blunt' || mCat === 'rope' || hasAnyKeyword(mName, ['กดน้ำ']))) score += 68;
      if (optionIndex === 2 && hasAnyKeyword(mName, ['ห้องเย็น', 'วางเพลิง', 'ก๊าซ', 'ยาสลบ', 'คลอโรฟอร์ม'])) score += 60;
      if (optionIndex === 3 && hasAnyKeyword(mName, ['ยานอนหลับ', 'อินซูลิน', 'ห้องเย็น', 'เห็ด', 'เมทานอล'])) score += 62;
      if (optionIndex === 4 && hasAnyKeyword(mName, ['ไวรัส', 'แอนแทรกซ์', 'งดยา'])) score += 72;
      if (optionIndex === 5 && hasAnyKeyword(mName, ['สารหนู', 'ปรอท', 'งดยา', 'ยาเบื่อ', 'พิษ'])) score += 70;
      break;
    }

    case 'scene_04': {
      // สภาพอากาศ: 0:แดดจ้า, 1:พายุฝนฟ้าคะนอง, 2:แห้งแล้ง, 3:ชื้นแฉะ, 4:หนาวเย็น, 5:ร้อนอบอ้าว
      if (optionIndex === 1 && hasAnyKeyword(combined, ['ร่ม', 'โคลน', 'เปียก', 'ไฟฟ้า', 'สายไฟ'])) score += 72;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['เปียก', 'น้ำ', 'โคลน', 'อ่าง', 'ผ้าขนหนู', 'เหงื่อ', 'ฉมวก'])) score += 68;
      if (optionIndex === 4 && hasAnyKeyword(combined, ['ห้องเย็น', 'น้ำแข็ง', 'ผ้าพันคอ', 'หนาว'])) score += 78;
      if (optionIndex === 5 && hasAnyKeyword(combined, ['ไฟ', 'เพลิง', 'น้ำเดือด', 'เหงื่อ', 'ระเบิด', 'แก๊ส'])) score += 65;
      if (optionIndex === 2 && hasAnyKeyword(combined, ['ฝุ่น', 'ผง', 'ขี้เถ้า', 'แป้ง', 'สนิม'])) score += 50;
      break;
    }

    case 'scene_05': {
      // แรงจูงใจ: 0:ความเกลียดชัง, 1:อำนาจ, 2:เงินทอง, 3:ความรัก/ชู้สาว, 4:ความริษยา, 5:ความยุติธรรม/ล้างแค้น
      if (optionIndex === 2 && (eCat === 'currency' || hasAnyKeyword(combined, ['เงิน', 'พินัยกรรม', 'ประกัน', 'หนี้', 'เช็ค', 'ธนาคาร', 'จำนำ', 'พนัน', 'กระเป๋าสตางค์', 'ทอง', 'เพชร', 'ตู้เซฟ']))) score += 82;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['รัก', 'แต่งงาน', 'แหวน', 'หย่า', 'ลิปสติก', 'น้ำหอม', 'ครอบครัว', 'ต่างหู', 'สร้อย'])) score += 80;
      if (optionIndex === 0 && (mCat === 'blade' || mCat === 'blunt' || hasAnyKeyword(combined, ['ขู่ฆ่า', 'ขีดฆ่า']))) score += 55;
      if (optionIndex === 5 && hasAnyKeyword(combined, ['แบล็กเมล์', 'ขู่ฆ่า', 'ไดอารี่', 'ข่าว'])) score += 58;
      break;
    }

    case 'scene_06': {
      // ลักษณะคนร้าย: 0:ใจเย็นรอบคอบ, 1:โหดเหี้ยม, 2:เกรี้ยวกราด, 3:อ่อนแอแต่เจ้าเล่ห์, 4:ฉลาดแกมโกง, 5:วิปริต
      if (optionIndex === 0 && (mCat === 'poison' || mCat === 'medical' || hasAnyKeyword(mName, ['เก็บเสียง', 'ระเบิดเวลา', 'เบรก', 'ห้องเย็น']))) score += 65;
      if (optionIndex === 1 && (mCat === 'blade' || hasAnyKeyword(mName, ['เลื่อย', 'ขวาน', 'กรด', 'น้ำเดือด', 'กับดัก']))) score += 70;
      if (optionIndex === 2 && (mCat === 'blunt' || hasAnyKeyword(combined, ['กัด', 'ฉีกขาด', 'แตก', 'หัก']))) score += 62;
      if (optionIndex === 3 && (mCat === 'poison' || mCat === 'medical' || mCat === 'trap')) score += 60;
      if (optionIndex === 4 && (eCat === 'document' || hasAnyKeyword(combined, ['ปลอม', 'รหัส', 'พินัยกรรม', 'ประกัน', 'แบล็กเมล์']))) score += 68;
      break;
    }

    case 'scene_07': {
      // ท่าทางศพ: 0:นอนหงาย, 1:นอนคว่ำ, 2:นั่งพิง, 3:คุกเข่า, 4:ขดตัว, 5:แขวนลอย
      if (optionIndex === 5 && hasAnyKeyword(mName, ['เชือก', 'ลวด', 'เนกไท', 'เข็มขัด', 'โซ่', 'สายไฟ'])) score += 74;
      if (optionIndex === 4 && (mCat === 'poison' || hasAnyKeyword(mName, ['ห้องเย็น', 'กรด', 'น้ำเดือด']))) score += 68;
      if (optionIndex === 0 && hasAnyKeyword(mName, ['หมอน', 'ยานอนหลับ', 'คลอโรฟอร์ม', 'อ่างน้ำ'])) score += 58;
      if (optionIndex === 1 && hasAnyKeyword(mName, ['กดน้ำ', 'ตก', 'แทง'])) score += 56;
      if (optionIndex === 2 && hasAnyKeyword(combined, ['แก้ว', 'ซิการ์', 'เอกสาร', 'ทำงาน', 'พิษ'])) score += 45;
      break;
    }

    case 'scene_08': {
      // สภาพที่เกิดเหตุ: 0:สะอาดเรียบร้อย, 1:รกรุงรัง, 2:ถูกจัดฉาก, 3:พังยับเยิน, 4:มีรอยต่อสู้, 5:ปิดตายจากด้านใน
      if (optionIndex === 0 && (mCat === 'poison' || mCat === 'medical')) score += 68;
      if (optionIndex === 2 && (mCat === 'trap' || hasAnyKeyword(mName, ['เบรก', 'อ่างน้ำ', 'แก๊ส', 'ตก', 'งดยา']))) score += 78;
      if (optionIndex === 3 && (mCat === 'fire' || mCat === 'heavy' || hasAnyKeyword(mName, ['ระเบิด', 'ชน', 'ขวาน', 'เลื่อย']))) score += 80;
      if (optionIndex === 4 && (mCat === 'blade' || mCat === 'blunt' || mCat === 'rope' || hasAnyKeyword(combined, ['กัด', 'เล็บ', 'ฉีกขาด', 'แตก', 'หัก', 'ขาดครึ่ง', 'กระดุม']))) score += 76;
      if (optionIndex === 5 && hasAnyKeyword(combined, ['ก๊าซ', 'ห้องเย็น', 'กุญแจ', 'คีย์การ์ด', 'ประตู'])) score += 72;
      break;
    }

    case 'scene_09': {
      // สีหน้า: 0:สงบนิ่ง, 1:ดิ้นรนทรมาน, 2:หวาดกลัว, 3:เจ็บปวด, 4:ว่างเปล่า, 5:โกรธแค้น
      if (optionIndex === 0 && hasAnyKeyword(mName, ['ยานอนหลับ', 'คลอโรฟอร์ม', 'ยาสลบ', 'ก๊าซ', 'เข็มฉีดยา', 'อินซูลิน'])) score += 80;
      if (optionIndex === 1 && (mCat === 'rope' || mCat === 'poison' || hasAnyKeyword(mName, ['กดน้ำ', 'กรด', 'ไฟ', 'ไฟฟ้า']))) score += 78;
      if (optionIndex === 3 && (mCat === 'blade' || mCat === 'blunt' || mCat === 'gun' || hasAnyKeyword(mName, ['น้ำเดือด', 'กับดัก']))) score += 72;
      if (optionIndex === 2 && hasAnyKeyword(mName, ['ตก', 'ชน', 'ปืน', 'ขู่'])) score += 58;
      break;
    }

    case 'scene_10': {
      // กลิ่นในที่เกิดเหตุ: 0:กลิ่นคาวเลือด, 1:กลิ่นสารเคมี, 2:กลิ่นไหม้, 3:กลิ่นน้ำหอม, 4:กลิ่นเหม็นเน่า, 5:ไม่มีกลิ่นผิดปกติ
      if (optionIndex === 0 && (mCat === 'blade' || mCat === 'gun' || hasAnyKeyword(combined, ['เลือด', 'มีด', 'ขวาน', 'เลื่อย', 'หอก']))) score += 90;
      if (optionIndex === 1 && (mCat === 'poison' || mCat === 'medical' || hasAnyKeyword(combined, ['สาร', 'กรด', 'คลอรีน', 'ฟอกขาว', 'ฆ่าแมลง', 'คลอโรฟอร์ม', 'น้ำมัน', 'สเปรย์', 'เมทานอล', 'พิษ', 'ยา']))) score += 92;
      if (optionIndex === 2 && (mCat === 'fire' || mCat === 'electric' || hasAnyKeyword(combined, ['ไฟ', 'ระเบิด', 'ไหม้', 'เขม่า', 'บุหรี่', 'ซิการ์', 'ไม้ขีด', 'ไฟแช็ก', 'แก๊ส']))) score += 94;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['น้ำหอม', 'ลิปสติก', 'แป้งพัฟ', 'เทียน', 'ดอกไม้'])) score += 90;
      if (optionIndex === 4 && hasAnyKeyword(combined, ['เน่า', 'เห็ด', 'แอนแทรกซ์', 'โคลน'])) score += 62;
      if (optionIndex === 5 && (mCat === 'rope' || mCat === 'blunt' || mCat === 'trap')) score += 55;
      break;
    }

    case 'scene_11': {
      // อาชีพเหยื่อ: 0:นักธุรกิจ, 1:นักวิชาการ, 2:ตำรวจ/ทหาร, 3:ศิลปิน, 4:แพทย์/พยาบาล, 5:บุคคลทั่วไป
      if (optionIndex === 0 && hasAnyKeyword(combined, ['พินัยกรรม', 'สัญญา', 'ธนาคาร', 'เช็ค', 'สูท', 'กระเป๋าเอกสาร', 'ตู้เซฟ', 'โรงแรม', 'กอล์ฟ', 'ซิการ์', 'ไวน์'])) score += 68;
      if (optionIndex === 1 && hasAnyKeyword(combined, ['ปากกา', 'โน้ต', 'รหัส', 'แผนที่', 'นิตยสาร', 'แว่นตา'])) score += 58;
      if (optionIndex === 2 && (mCat === 'gun' || hasAnyKeyword(combined, ['ปืน', 'กระสุน', 'เขม่า']))) score += 62;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['เปียโน', 'รูปปั้น', 'สเปรย์', 'ภาพถ่าย', 'น้ำหอม', 'ผ้าไหม'])) score += 64;
      if (optionIndex === 4 && (mCat === 'medical' || hasAnyKeyword(combined, ['ผ่าตัด', 'เข็มฉีดยา', 'อินซูลิน', 'ใบสั่งยา', 'ร้านขายยา', 'สุขภาพ', 'ไวรัส']))) score += 84;
      if (optionIndex === 5) score += 12;
      break;
    }

    case 'scene_12': {
      // ช่วงเวลาเกิดเหตุ: 0:รุ่งสาง, 1:ตอนเช้า, 2:ตอนเที่ยง, 3:ตอนบ่าย, 4:ตอนเย็น, 5:กลางดึก
      if (optionIndex === 5 && hasAnyKeyword(combined, ['ดึก', 'ข้ามคืน', 'นอนหลับ', 'หมอน', 'เทียน', 'โรงแรม', 'มืด'])) score += 68;
      if (optionIndex === 1 && hasAnyKeyword(combined, ['กาแฟ', 'หนังสือพิมพ์', 'มีดโกน', 'แปรง'])) score += 52;
      if (optionIndex === 4 && hasAnyKeyword(combined, ['งานเลี้ยง', 'ไวน์', 'อาหาร', 'ครัว'])) score += 48;
      if (optionIndex === 5) score += 16;
      break;
    }

    case 'scene_13': {
      // ประเภทเบาะแสที่หลงเหลือ: 0:ธรรมชาติ/ชีวภาพ, 1:ของสะสม/เครื่องประดับ, 2:ของใช้ในบ้าน, 3:เอกสาร/กระดาษ, 4:อาหาร/ยา/เครื่องดื่ม, 5:โลหะ/อุปกรณ์/เทคโนโลยี
      if (optionIndex === 0 && (eCat === 'bio' || eCat === 'nature' || hasAnyKeyword(eName, ['ผม', 'เลือด', 'ผิวหนัง', 'เล็บ', 'น้ำลาย', 'เหงื่อ', 'ฟัน', 'ขน', 'โคลน', 'กัด', 'นิ้วมือ']))) score += 92;
      if (optionIndex === 1 && (eCat === 'accessory' || eCat === 'currency' || hasAnyKeyword(eName, ['แหวน', 'สร้อย', 'ต่างหู', 'นาฬิกา', 'เข็มกลัด', 'พระเครื่อง', 'น้ำหอม', 'ลิปสติก', 'แป้ง', 'แว่น', 'ซิปโป้']))) score += 90;
      if (optionIndex === 2 && (eCat === 'fabric' || hasAnyKeyword(eName, ['ร่ม', 'หวี', 'กิ๊บ', 'กระดุม', 'พรม', 'เทียน', 'ทิชชู', 'กระเป๋า', 'รองเท้า', 'ผ้า']))) score += 78;
      if (optionIndex === 3 && (eCat === 'document' || hasAnyKeyword(eName, ['จดหมาย', 'พินัยกรรม', 'ใบเสร็จ', 'ตั๋ว', 'นามบัตร', 'ไดอารี่', 'สัญญา', 'กรมธรรม์', 'ใบแจ้งหนี้', 'ภาพถ่าย', 'แผนที่', 'บัตร', 'หนังสือเดินทาง', 'ใบสั่งยา', 'หนังสือพิมพ์', 'โน้ต', 'ซอง', 'ใบขับขี่', 'เช็ค', 'ใบหย่า', 'สมุด', 'การ์ด', 'โพย', 'นิตยสาร', 'ปฏิทิน']))) score += 96;
      if (optionIndex === 4 && (eCat === 'food' || mCat === 'poison' || mCat === 'medical' || hasAnyKeyword(combined, ['แก้ว', 'ยา', 'ไวน์', 'อาหาร', 'ผงแป้ง', 'เห็ด', 'พิษ', 'เมทานอล', 'ดื่ม']))) score += 88;
      if (optionIndex === 5 && (eCat === 'tool' || eCat === 'tech' || hasAnyKeyword(eName, ['กุญแจ', 'ปลอกกระสุน', 'กระสุน', 'คีย์การ์ด', 'ไฟแช็ก', 'โลหะ', 'สนิม', 'น้ำมันเครื่อง', 'ล้อยาง', 'มือถือ', 'โทรศัพท์', 'แฟลชไดรฟ์']))) score += 90;
      break;
    }

    case 'scene_14': {
      // เสียงที่ได้ยิน: 0:เสียงกรีดร้อง, 1:เสียงปืน/ระเบิด, 2:เสียงของแตก, 3:เสียงทะเลาะวิวาท, 4:เสียงฝีเท้า, 5:เงียบสนิท
      if (optionIndex === 1 && ((mCat === 'gun' && !mName.includes('เก็บเสียง') && !mName.includes('หน้าไม้')) || hasAnyKeyword(mName, ['ระเบิด', 'ลูกซอง', 'ปืนพก', 'ไรเฟิล']))) score += 96;
      if (optionIndex === 2 && hasAnyKeyword(combined, ['กระจก', 'ขวด', 'แก้ว', 'แตก', 'กระถาง', 'รูปปั้น', 'เลนส์', 'ตลับ'])) score += 86;
      if (optionIndex === 0 && (mCat === 'blade' || hasAnyKeyword(mName, ['ตก', 'น้ำเดือด', 'กรด', 'ไฟ', 'กับดัก']))) score += 68;
      if (optionIndex === 3 && (mCat === 'blunt' || hasAnyKeyword(combined, ['กัด', 'เล็บ', 'ฉีกขาด', 'ขู่', 'หย่า']))) score += 66;
      if (optionIndex === 4 && hasAnyKeyword(combined, ['รองเท้า', 'รอยเท้า', 'โคลน', 'ประตู'])) score += 64;
      if (optionIndex === 5 && (mCat === 'poison' || mCat === 'medical' || hasAnyKeyword(mName, ['เก็บเสียง', 'หมอน', 'นอนหลับ', 'คลอโรฟอร์ม', 'เชือก', 'ลวด', 'ก๊าซ']))) score += 84;
      break;
    }

    case 'scene_15': {
      // ขนาดของหลักฐาน: 0:เล็กมาก/มองแทบไม่เห็น, 1:พอดีมือ, 2:ขนาดกลาง, 3:ใหญ่/หนัก, 4:ยาว/เรียว, 5:เป็นผง/ของเหลว
      if (optionIndex === 0 && hasAnyKeyword(eName, ['รอยนิ้วมือ', 'ผิวหนัง', 'เล็บ', 'คอนแทคเลนส์', 'กระดุม', 'ต่างหู', 'กิ๊บ', 'ขนนก', 'ขนสัตว์', 'ปลอกกระสุน', 'เข็มกลัด', 'ฟัน'])) score += 86;
      if (optionIndex === 1 && hasAnyKeyword(eName, ['นาฬิกา', 'แหวน', 'ไฟแช็ก', 'กุญแจ', 'ลิปสติก', 'ตลับแป้ง', 'กระเป๋าสตางค์', 'พระ', 'นามบัตร', 'บัตร', 'คีย์การ์ด', 'ตั๋ว', 'ใบขับขี่', 'ไม้ขีด', 'ก้นบุหรี่', 'ซิการ์', 'ขวดน้ำหอม'])) score += 78;
      if (optionIndex === 2 && hasAnyKeyword(eName, ['จดหมาย', 'เอกสาร', 'พินัยกรรม', 'สมุด', 'หนังสือ', 'ภาพถ่าย', 'แผนที่', 'แว่นตา', 'นิตยสาร', 'ปฏิทิน', 'กระเป๋าเอกสาร', 'ใบเสร็จ', 'สัญญา'])) score += 72;
      if (optionIndex === 3 && (mCat === 'heavy' || hasAnyKeyword(combined, ['ลากของหนัก', 'ล้อยาง', 'ประตู', 'กระถาง', 'รูปปั้น', 'ค้อนปอนด์', 'ดัมเบล', 'รถ']))) score += 82;
      if (optionIndex === 4 && hasAnyKeyword(combined, ['เส้นผม', 'สร้อยคอ', 'ปากกา', 'หวี', 'ร่ม', 'เชือก', 'ลวด', 'ดาบ', 'ท่อ', 'ไม้เบสบอล', 'ไม้กอล์ฟ', 'ไม้เท้า', 'หอก', 'สายไฟ', 'เนกไท', 'เข็มขัด'])) score += 82;
      if (optionIndex === 5 && hasAnyKeyword(combined, ['ผง', 'แป้ง', 'เขม่า', 'ขี้เถ้า', 'คราบ', 'น้ำลาย', 'เหงื่อ', 'เลือด', 'น้ำมัน', 'หมึก', 'น้ำตาเทียน', 'สนิม', 'สีสเปรย์', 'พิษ', 'กรด', 'ปรอท', 'เมทานอล'])) score += 90;
      break;
    }

    case 'scene_16': {
      // วัสดุหลักของวัตถุพยาน: 0:โลหะ, 1:ไม้/กระดาษ, 2:พลาสติก/ยาง, 3:แก้ว/เซรามิก, 4:ผ้า/เส้นใย, 5:สารเคมี/ชีวภาพ
      if (optionIndex === 0 && hasAnyKeyword(combined, ['โลหะ', 'เหล็ก', 'ทอง', 'เงิน', 'เพชร', 'กุญแจ', 'ปลอกกระสุน', 'นาฬิกา', 'แหวน', 'สร้อย', 'ต่างหู', 'เข็มกลัด', 'กิ๊บ', 'ซิปโป้', 'สนิม', 'มีด', 'ปืน', 'ค้อน', 'ประแจ', 'กรรไกร', 'ชะแลง', 'ดัมเบล', 'โซ่', 'ลวด', 'กระทะ', 'เชิงเทียน', 'ถ้วยรางวัล'])) score += 86;
      if (optionIndex === 1 && (eCat === 'document' || hasAnyKeyword(combined, ['กระดาษ', 'จดหมาย', 'พินัยกรรม', 'ใบเสร็จ', 'ตั๋ว', 'สมุด', 'หนังสือ', 'แผนที่', 'ภาพถ่าย', 'โน้ต', 'ซอง', 'เช็ค', 'ไม้', 'ไม้ขีด', 'ทิชชู', 'นิตยสาร', 'ปฏิทิน', 'โพย']))) score += 88;
      if (optionIndex === 2 && hasAnyKeyword(combined, ['พลาสติก', 'ยาง', 'ล้อยาง', 'คีย์การ์ด', 'บัตร', 'ใบขับขี่', 'หวี', 'คอนแทคเลนส์', 'ไนลอน', 'สายไฟ', 'ร่ม'])) score += 84;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['แก้ว', 'กระจก', 'ขวด', 'เลนส์', 'แว่น', 'กระถาง', 'เซรามิก'])) score += 88;
      if (optionIndex === 4 && (eCat === 'fabric' || hasAnyKeyword(combined, ['ผ้า', 'พรม', 'เสื้อ', 'กระดุม', 'ไหม', 'ขนหนู', 'หมอน', 'พันคอ', 'เชือกป่าน', 'เนกไท', 'หนัง']))) score += 84;
      if (optionIndex === 5 && (eCat === 'bio' || hasAnyKeyword(combined, ['เลือด', 'ผม', 'ผิวหนัง', 'เล็บ', 'น้ำลาย', 'เหงื่อ', 'ฟัน', 'ขน', 'นิ้วมือ', 'แป้ง', 'เขม่า', 'น้ำมัน', 'หมึก', 'ลิปสติก', 'น้ำหอม', 'พิษ', 'ยา', 'กรด', 'สาร', 'โคลน']))) score += 88;
      break;
    }

    case 'scene_17': {
      // รูปร่างคนร้าย: 0:สูงใหญ่, 1:ผอมบาง, 2:กำยำแข็งแรง, 3:เตี้ย/สันทัด, 4:รูปร่างสมส่วน, 5:ไม่สามารถระบุได้
      if (optionIndex === 2 && (mCat === 'heavy' || mCat === 'blunt' || hasAnyKeyword(combined, ['ลากของหนัก', 'บีบคอ', 'ค้อนปอนด์', 'ดัมเบล', 'ขวาน', 'ชะแลง']))) score += 68;
      if (optionIndex === 1 && hasAnyKeyword(combined, ['น้ำหอม', 'ลิปสติก', 'แป้งพัฟ', 'ผมยาว', 'ต่างหู', 'พิษ', 'ยา'])) score += 52;
      if (optionIndex === 5 && (mCat === 'poison' || mCat === 'medical' || mCat === 'gun' || mCat === 'trap')) score += 58;
      break;
    }

    case 'scene_18': {
      // ความสัมพันธ์กับเหยื่อ: 0:คนในครอบครัว, 1:คนรัก/คู่สมรส, 2:เพื่อนสนิท, 3:เพื่อนร่วมงาน, 4:คู่อริ/ศัตรู, 5:คนแปลกหน้า
      if (optionIndex === 0 && hasAnyKeyword(combined, ['ครอบครัว', 'พินัยกรรม', 'ตระกูล', 'กุญแจสำรองบ้าน', 'ประกันชีวิต'])) score += 78;
      if (optionIndex === 1 && hasAnyKeyword(combined, ['รัก', 'แต่งงาน', 'แหวน', 'หย่า', 'ลิปสติก', 'โรงแรม'])) score += 78;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['พนักงาน', 'ทนาย', 'เอกสาร', 'สัญญา', 'บริษัท', 'กระเป๋าเอกสาร', 'สูท'])) score += 72;
      if (optionIndex === 4 && hasAnyKeyword(combined, ['ขู่ฆ่า', 'แบล็กเมล์', 'หนี้', 'กู้ยืม', 'พนัน'])) score += 70;
      if (optionIndex === 2 && hasAnyKeyword(combined, ['งานเลี้ยง', 'ไวน์', 'แก้ว', 'ตั๋วหนัง'])) score += 54;
      break;
    }

    case 'scene_19': {
      // ความคืบหน้าของคดี: 0:พบเบาะแสสำคัญ, 1:ถึงทางตัน, 2:มีพยานเห็นเหตุการณ์, 3:หลักฐานขัดแย้งกัน, 4:ซ่อนเร้นแนบเนียน, 5:ใกล้ปิดคดีแล้ว
      if (optionIndex === 4 && (mCat === 'poison' || mCat === 'medical' || mCat === 'trap' || hasAnyKeyword(combined, ['ปลอม', 'รหัส', 'ลับ', 'เก็บเสียง']))) score += 64;
      if (optionIndex === 0 && (eCat === 'bio' || eCat === 'document' || hasAnyKeyword(combined, ['นิ้วมือ', 'เลือด', 'พินัยกรรม', 'ปลอกกระสุน']))) score += 58;
      break;
    }

    case 'scene_20': {
      // ผลกระทบหลังเกิดเหตุ: 0:เหยื่อเสียชีวิตทันที, 1:พยายามขอความช่วยเหลือ, 2:ถูกเคลื่อนย้ายศพ, 3:มีการทำลายหลักฐาน, 4:เหยื่อไม่ทันตั้งตัว, 5:เกิดเหตุซ้ำซ้อน
      if (optionIndex === 0 && (mCat === 'gun' || mCat === 'electric' || hasAnyKeyword(mName, ['ระเบิด', 'ตก', 'ชน', 'ไซยาไนด์']))) score += 72;
      if (optionIndex === 1 && hasAnyKeyword(combined, ['ขูดขีด', 'เล็บ', 'ผิวหนัง', 'กัด', 'ทิชชู'])) score += 68;
      if (optionIndex === 2 && hasAnyKeyword(combined, ['ลากของหนัก', 'ล้อยาง', 'ห้องเย็น', 'โคลน'])) score += 78;
      if (optionIndex === 3 && (mCat === 'fire' || hasAnyKeyword(combined, ['ไฟ', 'ไหม้', 'ฉีกขาด', 'ฟอกขาว', 'กรด', 'ขีดฆ่า', 'ขี้เถ้า']))) score += 80;
      if (optionIndex === 4 && (mCat === 'poison' || mCat === 'medical' || hasAnyKeyword(mName, ['นอนหลับ', 'เก็บเสียง', 'คลอโรฟอร์ม', 'เบรก']))) score += 70;
      break;
    }

    case 'scene_21': {
      // เสื้อผ้าของเหยื่อ: 0:เรียบร้อยสมบูรณ์, 1:ฉีกขาด, 2:เปื้อนเลือด, 3:เปียกชื้น, 4:สกปรกมีฝุ่น, 5:ถูกถอดออกบางส่วน
      if (optionIndex === 0 && (mCat === 'poison' || mCat === 'medical')) score += 72;
      if (optionIndex === 1 && (mCat === 'blade' || hasAnyKeyword(combined, ['กระดุม', 'ฉีกขาด', 'สร้อยคอขาด', 'กัด', 'เล็บ', 'กับดัก']))) score += 76;
      if (optionIndex === 2 && (mCat === 'blade' || mCat === 'gun' || hasAnyKeyword(combined, ['เลือด', 'มีด', 'ขวาน', 'เลื่อย', 'ปืน']))) score += 88;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['น้ำ', 'อ่าง', 'เปียก', 'ร่ม', 'ฉมวก', 'เหงื่อ', 'ผ้าขนหนู'])) score += 86;
      if (optionIndex === 4 && hasAnyKeyword(combined, ['ฝุ่น', 'โคลน', 'แป้ง', 'ขี้เถ้า', 'เขม่า', 'ลาก', 'อิฐ', 'กระถาง'])) score += 78;
      if (optionIndex === 5 && hasAnyKeyword(combined, ['อ่างอาบน้ำ', 'ห้องน้ำ', 'เนกไท', 'เข็มขัด', 'ผ้าพันคอ', 'รองเท้า'])) score += 64;
      break;
    }

    case 'scene_22': {
      // สิ่งที่หายไป: 0:เงินสด/ของมีค่า, 1:เอกสารสำคัญ, 2:โทรศัพท์/อุปกรณ์สื่อสาร, 3:กุญแจ, 4:อาวุธสังหาร, 5:ไม่มีอะไรหายไป
      if (optionIndex === 0 && (eCat === 'currency' || hasAnyKeyword(combined, ['กระเป๋าสตางค์ว่างเปล่า', 'เงิน', 'ตู้เซฟ', 'จำนำ', 'เพชร', 'ทอง', 'แหวน']))) score += 84;
      if (optionIndex === 1 && (eCat === 'document' || hasAnyKeyword(combined, ['พินัยกรรม', 'ไดอารี่', 'สัญญา', 'เอกสาร', 'หนังสือเดินทาง']))) score += 76;
      if (optionIndex === 2 && (eCat === 'tech' || hasAnyKeyword(combined, ['โทรศัพท์', 'มือถือ', 'ซิม']))) score += 84;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['กุญแจ', 'คีย์การ์ด', 'พวงกุญแจ'])) score += 90;
      if (optionIndex === 4 && (mCat === 'gun' || mCat === 'blade' || mCat === 'blunt')) score += 52;
      if (optionIndex === 5 && (mCat === 'poison' || mCat === 'medical' || mCat === 'trap')) score += 48;
      break;
    }

    case 'scene_23': {
      // แสงสว่าง: 0:สว่างจ้า, 1:สลัวๆ, 2:มืดสนิท, 3:แสงไฟกะพริบ, 4:แสงธรรมชาติ, 5:แสงเทียน/เปลวไฟ
      if (optionIndex === 5 && (mCat === 'fire' || hasAnyKeyword(combined, ['เทียน', 'เชิงเทียน', 'ไฟแช็ก', 'ไม้ขีด', 'ไฟ', 'เพลิง', 'ระเบิด', 'ซิการ์', 'บุหรี่']))) score += 88;
      if (optionIndex === 3 && (mCat === 'electric' || hasAnyKeyword(combined, ['ไฟฟ้า', 'สายไฟ']))) score += 82;
      if (optionIndex === 4 && hasAnyKeyword(combined, ['ระเบียง', 'กลางแจ้ง', 'โคลน', 'รถ', 'กระถาง', 'กิ่งไม้', 'แว่นกันแดด'])) score += 68;
      if (optionIndex === 2 && hasAnyKeyword(combined, ['ดึก', 'นอนหลับ', 'หมอน', 'ห้องเย็น', 'โรงแรม'])) score += 60;
      if (optionIndex === 1 && hasAnyKeyword(combined, ['ไวน์', 'บาร์', 'งานเลี้ยง', 'รัก'])) score += 50;
      break;
    }

    case 'scene_24': {
      // ร่องรอยการเข้าออก: 0:ประตูถูกงัด, 1:หน้าต่างเปิดทิ้งไว้, 2:ใช้กุญแจจริง, 3:ปีนเข้าทางระเบียง, 4:ไม่มีร่องรอยบุกรุก, 5:รอยเท้ามุ่งหน้าออก
      if (optionIndex === 0 && hasAnyKeyword(combined, ['ชะแลง', 'ไขควง', 'ประแจ', 'ขูดขีดบนประตู', 'ประตู', 'กิ๊บ'])) score += 84;
      if (optionIndex === 1 && hasAnyKeyword(combined, ['ก๊าซ', 'กระจก', 'ลม', 'หนี'])) score += 58;
      if (optionIndex === 2 && hasAnyKeyword(combined, ['กุญแจ', 'คีย์การ์ด', 'พวงกุญแจ'])) score += 92;
      if (optionIndex === 3 && hasAnyKeyword(combined, ['ระเบียง', 'เชือก', 'กระถาง'])) score += 86;
      if (optionIndex === 4 && (mCat === 'poison' || mCat === 'medical' || hasAnyKeyword(combined, ['ครอบครัว', 'แต่งงาน', 'อาหาร', 'แก้ว']))) score += 66;
      if (optionIndex === 5 && hasAnyKeyword(combined, ['รอยรองเท้า', 'รอยเท้า', 'โคลน', 'ล้อยาง', 'ตั๋วเครื่องบิน'])) score += 88;
      break;
    }

    default:
      break;
  }

  // Deterministic tie-breaker using keyword hits across card category descriptions (NO Math.random!)
  const catDesc = `${MEANS_CATEGORY_LABEL[mCat] ?? ''} ${EVIDENCE_CATEGORY_LABEL[eCat] ?? ''}`;
  score += countKeywordHits(catDesc, rawTokens) * 6;

  return score;
}

export function pickBestForensicBulletByKeywords(
  tile: SceneTile,
  meansCard: MeansCard,
  evidenceCard: EvidenceCard
): number {
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < tile.options.length; i++) {
    const sc = scoreForensicOption(tile, i, meansCard, evidenceCard);
    if (sc > bestScore) {
      bestScore = sc;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function pickBestForensicReplaceByKeywords(
  currentTiles: ActiveSceneTile[],
  newTile: SceneTile,
  meansCard: MeansCard,
  evidenceCard: EvidenceCard
): { replaceTileId: string; newBulletIndex: number } {
  const replaceable = currentTiles.filter((t) => t.kind === 'scene');
  // Replace the existing scene tile whose current bullet has the LOWEST relevance score
  let worstTile = replaceable[0];
  let worstScore = Infinity;
  for (const t of replaceable) {
    const sc =
      t.bulletIndex !== null
        ? scoreForensicOption(t, t.bulletIndex, meansCard, evidenceCard)
        : -100;
    if (sc < worstScore) {
      worstScore = sc;
      worstTile = t;
    }
  }
  return {
    replaceTileId: worstTile.id,
    newBulletIndex: pickBestForensicBulletByKeywords(
      newTile,
      meansCard,
      evidenceCard
    ),
  };
}

// ============================================================================
// 3. AI FORENSIC SCIENTIST CLUE PLACEMENT (STAGE 2 — STRICT LOGICAL CLUES)
// ============================================================================
export async function pickAiForensicBullets(
  meansCard: MeansCard,
  evidenceCard: EvidenceCard,
  tiles: ActiveSceneTile[]
): Promise<{ placements: Record<string, number>; error?: string }> {
  const meansDesc = `${meansCard.name} (${MEANS_CATEGORY_LABEL[meansCard.category] ?? meansCard.category})`;
  const evidenceDesc = `${evidenceCard.name} (${EVIDENCE_CATEGORY_LABEL[evidenceCard.category] ?? evidenceCard.category})`;

  const systemInstruction = [
    `คุณคือนิติเวชในเกมสืบสวน หน้าที่ของคุณคือเลือกตัวเลือกจากแผ่นป้ายเบาะแสที่มีอยู่ ที่สามารถอธิบายหรือสื่อถึง [การ์ดอาวุธสีฟ้า: ${meansDesc}] และ [การ์ดหลักฐานสีแดง: ${evidenceDesc}] ได้อย่างสมเหตุสมผลและตรงความหมายที่สุด`,
    `(เช่น ถ้าอาวุธคือ 'ยาพิษ' และหลักฐานคือ 'แก้วน้ำ' ให้เลือกเบาะแสเกี่ยวกับ 'การดื่ม/สารเคมี/ไร้ร่องรอยบาดแผล')`,
    `ห้ามเลือกตัวเลือกที่ไม่เกี่ยวข้องเด็ดขาด ให้ตอบกลับมาเป็น JSON ของตัวเลือกที่ตรงที่สุดเท่านั้น`,
    `กฎสำคัญ: ห้ามเลือกสาเหตุการตายหรือร่องรอยบนศพที่ขัดแย้งกับอาวุธจริงโดยเด็ดขาด เช่น อาวุธเป็นยาพิษห้ามเลือก "เสียเลือดมาก" หรือ "รอยกระสุน"`,
  ].join('\n');

  const tileList = tiles
    .map(
      (t) =>
        `${t.id} (${t.title}): ${t.options.map((opt, idx) => `${idx}=${opt}`).join(' | ')}`
    )
    .join('\n');

  const userPrompt = [
    `การ์ดอาวุธ (สีฟ้า) ของจริง: ${meansDesc}`,
    `การ์ดหลักฐาน (สีแดง) ของจริง: ${evidenceDesc}`,
    ``,
    `แผ่นป้ายเบาะแสทั้งหมดบนโต๊ะ (${tiles.length} แผ่น):`,
    tileList,
    ``,
    `วิเคราะห์ความเชื่อมโยงทางตรรกะและบริบทของคดี แล้วตอบเป็น JSON รูปแบบ {"picks": [{"tileId": "tile_cause", "optionIndex": 0}, ...]} ให้ครบทั้ง ${tiles.length} แผ่นเท่านั้น`,
  ].join('\n');

  const res = await callLlm(systemInstruction, userPrompt, {
    jsonMode: true,
    temperature: 0.15,
    timeoutMs: 12000,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        picks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              tileId: { type: Type.STRING },
              optionIndex: { type: Type.INTEGER },
            },
          },
        },
      },
    },
  });

  const placements: Record<string, number> = {};
  if (res.text) {
    try {
      const cleaned = res.text
        .replace(/^```json\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as {
        picks?: Array<{ tileId?: string; optionIndex?: number }>;
      };
      for (const p of parsed.picks ?? []) {
        if (
          p.tileId &&
          typeof p.optionIndex === 'number' &&
          Number.isInteger(p.optionIndex) &&
          p.optionIndex >= 0 &&
          p.optionIndex <= 5
        ) {
          placements[p.tileId] = p.optionIndex;
        }
      }
    } catch {
      // handled cleanly by deterministic keyword matching below
    }
  }

  // Validate every tile & fill any missing/absurd pick using deterministic Keyword Matching (ZERO Math.random!)
  for (const t of tiles) {
    const picked = placements[t.id];
    const keywordBest = pickBestForensicBulletByKeywords(
      t,
      meansCard,
      evidenceCard
    );

    if (picked === undefined) {
      placements[t.id] = keywordBest;
    } else if (t.id === 'tile_cause' || t.id === 'scene_02') {
      // Sanity guard on critical medical tiles: prevent nonsensical LLM hallucinations
      const llmScore = scoreForensicOption(t, picked, meansCard, evidenceCard);
      const bestScore = scoreForensicOption(
        t,
        keywordBest,
        meansCard,
        evidenceCard
      );
      if (bestScore >= 70 && llmScore === 0) {
        placements[t.id] = keywordBest;
      }
    }
  }

  return { placements, error: res.error };
}

// ============================================================================
// 4. AI FORENSIC SCIENTIST TILE REPLACEMENT (ROUND 2 & 3 — ZERO Math.random)
// ============================================================================
export async function pickAiForensicReplace(
  meansCard: MeansCard,
  evidenceCard: EvidenceCard,
  currentTiles: ActiveSceneTile[],
  newTile: SceneTile
): Promise<{
  replaceTileId: string;
  newBulletIndex: number;
  error?: string;
}> {
  const replaceable = currentTiles.filter((t) => t.kind === 'scene');
  const meansDesc = `${meansCard.name} (${MEANS_CATEGORY_LABEL[meansCard.category] ?? meansCard.category})`;
  const evidenceDesc = `${evidenceCard.name} (${EVIDENCE_CATEGORY_LABEL[evidenceCard.category] ?? evidenceCard.category})`;

  const systemInstruction = [
    `คุณคือนิติเวชในเกมสืบสวน หน้าที่ของคุณคือเลือกเปลี่ยนแผ่นป้ายเบาะแสเก่าที่สื่อความหมายได้น้อยที่สุด 1 แผ่น แล้วเลือกตัวเลือกจากแผ่นป้ายใบใหม่ที่สามารถอธิบายหรือสื่อถึง [การ์ดอาวุธสีฟ้า: ${meansDesc}] และ [การ์ดหลักฐานสีแดง: ${evidenceDesc}] ได้อย่างสมเหตุสมผลและตรงความหมายที่สุด`,
    `ห้ามเลือกตัวเลือกที่ไม่เกี่ยวข้องเด็ดขาด ให้ตอบกลับมาเป็น JSON เท่านั้น`,
  ].join('\n');

  const userPrompt = [
    `การ์ดอาวุธ (สีฟ้า) ของจริง: ${meansDesc}`,
    `การ์ดหลักฐาน (สีแดง) ของจริง: ${evidenceDesc}`,
    `แผ่นป้ายเก่าที่เปลี่ยนได้: ${replaceable.map((t) => `${t.id}(${t.title}: ${t.bulletIndex !== null ? t.options[t.bulletIndex] : '-'})`).join(', ')}`,
    `แผ่นป้ายใบใหม่: ${newTile.title} -> ${newTile.options.map((o, i) => `${i}=${o}`).join(' | ')}`,
    `ตอบเป็น JSON: {"replaceTileId": "...", "newBulletIndex": 0}`,
  ].join('\n');

  const res = await callLlm(systemInstruction, userPrompt, {
    jsonMode: true,
    temperature: 0.15,
    timeoutMs: 12000,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        replaceTileId: { type: Type.STRING },
        newBulletIndex: { type: Type.INTEGER },
      },
    },
  });

  if (res.text) {
    try {
      const cleaned = res.text
        .replace(/^```json\s*/i, '')
        .replace(/```$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as {
        replaceTileId?: string;
        newBulletIndex?: number;
      };
      const validTile = replaceable.find((t) => t.id === parsed.replaceTileId);
      const validIdx =
        typeof parsed.newBulletIndex === 'number' &&
        Number.isInteger(parsed.newBulletIndex) &&
        parsed.newBulletIndex >= 0 &&
        parsed.newBulletIndex <= 5;
      if (validTile && validIdx) {
        const pickedIdx = parsed.newBulletIndex as number;
        const keywordBestIdx = pickBestForensicBulletByKeywords(
          newTile,
          meansCard,
          evidenceCard
        );
        const llmScore = scoreForensicOption(
          newTile,
          pickedIdx,
          meansCard,
          evidenceCard
        );
        const bestScore = scoreForensicOption(
          newTile,
          keywordBestIdx,
          meansCard,
          evidenceCard
        );
        return {
          replaceTileId: validTile.id,
          newBulletIndex:
            newTile.id === 'scene_02' && bestScore >= 70 && llmScore === 0
              ? keywordBestIdx
              : pickedIdx,
        };
      }
    } catch {
      // deterministic keyword fallback below
    }
  }

  const fallback = pickBestForensicReplaceByKeywords(
    currentTiles,
    newTile,
    meansCard,
    evidenceCard
  );
  return {
    replaceTileId: fallback.replaceTileId,
    newBulletIndex: fallback.newBulletIndex,
    error: res.error,
  };
}

// ============================================================================
// 5. AI MURDERER WITNESS HUNT
// ============================================================================
export async function pickAiWitnessTarget(
  candidates: Array<{ token: string; nickname: string }>,
  recentChat: ChatMessage[]
): Promise<{ targetToken: string; error?: string }> {
  const systemInstruction =
    'คุณคือฆาตกรในเกม CS Files ที่เพิ่งถูกจับได้ คุณมีโอกาสสุดท้ายยิง "พยาน" ให้ถูกเพื่อพลิกกลับมาชนะ วิเคราะห์จากแชทว่าใครแอบชี้นำแม่นผิดปกติโดยรู้ตัวคนร้าย ตอบเป็น JSON เท่านั้น';

  const chatStr = recentChat
    .filter((m) => m.kind === 'chat')
    .slice(-10)
    .map((m) => `${m.senderName}: ${m.text}`)
    .join('\n');

  const userPrompt = [
    `ผู้ต้องสงสัยที่น่าจะเป็นพยาน: ${candidates.map((c) => `${c.nickname}`).join(', ')}`,
    `แชทล่าสุด:\n${chatStr || '(ไม่มี)'}`,
    `ตอบเป็น JSON: {"targetNickname": "..."}`,
  ].join('\n');

  const res = await callLlm(systemInstruction, userPrompt, {
    jsonMode: true,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        targetNickname: { type: Type.STRING },
      },
    },
  });

  if (res.text) {
    try {
      const parsed = JSON.parse(res.text) as { targetNickname?: string };
      const match = candidates.find(
        (c) => c.nickname === parsed.targetNickname?.trim()
      );
      if (match) {
        return { targetToken: match.token };
      }
    } catch {
      // fallback below
    }
  }

  return {
    targetToken: candidates[Math.floor(Math.random() * candidates.length)].token,
    error: res.error,
  };
}

// ============================================================================
// 5B. DETERMINISTIC ROUND-3 DEDUCTION SOLVER (USED WHEN BOT MUST ACCUSE)
// ============================================================================
export function pickBestDeductionSolve(params: {
  botToken: string;
  role: RoleType;
  activeTiles: ActiveSceneTile[];
  candidates: Array<{
    token: string;
    nickname: string;
    meansCards: MeansCard[];
    evidenceCards: EvidenceCard[];
  }>;
  solveAttempts: SolveAttempt[];
  witnessSuspectTokens?: string[];
  preferredSuspectToken?: string;
}): {
  suspectToken: string;
  suspectNickname: string;
  meansCard: MeansCard;
  evidenceCard: EvidenceCard;
  score: number;
} | null {
  const {
    botToken,
    role,
    activeTiles,
    candidates,
    solveAttempts,
    witnessSuspectTokens = [],
    preferredSuspectToken,
  } = params;

  const triedKeys = new Set(
    solveAttempts.map(
      (a) => `${a.suspectToken}:${a.meansCard.id}:${a.evidenceCard.id}`
    )
  );

  const visibleTiles = activeTiles.filter(
    (t) => !t.isHiddenTemporarily && t.bulletIndex !== null
  );

  let pool = candidates.filter((c) => c.token !== botToken);
  if (preferredSuspectToken) {
    const exact = pool.filter((c) => c.token === preferredSuspectToken);
    if (exact.length > 0) pool = exact;
  } else if (role === 'witness' && witnessSuspectTokens.length > 0) {
    const witnessPool = pool.filter((c) =>
      witnessSuspectTokens.includes(c.token)
    );
    if (witnessPool.length > 0) pool = witnessPool;
  }

  let best: {
    suspectToken: string;
    suspectNickname: string;
    meansCard: MeansCard;
    evidenceCard: EvidenceCard;
    score: number;
  } | null = null;

  for (const suspect of pool) {
    for (const mCard of suspect.meansCards) {
      for (const eCard of suspect.evidenceCards) {
        const key = `${suspect.token}:${mCard.id}:${eCard.id}`;
        if (triedKeys.has(key)) continue;

        let totalScore = 0;
        for (const tile of visibleTiles) {
          if (tile.bulletIndex !== null) {
            totalScore += scoreForensicOption(
              tile,
              tile.bulletIndex,
              mCard,
              eCard
            );
          }
          if (
            tile.extraBulletIndex !== null &&
            tile.extraBulletIndex !== undefined
          ) {
            totalScore +=
              scoreForensicOption(tile, tile.extraBulletIndex, mCard, eCard) *
              0.7;
          }
        }

        if (!best || totalScore > best.score) {
          best = {
            suspectToken: suspect.token,
            suspectNickname: suspect.nickname,
            meansCard: mCard,
            evidenceCard: eCard,
            score: totalScore,
          };
        }
      }
    }
  }

  return best;
}

// ============================================================================
// 6. POST-GAME AI BOT REACTIONS (ALL AI BOTS DEBRIEF AFTER ROLE REVEAL)
// ============================================================================
export async function generatePostGameReactions(params: {
  winner: 'investigators' | 'murderer';
  reason: string;
  forensicName: string;
  murdererName: string;
  accompliceNames: string[];
  witnessName?: string;
  witnessHuntTargetName?: string;
  witnessHuntSuccess?: boolean;
  solutionMeans: string;
  solutionEvidence: string;
  solveAttempts: SolveAttempt[];
  recentChat: ChatMessage[];
  roleReveal: Array<{ nickname: string; role: RoleType }>;
  bots: Array<{
    token: string;
    nickname: string;
    role: RoleType;
    personality: AiPersonality;
  }>;
}): Promise<PostGameReaction[]> {
  const selected = params.bots.slice(0, 8);
  if (selected.length === 0) return [];

  const botDescriptions = selected
    .map(
      (b) =>
        `- ${b.nickname} | บทบาท: ${ROLE_METADATA[b.role].nameTh} | บุคลิก: ${b.personality.label} (อายุ ${b.personality.age} ปี) | สรรพนาม: ${b.personality.pronounRules}`
    )
    .join('\n');

  const roleList = params.roleReveal
    .map((r) => `${r.nickname}=${ROLE_METADATA[r.role].nameTh}`)
    .join(', ');

  const solveSummary =
    params.solveAttempts.length > 0
      ? params.solveAttempts
          .map(
            (a) =>
              `- รอบ ${a.round}: ${a.guesserName} ชี้ตัว ${a.suspectName} (${a.meansCard.name} + ${a.evidenceCard.name}) -> ${a.correct ? 'ถูก!' : 'ผิด!'}`
          )
          .join('\n')
      : '(ไม่มีใครชี้ตัวฆาตกรเลยตลอดทั้งเกม)';

  const chatHighlights = params.recentChat
    .filter((m) => m.kind === 'chat' || m.kind === 'solve')
    .slice(-12)
    .map((m) => `${m.senderName}: ${m.text}`)
    .join('\n');

  const systemInstruction = [
    `เกม CS Files (แฟ้มคดีปริศนา) เพิ่งจบลงและเปิดเผยบทบาทของทุกคนบนโต๊ะแล้ว!`,
    `ให้สร้าง "ความในใจ / เสียงบ่น / แซวกันหลังจบเกม" ให้บอท AI **ครบทุกคนตามรายชื่อด้านล่าง** (คนละ 1-2 ประโยค ยาวประมาณ 70-160 ตัวอักษร)`,
    `แนวทางการเขียนให้สนุกสมจริงเหมือนเพื่อนคนไทยเพิ่งเล่นบอร์ดเกมจบ:`,
    `- ทุกคนเพิ่งรู้ความจริงแล้วว่าใครเป็น ฆาตกร / ผู้สมรู้ร่วมคิด / นิติเวช / พยาน / ผู้สืบสวน`,
    `- ให้แต่ละคนพูดถึง **ความคิดของตัวเองตอนเล่น** และ **เอ่ยชื่อแซว บ่น หรือชมผู้เล่นคนอื่นแบบตรงๆ** เช่น:`,
    `  * นิติเวช: ได้ฤกษ์พูดสักที! บ่นว่าปักเบาะแสชัดขนาดนั้นทำไมไม่มีใครเก็ต หรือชมคนที่เดาออก`,
    `  * ฆาตกร: ขิงความเนียนถ้าชนะ หรือโอดครวญว่าโดนใครจับโป๊ะ / นิติเวชใบ้ตรงเกินถ้าแพ้`,
    `  * ผู้สมรู้ร่วมคิด: ขิงเรื่องปั่นโยนขี้ให้คนอื่น หรือบ่นฆาตกร/พยาน`,
    `  * พยาน: ระบายความลุ้นตอนต้องใบ้แบบเนียนๆ กลัวโดนยิงสวน`,
    `  * ผู้สืบสวน: ช็อกที่โดนฆาตกร/ผู้สมรู้ร่วมคิดหลอก, แซวเพื่อนที่ทายผิด หรือบ่นว่าคิดไว้แล้วเชียวแต่ไม่กล้าชี้ / บ่นนิติเวชใบ้ยาก`,
    `- ยึดบุคลิก อายุ และสรรพนามของบอทแต่ละคนอย่างเคร่งครัด ห้ามเขียนคำว่า "กู-มึง" ติดกันเป็นคำคู่`,
    ``,
    `รายชื่อบอท AI ที่ต้องสร้างความเห็นให้ครบทุกคน (${selected.length} คน):`,
    botDescriptions,
  ].join('\n');

  const userPrompt = [
    `ผู้ชนะ: ${params.winner === 'investigators' ? 'ฝ่ายสืบสวน' : 'ฝ่ายฆาตกร'}`,
    `สรุปผลเกม: ${params.reason}`,
    `บทบาททุกคน: ${roleList}`,
    `เฉลยความจริง: นิติเวช=${params.forensicName} | ฆาตกร=${params.murdererName}${params.accompliceNames.length > 0 ? ` | ผู้สมรู้ร่วมคิด=${params.accompliceNames.join(', ')}` : ''}${params.witnessName ? ` | พยาน=${params.witnessName}` : ''}`,
    `อาวุธจริง: ${params.solutionMeans} | หลักฐานจริง: ${params.solutionEvidence}`,
    ...(params.witnessHuntTargetName
      ? [
          `ช่วงยิงพยาน: ฆาตกรยิง ${params.witnessHuntTargetName} (${params.witnessHuntSuccess ? 'ยิงโดนพยานตัวจริง พลิกชนะ!' : 'ยิงพลาด!'})`,
        ]
      : []),
    ``,
    `ประวัติการชี้ตัวฆาตกร:`,
    solveSummary,
    ``,
    `แชทช่วงสำคัญระหว่างเกม:`,
    chatHighlights || '(ไม่มีแชท)',
    ``,
    `ตอบเป็น JSON ที่มีครบทั้ง ${selected.length} คนเท่านั้น: {"reactions": [{"nickname": "ชื่อบอทเป๊ะๆ", "text": "ความในใจและเสียงบ่นหลังจบเกม"}]}`,
  ].join('\n');

  const res = await callLlm(systemInstruction, userPrompt, {
    jsonMode: true,
    maxTokens: 1600,
    timeoutMs: 18000,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        reactions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              nickname: { type: Type.STRING },
              text: { type: Type.STRING },
            },
          },
        },
      },
    },
  });

  if (!res.text) return [];
  try {
    const parsed = JSON.parse(res.text) as {
      reactions?: Array<{ nickname?: string; text?: string }>;
    };
    const out: PostGameReaction[] = [];
    const usedTokens = new Set<string>();
    for (const r of parsed.reactions ?? []) {
      const rawName = (r.nickname ?? '').trim();
      if (!rawName || !r.text?.trim()) continue;
      const bot =
        selected.find((b) => b.nickname === rawName) ??
        selected.find(
          (b) =>
            !usedTokens.has(b.token) &&
            (rawName.includes(b.nickname) || b.nickname.includes(rawName))
        );
      if (bot && !usedTokens.has(bot.token)) {
        usedTokens.add(bot.token);
        out.push({
          token: bot.token,
          nickname: bot.nickname,
          role: bot.role,
          personalityLabel: bot.personality.label,
          text: r.text.trim().replace(/กู\s*-\s*มึง/g, 'กูกับมึง'),
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

