import {
  BUILTIN_SETTING_PRESETS,
  CHAT_STYLE_IDS,
  CHAT_STYLE_PRESETS,
  DEFAULT_CHAT_STYLE,
  FIELD_LIMITS,
  FREE_MODELS,
  type CharacterProfile,
  type ChatApiContent,
  type ChatMessage,
  type ChatStyleId,
  type CustomModel,
  type JournalSyncStatus,
  type OpenRouterChatCompletionResponse,
  type SettingPreset,
  type StyleConfigs,
  type UserPersona,
} from '../types/chat';

// --- Pure Normalization, Parsing & Formatting Helpers ---

export function getClampedCharacterHistory(history?: string): string {
  if (typeof history !== 'string') return '';
  return history.trim().slice(0, FIELD_LIMITS.characterHistory).trim();
}

export function hasRealStoryJournal(
  char:
    | Pick<CharacterProfile, 'journal' | 'history' | 'journalLastMessageId'>
    | null
    | undefined
): boolean {
  if (!char) return false;
  const cleanJournal = typeof char.journal === 'string' ? char.journal.trim() : '';
  if (!cleanJournal) return false;
  if ((char.journalLastMessageId ?? 0) > 0) return true;
  const rawHistory = typeof char.history === 'string' ? char.history.trim() : '';
  const clampedHistory = getClampedCharacterHistory(char.history);
  return cleanJournal !== rawHistory && cleanJournal !== clampedHistory;
}

export function getEffectiveStoryJournal(
  char:
    | Pick<CharacterProfile, 'journal' | 'history' | 'journalLastMessageId'>
    | null
    | undefined
): string {
  return hasRealStoryJournal(char) ? (char!.journal || '').trim() : '';
}

export function formatCharacterHistoryForJournalTranscript(
  charName: string,
  historyText: string
): string {
  return `[Character History / Backstory — ${charName}]: ${historyText}`;
}

export function normalizeMemories(
  value: unknown,
  fallbackObj?: Record<string, unknown>
): [string, string, string] {
  if (Array.isArray(value)) {
    return [
      typeof value[0] === 'string' ? value[0] : '',
      typeof value[1] === 'string' ? value[1] : '',
      typeof value[2] === 'string' ? value[2] : '',
    ];
  }
  if (fallbackObj) {
    return [
      typeof fallbackObj.memory1 === 'string' ? fallbackObj.memory1 : '',
      typeof fallbackObj.memory2 === 'string' ? fallbackObj.memory2 : '',
      typeof fallbackObj.memory3 === 'string' ? fallbackObj.memory3 : '',
    ];
  }
  return ['', '', ''];
}

export function stripTrailingInnerThoughts(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;

  let cleaned = trimmed;
  // Strip trailing bracketed inner-thought tags (e.g. "[Name's private inner thoughts: ...]", "[Inner thoughts: ...]")
  const bracketedSuffixRegex =
    /(?:(?:\r?\n)+\s*(?:---+\s*(?:\r?\n)+\s*)?|\s+)\[(?:[^\]\r\n]{1,80}'s\s+(?:private\s+|unspoken\s+)?)?(?:(?:private|unspoken)\s+)?(?:inner\s+thoughts?|internal\s+monologue)\s*:[^\]]*\]\s*$/i;
  // Strip trailing section-headed inner-thought blocks with a colon (e.g. "**Inner Thoughts:**\n...")
  const sectionColonSuffixRegex =
    /(?:\r?\n)+\s*(?:---+\s*(?:\r?\n)+\s*)?(?:#{1,4}\s*|\*{1,2})?(?:[A-Za-zÀ-ÖØ-öø-ÿ0-9_-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ0-9_-]+){0,2}'s\s+)?(?:(?:private|unspoken)\s+)?(?:inner\s+thoughts?|internal\s+monologue)(?:\*{1,2})?\s*:(?:\*{1,2})?[\s\S]*$/i;
  // Strip trailing markdown-headed or bold-headed inner-thought blocks without a colon
  const sectionHeadingSuffixRegex =
    /(?:\r?\n)+\s*(?:---+\s*(?:\r?\n)+\s*)?(?:#{1,4}\s+|\*{2})(?:[A-Za-zÀ-ÖØ-öø-ÿ0-9_-]+(?:\s+[A-Za-zÀ-ÖØ-öø-ÿ0-9_-]+){0,2}'s\s+)?(?:(?:private|unspoken)\s+)?(?:inner\s+thoughts?|internal\s+monologue)\*{0,2}\s*(?:\r?\n)+[\s\S]*$/i;

  for (let i = 0; i < 3; i += 1) {
    const next = cleaned
      .replace(bracketedSuffixRegex, '')
      .replace(sectionColonSuffixRegex, '')
      .replace(sectionHeadingSuffixRegex, '')
      .trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  return cleaned || trimmed;
}

const SUGGESTION_ECHO_FILTER_REGEX =
  /json\s*array|distinct\s+repl|quotation\s+marks|<\/?option|reply\s+options|as\s+an\s+ai|creative\s+fiction\s+assistant|output\s+only\s+the\s+requested|no\s+intro\s+or\s+outro\s+text|contrasting,\s+in-character\s+first-person/i;

export function parseSuggestionsResponse(rawText: string): string[] {
  if (!rawText) return [];

  const option1Matches = [...rawText.matchAll(/<option1>([\s\S]*?)<\/option1>/gi)];
  const option2Matches = [...rawText.matchAll(/<option2>([\s\S]*?)<\/option2>/gi)];

  const candidates = [
    option1Matches[option1Matches.length - 1]?.[1],
    option2Matches[option2Matches.length - 1]?.[1],
  ];
  const validOptions: string[] = [];

  for (const rawOption of candidates) {
    if (!rawOption) continue;

    let cleaned = rawOption.trim();
    if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
      cleaned = cleaned.slice(1, -1).trim();
    } else {
      cleaned = cleaned.replace(/^\[+|\]+$/g, '').trim();
    }

    if (cleaned.length < 6) continue;
    if (SUGGESTION_ECHO_FILTER_REGEX.test(cleaned)) continue;

    if (!validOptions.includes(cleaned)) {
      validOptions.push(cleaned);
    }
  }

  return validOptions;
}

export function getModelDisplayName(
  modelId: string,
  customModelsList: CustomModel[]
): string {
  const freeMatch = FREE_MODELS.find((m) => m.id === modelId);
  if (freeMatch) return freeMatch.name;

  const customMatch = customModelsList.find((cm) => cm.slug === modelId);
  if (customMatch) {
    return customMatch.label ? `${customMatch.label} (${customMatch.slug})` : customMatch.slug;
  }

  return modelId;
}

export function resolveChatStyle(value?: unknown): ChatStyleId {
  if (typeof value === 'string' && CHAT_STYLE_IDS.includes(value as ChatStyleId)) {
    return value as ChatStyleId;
  }
  return DEFAULT_CHAT_STYLE;
}

const REMOVED_GEMMA_MODEL_IDS = new Set<string>([
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
]);

export function migrateRemovedModelId(modelId?: string | null): string {
  const trimmed = typeof modelId === 'string' ? modelId.trim() : '';
  if (!trimmed || REMOVED_GEMMA_MODEL_IDS.has(trimmed)) {
    return FREE_MODELS[0].id;
  }
  return trimmed;
}

export function buildDefaultStyleConfigs(fallbackModel: string = FREE_MODELS[0].id): StyleConfigs {
  const resolvedFallback = migrateRemovedModelId(fallbackModel);
  return {
    casual: {
      model: resolvedFallback,
      prompt: CHAT_STYLE_PRESETS.casual.defaultPrompt,
    },
    romance: {
      model: resolvedFallback,
      prompt: CHAT_STYLE_PRESETS.romance.defaultPrompt,
    },
    story: {
      model: resolvedFallback,
      prompt: CHAT_STYLE_PRESETS.story.defaultPrompt,
    },
    dark: {
      model: resolvedFallback,
      prompt: CHAT_STYLE_PRESETS.dark.defaultPrompt,
    },
  };
}

export function getAllSettingPresets(customPresets: SettingPreset[]): SettingPreset[] {
  return [...BUILTIN_SETTING_PRESETS, ...customPresets];
}

export function resolveCharacterSetting(
  char: Pick<CharacterProfile, 'settingPresetId' | 'setting'>,
  customPresets: SettingPreset[]
): { id: string; name: string; description: string; isCustom: boolean } {
  const allPresets = getAllSettingPresets(customPresets);
  if (char.settingPresetId) {
    const matched = allPresets.find((p) => p.id === char.settingPresetId);
    if (matched) {
      return {
        id: matched.id,
        name: matched.name,
        description: matched.description,
        isCustom: Boolean(matched.isCustom),
      };
    }
  }

  const legacyText = (char.setting || '').trim();
  if (legacyText) {
    const exactMatch = allPresets.find((p) => p.description.trim() === legacyText);
    if (exactMatch) {
      return {
        id: exactMatch.id,
        name: exactMatch.name,
        description: exactMatch.description,
        isCustom: Boolean(exactMatch.isCustom),
      };
    }
    return {
      id: '',
      name: 'Custom Setting',
      description: legacyText,
      isCustom: true,
    };
  }

  const fallback = BUILTIN_SETTING_PRESETS[0];
  return {
    id: fallback.id,
    name: fallback.name,
    description: fallback.description,
    isCustom: false,
  };
}

export function normalizeCustomSettingPresets(rawList: unknown): SettingPreset[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const valid: SettingPreset[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rawId = typeof (item as any).id === 'string' ? (item as any).id.trim() : '';
    const rawName = typeof (item as any).name === 'string' ? (item as any).name.trim() : '';
    const rawDesc =
      typeof (item as any).description === 'string' ? (item as any).description.trim() : '';
    if (!rawId || !rawName || !rawDesc) continue;
    if (BUILTIN_SETTING_PRESETS.some((bp) => bp.id === rawId)) continue;
    if (seen.has(rawId)) continue;
    seen.add(rawId);
    valid.push({
      id: rawId,
      name: rawName,
      description: rawDesc,
      isCustom: true,
    });
  }
  return valid;
}

export function remapImportedJournalLastMessageId(
  rawLastId: unknown,
  importedPairs: Array<{ oldId?: number; newId: number }>,
  msgIdMap: Map<number, number>,
  maxNewId: number,
  importedJournal: string,
  importedHistory: string
): number {
  if (typeof rawLastId === 'number' && rawLastId > 0) {
    const exactMapped = msgIdMap.get(rawLastId);
    if (exactMapped !== undefined) {
      return exactMapped;
    }
    let bestOldId = -1;
    let bestNewId = 0;
    for (const pair of importedPairs) {
      if (typeof pair.oldId === 'number' && pair.oldId <= rawLastId && pair.oldId > bestOldId) {
        bestOldId = pair.oldId;
        bestNewId = pair.newId;
      }
    }
    if (bestNewId > 0) {
      return bestNewId;
    }
    return importedJournal && importedJournal !== importedHistory ? maxNewId : 0;
  }

  if (importedJournal && importedJournal !== importedHistory) {
    return maxNewId;
  }
  return 0;
}

export function isFreeModelId(modelId: string): boolean {
  const normalized = modelId.trim().toLowerCase();
  return normalized === 'openrouter/free' || normalized.endsWith(':free');
}

export function buildDerivedCharacterName(baseName: string, suffix: string): string {
  const cleanBase = baseName.trim() || 'Character';
  const maxBaseLen = Math.max(1, FIELD_LIMITS.characterName - suffix.length);
  return `${cleanBase.slice(0, maxBaseLen).trimEnd()}${suffix}`.slice(
    0,
    FIELD_LIMITS.characterName
  );
}

export function sanitizeExportFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'character';
}

// --- Side-Effecting Browser / Network Helpers (localStorage, crypto, fetch, DOM download) ---

export function generateSessionSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateCharacterSessionId(charId: number): string {
  const storageKey = `dc_session_id_${charId}`;
  const existing = localStorage.getItem(storageKey);
  if (existing && existing.trim()) {
    return existing;
  }
  const created = `dc-c${charId}-${generateSessionSuffix()}`;
  localStorage.setItem(storageKey, created);
  return created;
}

export function getOrCreateCharacterJournalSessionId(charId: number): string {
  const storageKey = `dc_journal_session_id_${charId}`;
  const existing = localStorage.getItem(storageKey);
  if (existing && existing.trim()) {
    return existing;
  }
  const created = `dc-j${charId}-${generateSessionSuffix()}`;
  localStorage.setItem(storageKey, created);
  return created;
}

export function getOrCreateCharacterStorySessionId(charId: number): string {
  const storageKey = `dc_story_session_id_${charId}`;
  const existing = localStorage.getItem(storageKey);
  if (existing && existing.trim()) {
    return existing;
  }
  const created = `dc-s${charId}-${generateSessionSuffix()}`;
  localStorage.setItem(storageKey, created);
  return created;
}

export async function fetchDefaultSettingPresetsFromConfig(): Promise<SettingPreset[]> {
  try {
    const res = await fetch('./default-setting-presets.json');
    if (!res.ok) return [];
    const data = await res.json();
    const rawList = Array.isArray(data)
      ? data
      : data && typeof data === 'object'
        ? Array.isArray((data as Record<string, unknown>).customSettingPresets)
          ? (data as Record<string, unknown>).customSettingPresets
          : Array.isArray((data as Record<string, unknown>).settingPresets)
            ? (data as Record<string, unknown>).settingPresets
            : []
        : [];
    return normalizeCustomSettingPresets(rawList);
  } catch {
    return [];
  }
}

export function downloadFileContent(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// --- Centralized Journal Prompt Builders, Request Config & Length/Completeness Guard ---

export const JOURNAL_TARGET_CHARS = 1800;
export const JOURNAL_MAX_TOKENS = 550;

export function buildJournalSystemInstruction(): string {
  return `You are a concise story chronicler maintaining a compact canon memory log for an interactive two-character roleplay between a player persona and an AI character (whose names are given in the user prompt).

Output & Length Rules:
- Keep the total output strictly under ${JOURNAL_TARGET_CHARS} characters (max ${FIELD_LIMITS.storyJournal} characters; roughly 2 to 4 short, dense paragraphs or dense key facts).
- Always finish with a complete ending sentence.
- Write in third-person past tense using the player's and character's names consistently.
- Output ONLY the journal content itself. No title, headers, meta-labels, character/word counts, or intro/outro sign-off.

What to Preserve & Merge:
- Keep core backstory facts from the existing journal/history, established relationship status, emotional turning points, promises, secrets revealed, injuries, locations, key items, and unresolved plot threads.
- Fold new events chronologically into the existing journal, compressing older resolved details so the total length stays under ${JOURNAL_TARGET_CHARS} characters.

What to Omit:
- Cut small talk, moment-by-moment choreography, sensory filler, inner monologue nuances already reflected in actions, and verbatim dialogue quotes.`;
}

export function buildJournalUserPrompt(
  charName: string,
  personaName: string,
  existingJournal: string,
  formattedTranscript: string
): string {
  const normalizedJournal = existingJournal.trim();
  const actorsHeader = `CHARACTER: ${charName}\nPLAYER PERSONA: ${personaName}`;
  return normalizedJournal
    ? `${actorsHeader}\n\nEXISTING JOURNAL (PRESERVE CORE CANON & COMPRESS):\n${normalizedJournal}\n\n---\nNEW EVENTS TO MERGE:\n${formattedTranscript}\n\nWrite the updated, compact Journal (strictly under ${JOURNAL_TARGET_CHARS} characters, ending on a complete sentence, with no preamble or sign-off):`
    : `${actorsHeader}\n\nSTORY EVENTS TO SUMMARIZE:\n${formattedTranscript}\n\nWrite the compact Journal (strictly under ${JOURNAL_TARGET_CHARS} characters, ending on a complete sentence, with no preamble or sign-off):`;
}

export function buildJournalCondenseSystemInstruction(): string {
  return `You are a concise story editor compressing a roleplay journal to fit strict length limits without losing canon continuity.

Rules:
- Compress the provided journal strictly under ${JOURNAL_TARGET_CHARS} characters (never exceed ${FIELD_LIMITS.storyJournal} characters).
- Preserve all core canon facts, character names, relationship status, promises, locations, key items, and unresolved threads.
- Write dense, cohesive prose or key facts in third-person past tense and end cleanly on a complete sentence.
- Output ONLY the compressed journal text. No title, headers, character counts, preamble, or sign-off.`;
}

export function buildJournalCondenseUserPrompt(
  oversizedJournal: string,
  charName?: string,
  personaName?: string
): string {
  const actorLine =
    charName || personaName
      ? `CHARACTER: ${charName || 'Character'}\nPLAYER PERSONA: ${personaName || 'Player'}\n\n`
      : '';
  return `${actorLine}Compress the following journal to strictly under ${JOURNAL_TARGET_CHARS} characters while keeping core canon facts and ending on a complete sentence:\n\n${oversizedJournal}`;
}

export interface JournalOpenRouterRequestConfig {
  url: string;
  init: RequestInit;
}

export const OPENROUTER_DISABLE_REASONING = { enabled: false } as const;

export function isReasoningUnsupportedError(status: number, errorPayloadOrText: unknown): boolean {
  if (status !== 400 && status !== 422) return false;
  if (errorPayloadOrText === null || errorPayloadOrText === undefined) return false;

  let text = '';
  if (typeof errorPayloadOrText === 'string') {
    text = errorPayloadOrText;
    try {
      const parsed = JSON.parse(errorPayloadOrText) as Record<string, any>;
      const nested = [
        parsed?.error?.message,
        parsed?.error?.code,
        parsed?.error?.metadata?.raw,
        parsed?.message,
        parsed?.detail,
      ]
        .filter((v) => v !== undefined && v !== null)
        .map((v) => (typeof v === 'string' ? v : JSON.stringify(v)));
      if (nested.length > 0) {
        text = `${nested.join(' ')} ${errorPayloadOrText}`;
      }
    } catch {
      // Plain text error body is fine
    }
  } else if (typeof errorPayloadOrText === 'object') {
    const obj = errorPayloadOrText as Record<string, any>;
    text = [
      obj?.error?.message,
      obj?.error?.code,
      obj?.error?.metadata?.raw,
      obj?.message,
      obj?.detail,
    ]
      .filter((v) => v !== undefined && v !== null)
      .map((v) => (typeof v === 'string' ? v : JSON.stringify(v)))
      .join(' ');
  }

  return /\breasoning\b/i.test(text);
}

export function stripReasoningFromRequestInit(init: RequestInit): RequestInit | null {
  if (typeof init.body !== 'string') return null;
  try {
    const parsed = JSON.parse(init.body) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!Object.prototype.hasOwnProperty.call(parsed, 'reasoning')) return null;
    delete parsed.reasoning;
    return {
      ...init,
      body: JSON.stringify(parsed),
    };
  } catch {
    return null;
  }
}

export interface OpenRouterFetchWithReasoningFallbackResult {
  response: Response;
  retriedWithoutReasoning: boolean;
}

export async function fetchOpenRouterWithReasoningFallback(
  url: string,
  init: RequestInit,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<OpenRouterFetchWithReasoningFallbackResult> {
  const response = await fetchFn(url, init);
  if (response.status !== 400 && response.status !== 422) {
    return { response, retriedWithoutReasoning: false };
  }

  const errorText = await response
    .clone()
    .text()
    .catch(() => '');
  if (!isReasoningUnsupportedError(response.status, errorText)) {
    return { response, retriedWithoutReasoning: false };
  }

  const retryInit = stripReasoningFromRequestInit(init);
  if (!retryInit) {
    return { response, retriedWithoutReasoning: false };
  }

  const retryResponse = await fetchFn(url, retryInit);
  return { response: retryResponse, retriedWithoutReasoning: true };
}

export function buildJournalOpenRouterRequestConfig(params: {
  apiKey: string;
  model: string;
  sessionId: string;
  systemInstruction: string;
  userPrompt: string;
  promptCachingEnabled: boolean;
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
}): JournalOpenRouterRequestConfig {
  const {
    apiKey,
    model,
    sessionId,
    systemInstruction,
    userPrompt,
    promptCachingEnabled,
    maxTokens = JOURNAL_MAX_TOKENS,
    temperature = 0.4,
    signal,
  } = params;

  const systemContent: ChatApiContent = promptCachingEnabled
    ? [
        {
          type: 'text',
          text: systemInstruction,
          cache_control: { type: 'ephemeral' },
        },
      ]
    : systemInstruction;

  return {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    init: {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : '',
        'X-Title': 'Dark Chat',
      },
      ...(signal ? { signal } : {}),
      body: JSON.stringify({
        model,
        session_id: sessionId,
        stream: false,
        temperature,
        max_tokens: maxTokens,
        reasoning: OPENROUTER_DISABLE_REASONING,
        messages: [
          { role: 'system', content: systemContent },
          { role: 'user', content: userPrompt },
        ],
      }),
    },
  };
}

export function stripJournalMetaAffixes(rawText: string): string {
  if (typeof rawText !== 'string') return '';
  let text = rawText.trim();
  if (!text) return '';

  const fenceMatch = text.match(/^```(?:markdown|md|text)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  for (let i = 0; i < 3; i += 1) {
    const next = text
      .replace(
        /^(?:#{1,4}\s*|\*{2}|---+)?\s*(?:updated\s+)?(?:story\s+)?journal(?:\s+chronicle)?\s*(?:\*{2}|---+)?\s*:?\s*(?:\r?\n)+/i,
        ''
      )
      .replace(
        /^(?:here(?:'s| is)\s+(?:the\s+)?(?:updated|compressed|compact|new)?\s*(?:story\s+)?journal[^:\r\n]*:\s*(?:\r?\n)+)/i,
        ''
      )
      .replace(/^(?:updated\s+)?(?:story\s+)?journal(?:\s+chronicle)?\s*:\s+/i, '')
      .trim();
    if (next === text) break;
    text = next;
  }

  for (let i = 0; i < 2; i += 1) {
    const next = text
      .replace(
        /(?:\r?\n)+\s*(?:\[|\()?\s*(?:word|character|char)\s*count\s*:?[^\]\r\n)]*(?:\]|\))?\s*$/i,
        ''
      )
      .replace(
        /(?:\r?\n)+\s*(?:\(\s*\d[\d,]*\s*(?:words?|chars?|characters?)\s*\)|\[\s*\d[\d,]*\s*(?:words?|chars?|characters?)\s*\])\s*$/i,
        ''
      )
      .replace(/(?:\r?\n)+\s*---+\s*(?:end(?:\s+of\s+(?:story\s+)?journal)?\s*---*)?\s*$/i, '')
      .trim();
    if (next === text) break;
    text = next;
  }

  return text;
}

export function endsWithCompleteSentence(text: string): boolean {
  const trimmed = text.trimEnd();
  if (!trimmed) return false;
  return /[.!?]["'”’)\]*_]*$/.test(trimmed);
}

function closeOrTrimUnmatchedDelimiters(text: string, maxLength: number): string {
  let result = text.trimEnd();

  const openParens = (result.match(/\(/g) || []).length;
  const closeParens = (result.match(/\)/g) || []).length;
  if (openParens > closeParens) {
    const lastOpenIdx = result.lastIndexOf('(');
    const beforeOpen = result.slice(0, lastOpenIdx).trimEnd();
    if (beforeOpen && endsWithCompleteSentence(beforeOpen)) {
      result = beforeOpen;
    } else if (result.length + 1 <= maxLength) {
      result = `${result})`;
    }
  }

  const straightQuotes = (result.match(/"/g) || []).length;
  if (straightQuotes % 2 === 1 && result.length + 1 <= maxLength) {
    result = `${result}"`;
  }

  const openCurly = (result.match(/“/g) || []).length;
  const closeCurly = (result.match(/”/g) || []).length;
  if (openCurly > closeCurly && result.length + 1 <= maxLength) {
    result = `${result}”`;
  }

  return result;
}

export function trimJournalToSentenceBoundary(
  rawText: string,
  maxLength: number = FIELD_LIMITS.storyJournal,
  options: { requireCompleteSentence?: boolean; truncatedByTokenLimit?: boolean } = {}
): string {
  if (typeof rawText !== 'string' || !Number.isFinite(maxLength) || maxLength <= 0) {
    return '';
  }
  const maxChars = Math.min(FIELD_LIMITS.storyJournal, Math.floor(maxLength));
  const cleaned = stripJournalMetaAffixes(rawText);
  if (!cleaned) return '';

  const needsBoundaryTrim =
    cleaned.length > maxChars ||
    Boolean(options.truncatedByTokenLimit) ||
    (Boolean(options.requireCompleteSentence) && !endsWithCompleteSentence(cleaned));

  if (!needsBoundaryTrim) {
    return cleaned;
  }

  // Slice to maxChars FIRST so all boundary searches stay strictly within the hard ceiling
  const windowText = cleaned.slice(0, maxChars);
  let lastSentenceEnd = -1;
  const sentenceRegex = /[.!?]+["'”’)\]*_]*/g;
  let match: RegExpExecArray | null;

  while ((match = sentenceRegex.exec(windowText)) !== null) {
    const endIdx = match.index + match[0].length;
    if (endIdx === cleaned.length || /\s/.test(cleaned[endIdx])) {
      lastSentenceEnd = endIdx;
    }
  }

  let boundedResult = '';

  if (lastSentenceEnd > 0) {
    const sliced = windowText.slice(0, lastSentenceEnd).trimEnd();
    boundedResult = closeOrTrimUnmatchedDelimiters(sliced, maxChars);
  } else {
    // Fallback branch when no complete sentence boundary exists within windowText
    console.warn('[Journal Trim Fallback] No complete sentence boundary found within limit.', {
      rawLength: cleaned.length,
      maxLength: maxChars,
      tail: windowText.slice(-40),
    });

    const minClausePos = Math.floor(maxChars * 0.35);
    const lastNewline = windowText.lastIndexOf('\n');
    if (lastNewline >= minClausePos) {
      boundedResult = windowText
        .slice(0, lastNewline)
        .replace(/[\s,;:\-—]+$/g, '')
        .trimEnd();
    } else {
      let lastClauseEnd = -1;
      const clauseRegex = /[;—:](?=\s|$)/g;
      while ((match = clauseRegex.exec(windowText)) !== null) {
        if (match.index >= minClausePos) {
          lastClauseEnd = match.index;
        }
      }
      if (lastClauseEnd > 0) {
        boundedResult = windowText
          .slice(0, lastClauseEnd)
          .replace(/[\s,;:\-—]+$/g, '')
          .trimEnd();
      } else {
        for (let i = windowText.length - 1; i > 0; i -= 1) {
          if (/\s/.test(windowText[i])) {
            boundedResult = windowText
              .slice(0, i)
              .replace(/[\s,;:\-—"'“(]+$/g, '')
              .trimEnd();
            break;
          }
        }
        if (!boundedResult) {
          boundedResult = windowText;
        }
      }
    }
  }

  return boundedResult.length <= maxChars ? boundedResult : boundedResult.slice(0, maxChars).trimEnd();
}

export interface FinalizeJournalOptions {
  maxLength?: number;
  apiKey?: string;
  model?: string;
  sessionId?: string;
  promptCachingEnabled?: boolean;
  charName?: string;
  personaName?: string;
  requireCompleteSentence?: boolean;
  truncatedByTokenLimit?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function finalizeJournalText(
  rawText: string,
  options: FinalizeJournalOptions = {}
): Promise<string> {
  if (
    options.maxLength !== undefined &&
    (!Number.isFinite(options.maxLength) || options.maxLength <= 0)
  ) {
    return '';
  }
  const maxChars = Math.min(
    FIELD_LIMITS.storyJournal,
    Math.floor(options.maxLength ?? FIELD_LIMITS.storyJournal)
  );
  const requireCompleteSentence = Boolean(options.requireCompleteSentence);
  let truncatedByTokenLimit = Boolean(options.truncatedByTokenLimit);
  let candidate = stripJournalMetaAffixes(rawText);
  if (!candidate) return '';

  if (
    candidate.length <= maxChars &&
    !truncatedByTokenLimit &&
    (!requireCompleteSentence || endsWithCompleteSentence(candidate))
  ) {
    return candidate;
  }

  const cleanApiKey = options.apiKey?.trim() || '';
  const cleanModel = options.model?.trim() || '';
  const sessionId = options.sessionId?.trim() || '';

  if (
    candidate.length > maxChars &&
    cleanApiKey &&
    cleanModel &&
    sessionId &&
    !options.signal?.aborted
  ) {
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? 20000;
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const requestConfig = buildJournalOpenRouterRequestConfig({
        apiKey: cleanApiKey,
        model: cleanModel,
        sessionId,
        systemInstruction: buildJournalCondenseSystemInstruction(),
        userPrompt: buildJournalCondenseUserPrompt(
          candidate,
          options.charName,
          options.personaName
        ),
        promptCachingEnabled: Boolean(options.promptCachingEnabled),
        maxTokens: JOURNAL_MAX_TOKENS,
        temperature: 0.3,
        signal: controller.signal,
      });

      const { response } = await fetchOpenRouterWithReasoningFallback(
        requestConfig.url,
        requestConfig.init
      );
      if (response.ok) {
        const data = (await response.json()) as OpenRouterChatCompletionResponse;
        const choice = data.choices?.[0];
        const rawCondensed =
          typeof choice?.message?.content === 'string' ? choice.message.content : '';
        const cleanedCondensed = stripJournalMetaAffixes(rawCondensed);
        if (cleanedCondensed) {
          candidate = cleanedCondensed;
          truncatedByTokenLimit = choice?.finish_reason === 'length';
        }
      }
    } catch {
      // Fall back to deterministic sentence/whitespace trimming below
    } finally {
      window.clearTimeout(timeoutId);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  const finalized = trimJournalToSentenceBoundary(candidate, maxChars, {
    requireCompleteSentence,
    truncatedByTokenLimit,
  });

  // Mathematical hard-ceiling invariant: never return > FIELD_LIMITS.storyJournal (2000)
  return finalized.length <= maxChars ? finalized : finalized.slice(0, maxChars).trimEnd();
}

// --- Journal Resilience: Validation, Sanitization, Retry/Fallback & Sync Status ---

export const JOURNAL_DEFAULT_RETRY_DELAYS_MS = [350, 800] as const;
export const JOURNAL_DEFAULT_TIMEOUT_MS = 20000;

export function normalizeJournalStatus(
  raw: unknown,
  options: { coercePendingToOk?: boolean } = {}
): JournalSyncStatus {
  if (raw === 'failed' || raw === 'stale' || raw === 'ok') return raw;
  if (raw === 'pending') return options.coercePendingToOk ? 'ok' : 'pending';
  return 'ok';
}

export function sanitizeJournalErrorReason(raw: unknown, maxLen: number = 160): string {
  const fallback = 'Journal update failed.';
  if (raw === null || raw === undefined) return fallback;

  let text =
    typeof raw === 'string'
      ? raw
      : raw instanceof Error
        ? raw.message
        : typeof (raw as { message?: unknown }).message === 'string'
          ? String((raw as { message?: unknown }).message)
          : '';

  // Strip stack traces, newlines, control chars, and potential API keys / bearer tokens
  text = Array.from(text.split(/\r?\n/)[0])
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 0x20 || code === 0x7f ? ' ' : ch;
    })
    .join('')
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[redacted]')
    .replace(/\s+/g, ' ')
    .trim();

  if (!text) return fallback;
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

export function isStoryEnvelopeLeakInJournal(text: string): boolean {
  if (typeof text !== 'string' || !text.trim()) return false;
  return /<{2,3}\s*(?:END_)?(?:STORY|SUMMARY)\s*>{2,3}|<<<\s*(?:END_)?(?:STORY|SUMMARY)\b/i.test(text);
}

export function validateJournalResponseText(
  rawText: unknown
): { ok: true; text: string } | { ok: false; error: string; retryable: boolean } {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return {
      ok: false,
      error: 'Model returned an empty journal response.',
      retryable: true,
    };
  }

  if (isStoryEnvelopeLeakInJournal(rawText)) {
    return {
      ok: false,
      error: 'Model returned story-format markers instead of a journal summary.',
      retryable: true,
    };
  }

  const cleaned = stripJournalMetaAffixes(rawText);
  if (!cleaned) {
    return {
      ok: false,
      error: 'Model returned no usable journal text.',
      retryable: true,
    };
  }

  if (isStoryEnvelopeLeakInJournal(cleaned)) {
    return {
      ok: false,
      error: 'Model returned story-format markers instead of a journal summary.',
      retryable: true,
    };
  }

  return { ok: true, text: cleaned };
}

export function classifyJournalFailure(params: {
  status?: number;
  error?: unknown;
  empty?: boolean;
  invalid?: boolean;
  reason?: string;
  finishReason?: string | null;
}): { retryable: boolean; reason: string } {
  if (params.invalid) {
    return {
      retryable: true,
      reason: sanitizeJournalErrorReason(
        params.reason || 'Model returned invalid journal output.'
      ),
    };
  }

  if (params.empty) {
    const emptyMsg =
      params.finishReason === 'length'
        ? 'Model hit its token limit before writing journal text.'
        : 'Model returned an empty journal response.';
    return {
      retryable: true,
      reason: sanitizeJournalErrorReason(params.reason || emptyMsg),
    };
  }

  if (typeof params.status === 'number') {
    const retryable = params.status === 408 || params.status === 429 || params.status >= 500;
    const defaultStatusMsg =
      params.status === 408
        ? 'Journal request timed out (HTTP 408).'
        : params.status === 429
          ? 'Rate limited by provider (HTTP 429).'
          : params.status >= 500
            ? `Provider error (HTTP ${params.status}).`
            : `Journal request failed (HTTP ${params.status}).`;
    return {
      retryable,
      reason: sanitizeJournalErrorReason(params.reason || defaultStatusMsg),
    };
  }

  const errObj = params.error as { name?: unknown; message?: unknown } | undefined;
  const errName = typeof errObj?.name === 'string' ? errObj.name : '';
  const errMsg =
    typeof params.reason === 'string' && params.reason.trim()
      ? params.reason
      : typeof errObj?.message === 'string'
        ? errObj.message
        : typeof params.error === 'string'
          ? params.error
          : '';

  if (errName === 'AbortError' || errName === 'TimeoutError' || /timed?\s*out|aborted/i.test(errMsg)) {
    return {
      retryable: true,
      reason: sanitizeJournalErrorReason(errMsg || 'Journal request timed out.'),
    };
  }

  if (
    params.error instanceof TypeError ||
    /network|failed to fetch|fetch failed|econn|enotfound|socket|connection reset/i.test(errMsg)
  ) {
    return {
      retryable: true,
      reason: sanitizeJournalErrorReason(errMsg || 'Network error during journal update.'),
    };
  }

  return {
    retryable: false,
    reason: sanitizeJournalErrorReason(errMsg || 'Journal update failed.'),
  };
}

export interface ExecuteJournalRequestParams {
  apiKey: string;
  primaryModel: string;
  fallbackModel?: string;
  sessionId: string;
  systemInstruction: string;
  userPrompt: string;
  promptCachingEnabled: boolean;
  maxTokens?: number;
  temperature?: number;
  maxRetries?: number;
  retryDelaysMs?: readonly number[];
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export type ExecuteJournalRequestResult =
  | {
      ok: true;
      text: string;
      finishReason: string | null;
      modelUsed: string;
      attempts: number;
      usedFallback: boolean;
    }
  | {
      ok: false;
      error: string;
      retryable: boolean;
      status?: number;
      modelUsed: string;
      attempts: number;
      usedFallback: boolean;
    };

function defaultJournalSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function executeJournalRequestWithRetry(
  params: ExecuteJournalRequestParams
): Promise<ExecuteJournalRequestResult> {
  const {
    apiKey,
    primaryModel,
    fallbackModel,
    sessionId,
    systemInstruction,
    userPrompt,
    promptCachingEnabled,
    maxTokens = JOURNAL_MAX_TOKENS,
    temperature = 0.4,
    maxRetries = 2,
    retryDelaysMs = JOURNAL_DEFAULT_RETRY_DELAYS_MS,
    timeoutMs = JOURNAL_DEFAULT_TIMEOUT_MS,
    signal,
    fetchFn = globalThis.fetch,
    sleepFn = defaultJournalSleep,
  } = params;

  const cleanPrimary = primaryModel.trim();
  const cleanFallback = (fallbackModel || '').trim();
  const candidateModels =
    cleanFallback && cleanFallback !== cleanPrimary
      ? [cleanPrimary, cleanFallback]
      : [cleanPrimary];

  let totalAttempts = 0;
  let lastError = 'Journal update failed.';
  let lastRetryable = false;
  let lastStatus: number | undefined;
  let lastModelUsed = cleanPrimary;
  let lastUsedFallback = false;

  for (let modelIdx = 0; modelIdx < candidateModels.length; modelIdx += 1) {
    const model = candidateModels[modelIdx];
    const isFallback = modelIdx > 0;
    const retriesForThisModel = isFallback ? Math.min(1, Math.max(0, maxRetries)) : Math.max(0, maxRetries);

    for (let attempt = 0; attempt <= retriesForThisModel; attempt += 1) {
      if (signal?.aborted) {
        return {
          ok: false,
          error: 'Journal update cancelled.',
          retryable: true,
          modelUsed: model,
          attempts: totalAttempts,
          usedFallback: isFallback,
        };
      }

      totalAttempts += 1;
      lastModelUsed = model;
      lastUsedFallback = isFallback;

      const controller = new AbortController();
      let timedOut = false;
      const onExternalAbort = () => controller.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });
      const timeoutHandle =
        timeoutMs > 0
          ? setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, timeoutMs)
          : undefined;

      try {
        const requestConfig = buildJournalOpenRouterRequestConfig({
          apiKey,
          model,
          sessionId,
          systemInstruction,
          userPrompt,
          promptCachingEnabled,
          maxTokens,
          temperature,
          signal: controller.signal,
        });

        const { response, retriedWithoutReasoning } = await fetchOpenRouterWithReasoningFallback(
          requestConfig.url,
          requestConfig.init,
          fetchFn
        );
        if (!response.ok) {
          const errPayload = (await response
            .json()
            .catch(() => ({}))) as OpenRouterChatCompletionResponse;
          const classified = classifyJournalFailure({
            status: response.status,
            reason: errPayload?.error?.message,
          });
          lastError = classified.reason;
          lastRetryable = retriedWithoutReasoning ? false : classified.retryable;
          lastStatus = response.status;

          if (!lastRetryable) {
            break;
          }
        } else {
          const data = (await response.json().catch(() => null)) as
            | OpenRouterChatCompletionResponse
            | null;
          if (!data || typeof data !== 'object') {
            const classified = classifyJournalFailure({
              invalid: true,
              reason: 'Provider returned unreadable JSON for journal update.',
            });
            lastError = classified.reason;
            lastRetryable = retriedWithoutReasoning ? false : classified.retryable;
            lastStatus = undefined;
            if (!lastRetryable) {
              break;
            }
          } else {
            const choice = data.choices?.[0];
            const finishReason = choice?.finish_reason ?? null;
            const rawContent =
              typeof choice?.message?.content === 'string' ? choice.message.content : '';

            if (!rawContent.trim()) {
              const classified = classifyJournalFailure({
                empty: true,
                finishReason,
              });
              lastError = classified.reason;
              lastRetryable =
                retriedWithoutReasoning && finishReason === 'length'
                  ? false
                  : classified.retryable;
              lastStatus = undefined;
              if (!lastRetryable) {
                break;
              }
            } else {
              const validated = validateJournalResponseText(rawContent);
              if (validated.ok) {
                return {
                  ok: true,
                  text: validated.text,
                  finishReason,
                  modelUsed: model,
                  attempts: totalAttempts,
                  usedFallback: isFallback,
                };
              }
              lastError = sanitizeJournalErrorReason(validated.error);
              lastRetryable = retriedWithoutReasoning ? false : validated.retryable;
              lastStatus = undefined;
              if (!lastRetryable) {
                break;
              }
            }
          }
        }
      } catch (err) {
        const classified = classifyJournalFailure({
          error: timedOut ? Object.assign(new Error('Journal request timed out.'), { name: 'TimeoutError' }) : err,
        });
        lastError = classified.reason;
        lastRetryable = classified.retryable;
        lastStatus = undefined;
        if (!classified.retryable) {
          break;
        }
      } finally {
        if (timeoutHandle !== undefined) {
          clearTimeout(timeoutHandle);
        }
        signal?.removeEventListener('abort', onExternalAbort);
      }

      if (attempt < retriesForThisModel && lastRetryable && !signal?.aborted) {
        const delayMs =
          retryDelaysMs[Math.min(attempt, Math.max(0, retryDelaysMs.length - 1))] ?? 350;
        await sleepFn(delayMs, signal);
      }
    }

    // Never fall back to another model on authentication errors (401/403)
    if (lastStatus === 401 || lastStatus === 403 || signal?.aborted) {
      break;
    }
  }

  return {
    ok: false,
    error: lastError,
    retryable: lastRetryable,
    ...(lastStatus !== undefined ? { status: lastStatus } : {}),
    modelUsed: lastModelUsed,
    attempts: totalAttempts,
    usedFallback: lastUsedFallback,
  };
}

export function computeEffectiveJournalStatus(params: {
  char: Pick<CharacterProfile, 'journalStatus' | 'journalLastMessageId'> | null | undefined;
  messages: ChatMessage[];
  contextWindowSize: number;
  isUpdating?: boolean;
}): JournalSyncStatus {
  const { char, messages, contextWindowSize, isUpdating = false } = params;
  if (!char) return 'ok';
  if (isUpdating || char.journalStatus === 'pending') return 'pending';
  if (char.journalStatus === 'failed') return 'failed';
  if (char.journalStatus === 'stale') return 'stale';
  if (contextWindowSize > 0) {
    const nonHistory = messages.filter((m) => !m.isHistory);
    const cutoffIndex = Math.max(0, nonHistory.length - contextWindowSize);
    const outsideWindow = nonHistory.slice(0, cutoffIndex);
    const lastSummarizedId = char.journalLastMessageId || 0;
    if (outsideWindow.some((m) => (m.id ?? 0) > lastSummarizedId)) {
      return 'stale';
    }
  }
  return 'ok';
}

// --- Story Transcript Exporters (.md / .txt) ---

export interface StoryTranscriptExportInput {
  character: Pick<CharacterProfile, 'name' | 'gender' | 'appearance' | 'personality' | 'history'>;
  persona: Pick<UserPersona, 'name' | 'gender' | 'appearance' | 'personality' | 'background'>;
  chatStyleLabel: string;
  settingName: string;
  settingDescription?: string;
  messages: ChatMessage[];
  exportedAt?: string;
  includeExportMeta?: boolean;
}

function formatBlockquote(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => (line ? `> ${line}` : '>'))
    .join('\n');
}

export function formatStoryTranscriptMarkdown(input: StoryTranscriptExportInput): string {
  const includeExportMeta = input.includeExportMeta ?? true;
  const charName = input.character.name.trim() || 'Character';
  const charGender = input.character.gender;
  const charAppearance = (input.character.appearance || '').trim();
  const charPersonality = (input.character.personality || '').trim();

  const personaName = input.persona.name.trim() || 'Player';
  const personaGender = input.persona.gender;
  const personaAppearance = (input.persona.appearance || '').trim();
  const personaPersonality = (input.persona.personality || '').trim();
  const personaBackground = (input.persona.background || '').trim();

  const settingName = input.settingName.trim() || 'Custom Setting';
  const settingDescription = (input.settingDescription || '').trim();
  const exportedDate = input.exportedAt ?? new Date().toLocaleString();
  const historyText = getClampedCharacterHistory(input.character.history).replace(/\r\n/g, '\n');
  const transcriptMessages = input.messages.filter((m) => !m.isHistory);

  const lines: string[] = [];
  if (includeExportMeta) {
    lines.push(
      `# ${charName} — Story Transcript`,
      '',
      `- **Chat Style:** ${input.chatStyleLabel}`,
      `- **Exported:** ${exportedDate}`,
      ''
    );
  }

  lines.push('## World Setting', '', settingName);

  if (settingDescription) {
    lines.push('', settingDescription);
  }

  lines.push('', `## Character Profile — ${charName} (${charGender})`);
  const charBullets: string[] = [];
  if (charAppearance) charBullets.push(`- **Appearance:** ${charAppearance}`);
  if (charPersonality) charBullets.push(`- **Personality:** ${charPersonality}`);
  if (charBullets.length > 0) {
    lines.push('', ...charBullets);
  }

  lines.push('', `## Character Profile — ${personaName} (${personaGender})`);
  const personaBullets: string[] = [];
  if (personaAppearance) personaBullets.push(`- **Appearance:** ${personaAppearance}`);
  if (personaPersonality) personaBullets.push(`- **Personality:** ${personaPersonality}`);
  if (personaBackground) personaBullets.push(`- **Background:** ${personaBackground}`);
  if (personaBullets.length > 0) {
    lines.push('', ...personaBullets);
  }

  lines.push('', '## Transcript', '');

  if (!historyText && transcriptMessages.length === 0) {
    lines.push('_No messages yet._');
  } else {
    if (historyText) {
      lines.push('### History', '', historyText, '');
    }
    for (const msg of transcriptMessages) {
      const content = msg.content.replace(/\r\n/g, '\n').trim();
      if (!content) continue;

      if (msg.role === 'user') {
        lines.push(`### ${personaName}`, '', content, '');
      } else if (msg.type === 'thought') {
        lines.push(`> **Inner Thoughts — ${charName}**`, '>', formatBlockquote(content), '');
      } else if (msg.type === 'event') {
        lines.push('> **Story Event**', '>', formatBlockquote(content), '');
      } else {
        lines.push(`### ${charName}`, '', content, '');
      }
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function formatStoryTranscriptTxt(input: StoryTranscriptExportInput): string {
  const charName = input.character.name.trim() || 'Character';
  const charGender = input.character.gender;
  const charAppearance = (input.character.appearance || '').trim();
  const charPersonality = (input.character.personality || '').trim();

  const personaName = input.persona.name.trim() || 'Player';
  const personaGender = input.persona.gender;
  const personaAppearance = (input.persona.appearance || '').trim();
  const personaPersonality = (input.persona.personality || '').trim();
  const personaBackground = (input.persona.background || '').trim();

  const settingName = input.settingName.trim() || 'Custom Setting';
  const settingDescription = (input.settingDescription || '').trim();
  const exportedDate = input.exportedAt ?? new Date().toLocaleString();
  const historyText = getClampedCharacterHistory(input.character.history).replace(/\r\n/g, '\n');
  const transcriptMessages = input.messages.filter((m) => !m.isHistory);

  const lines: string[] = [
    `${charName} — Story Transcript`,
    '==================================================',
    `Chat Style: ${input.chatStyleLabel}`,
    `Exported: ${exportedDate}`,
    '',
    '--- WORLD SETTING ---',
    settingName,
  ];

  if (settingDescription) {
    lines.push(settingDescription);
  }

  lines.push('', `--- CHARACTER PROFILE — ${charName} (${charGender}) ---`);
  if (charAppearance) lines.push(`- Appearance: ${charAppearance}`);
  if (charPersonality) lines.push(`- Personality: ${charPersonality}`);

  lines.push('', `--- CHARACTER PROFILE — ${personaName} (${personaGender}) ---`);
  if (personaAppearance) lines.push(`- Appearance: ${personaAppearance}`);
  if (personaPersonality) lines.push(`- Personality: ${personaPersonality}`);
  if (personaBackground) lines.push(`- Background: ${personaBackground}`);

  lines.push('', '--- TRANSCRIPT ---', '');

  if (!historyText && transcriptMessages.length === 0) {
    lines.push('(No messages yet.)');
  } else {
    if (historyText) {
      lines.push('[HISTORY]', historyText, '');
    }
    for (const msg of transcriptMessages) {
      const content = msg.content.replace(/\r\n/g, '\n').trim();
      if (!content) continue;

      if (msg.role === 'user') {
        lines.push(`[${personaName}]`);
      } else if (msg.type === 'thought') {
        lines.push(`[Inner Thoughts — ${charName}]`);
      } else if (msg.type === 'event') {
        lines.push('[Story Event]');
      } else {
        lines.push(`[${charName}]`);
      }
      lines.push(content, '');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}

// --- Story Adaptation Prompt, Continuation Helpers & OpenRouter Request Builders ---

export const STORY_EDITED_SUMMARIZE_THRESHOLD = 15000;
export const STORY_SUMMARY_MAX_CHARS = 850;

export const STORY_ADAPTATION_SYSTEM_PROMPT = `Adapt the provided transcript into a cohesive short story in **tight third-person limited POV of the AI-controlled character**.

Write in simple past tense throughout (reserve past perfect only for true anterior flashbacks before the scene begins).

Develop the character’s inner thoughts, emotions, and psychological depth based on their established personality, dialogue, and reactions. Never invent the user's character's thoughts, feelings, motives, or intentions; preserve ambiguity.

Stay faithful to the transcript’s events, characters, and dynamics. Do not invent plot points or change the source’s tone. Preserve its emotional atmosphere, whether light, romantic, dark, or morally complex.

Use polished, engaging prose with natural internal reflection, subtext, and vivid but restrained description. Avoid purple prose, filler, repetitive emotional explanations, and literal thought dumps.

Begin with a short, evocative title. Let the narrative deepen what is already present in the source, without changing what happened.`;

export const STORY_INITIAL_ADDENDUM = `Output format (follow strictly, with no commentary outside the tags):
<<<STORY>>>
[Short title on the first line, blank line, then the story prose]
<<<END_STORY>>>
<<<SUMMARY>>>
[3-5 short bulleted or single-sentence continuity facts (max ~600-800 chars / ~100-130 words) covering only: setting/constraints, character dynamic, key plot turn, and immediate open hook. No scene-by-scene recaps or restated prose.]
<<<END_SUMMARY>>>`;

export const STORY_CONTINUATION_ADDENDUM = `Continue the existing story seamlessly from the provided rolling summary and final paragraphs using only the new transcript messages. Output only the continuation prose (do not repeat earlier paragraphs or restart the title) and an updated compact rolling summary.

Output format (follow strictly, with no commentary outside the tags):
<<<STORY>>>
[Continuation prose only]
<<<END_STORY>>>
<<<SUMMARY>>>
[3-5 short bulleted or single-sentence continuity facts (max ~600-800 chars / ~100-130 words) covering only: setting/constraints, character dynamic, key plot turn, and immediate open hook. No scene-by-scene recaps or restated prose.]
<<<END_SUMMARY>>>`;

export const STORY_EDITED_REFRESH_ADDENDUM = `The user edited the existing story text below. Treat the edited story as canon: preserve its voice, edits, and events. If new transcript messages are provided, continue seamlessly from the edited story using only those new events. Otherwise, refresh cohesion lightly only if needed without discarding the user's edits. Return the complete updated story and a refreshed compact rolling summary.

Output format (follow strictly, with no commentary outside the tags):
<<<STORY>>>
[Short title on the first line, blank line, then the full updated story prose]
<<<END_STORY>>>
<<<SUMMARY>>>
[3-5 short bulleted or single-sentence continuity facts (max ~600-800 chars / ~100-130 words) covering only: setting/constraints, character dynamic, key plot turn, and immediate open hook. No scene-by-scene recaps or restated prose.]
<<<END_SUMMARY>>>`;

export const STORY_PRE_SUMMARY_SYSTEM_PROMPT = `Write a compact continuity handoff recap of the provided story as 3-5 short bulleted or single-sentence facts (max ~600-800 chars / ~100-130 words).

Cover only continuity-critical state:
- Setting/constraints
- Character dynamic
- Key plot turn
- Immediate open hook

Do NOT write scene-by-scene recaps or restate prose. Output only the 3-5 facts with no headings, preamble, tags, or commentary.`;

export type StoryGenerationMode = 'initial' | 'continuation' | 'edited-refresh';

export function formatStoryTranscriptHeadersOnly(
  input: Omit<StoryTranscriptExportInput, 'messages' | 'includeExportMeta' | 'exportedAt'>
): string {
  const charName = input.character.name.trim() || 'Character';
  const charGender = input.character.gender;
  const charAppearance = (input.character.appearance || '').trim();
  const charPersonality = (input.character.personality || '').trim();

  const personaName = input.persona.name.trim() || 'Player';
  const personaGender = input.persona.gender;
  const personaAppearance = (input.persona.appearance || '').trim();
  const personaPersonality = (input.persona.personality || '').trim();
  const personaBackground = (input.persona.background || '').trim();

  const settingName = input.settingName.trim() || 'Custom Setting';
  const settingDescription = (input.settingDescription || '').trim();

  const lines: string[] = ['## World Setting', '', settingName];
  if (settingDescription) {
    lines.push('', settingDescription);
  }

  lines.push('', `## Character Profile — ${charName} (${charGender})`);
  const charBullets: string[] = [];
  if (charAppearance) charBullets.push(`- **Appearance:** ${charAppearance}`);
  if (charPersonality) charBullets.push(`- **Personality:** ${charPersonality}`);
  if (charBullets.length > 0) {
    lines.push('', ...charBullets);
  }

  lines.push('', `## Character Profile — ${personaName} (${personaGender})`);
  const personaBullets: string[] = [];
  if (personaAppearance) personaBullets.push(`- **Appearance:** ${personaAppearance}`);
  if (personaPersonality) personaBullets.push(`- **Personality:** ${personaPersonality}`);
  if (personaBackground) personaBullets.push(`- **Background:** ${personaBackground}`);
  if (personaBullets.length > 0) {
    lines.push('', ...personaBullets);
  }

  return lines.join('\n').trimEnd();
}

export function formatStoryTranscriptMessagesOnly(input: {
  character: Pick<CharacterProfile, 'name' | 'history'>;
  persona: Pick<UserPersona, 'name'>;
  messages: ChatMessage[];
  includeHistory?: boolean;
}): string {
  const charName = input.character.name.trim() || 'Character';
  const personaName = input.persona.name.trim() || 'Player';
  const includeHistory = input.includeHistory ?? false;
  const historyText = includeHistory
    ? getClampedCharacterHistory(input.character.history).replace(/\r\n/g, '\n')
    : '';
  const transcriptMessages = input.messages.filter((m) => !m.isHistory);

  const lines: string[] = [];
  if (historyText) {
    lines.push('### History', '', historyText, '');
  }
  for (const msg of transcriptMessages) {
    const content = msg.content.replace(/\r\n/g, '\n').trim();
    if (!content) continue;

    if (msg.role === 'user') {
      lines.push(`### ${personaName}`, '', content, '');
    } else if (msg.type === 'thought') {
      lines.push(`> **Inner Thoughts — ${charName}**`, '>', formatBlockquote(content), '');
    } else if (msg.type === 'event') {
      lines.push('> **Story Event**', '>', formatBlockquote(content), '');
    } else {
      lines.push(`### ${charName}`, '', content, '');
    }
  }

  return lines.join('\n').trimEnd();
}

export function getLastParagraphs(text: string, count = 3): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized || count <= 0) return '';
  const paragraphs = normalized
    .split(/\n\s*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return paragraphs.slice(-count).join('\n\n');
}

export function extractStoryTitleAndBody(
  rawStory: string,
  fallbackCharacterName: string
): { title: string; body: string } {
  const fallbackTitle = `${fallbackCharacterName.trim() || 'Untitled'} — Story`;
  const normalized = rawStory.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { title: fallbackTitle, body: '' };
  }

  const lines = normalized.split('\n');
  const firstLineRaw = lines[0].trim();

  // Case 1: Markdown heading on line 1 (e.g., "# The Glass Harbor")
  const headingMatch = firstLineRaw.match(/^#{1,3}\s+(.+?)\s*#*\s*$/);
  if (headingMatch) {
    const title = headingMatch[1].replace(/^\*\*(.+)\*\*$/, '$1').trim() || fallbackTitle;
    const body = lines.slice(1).join('\n').trim();
    return { title, body: body || normalized };
  }

  // Case 2: Bold title line followed by blank line (e.g., "**The Glass Harbor**")
  const restAfterFirst = lines.slice(1).join('\n');
  const hasBlankSeparator = lines.length > 2 && lines[1].trim() === '';
  const boldTitleMatch = firstLineRaw.match(/^\*\*(.+?)\*\*$/);
  if (boldTitleMatch && hasBlankSeparator && boldTitleMatch[1].trim().length <= 100) {
    const title = boldTitleMatch[1].trim() || fallbackTitle;
    const body = restAfterFirst.trim();
    return { title, body: body || normalized };
  }

  // Case 3: Short plain title line followed by blank line (no ending period or sentence-length text)
  const strippedTitle = firstLineRaw.replace(/^["'“”]+|["'“”]+$/g, '').trim();
  if (
    hasBlankSeparator &&
    strippedTitle.length > 0 &&
    strippedTitle.length <= 80 &&
    !/[.!?;]$/.test(strippedTitle)
  ) {
    const body = restAfterFirst.trim();
    if (body) {
      return { title: strippedTitle, body };
    }
  }

  return { title: fallbackTitle, body: normalized };
}

const STORY_OPEN_TAG_RE = /<{2,3}\s*STORY\s*>{2,3}/i;
const STORY_END_TAG_RE = /<{2,3}\s*(?:\/\s*)?END[_\s-]*STORY\s*>{2,3}/i;
const SUMMARY_OPEN_TAG_RE = /<{2,3}\s*SUMMARY\s*>{2,3}/i;
const SUMMARY_END_TAG_RE = /<{2,3}\s*(?:\/\s*)?END[_\s-]*SUMMARY\s*>{2,3}/i;
const ANY_STORY_DELIMITER_RE =
  /<{2,3}\s*(?:\/\s*)?(?:END[_\s-]*)?(?:STORY|SUMMARY)\s*>{2,3}/gi;
const ANY_STORY_DELIMITER_TEST_RE =
  /<{2,3}\s*(?:\/\s*)?(?:END[_\s-]*)?(?:STORY|SUMMARY)\s*>{2,3}/i;

export function stripStoryDelimiterArtifacts(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  const summaryMatch = SUMMARY_OPEN_TAG_RE.exec(normalized);
  const withoutSummary =
    summaryMatch && summaryMatch.index !== undefined
      ? normalized.slice(0, summaryMatch.index)
      : normalized;

  const endStoryMatch = STORY_END_TAG_RE.exec(withoutSummary);
  const withoutTrailingStoryTag =
    endStoryMatch && endStoryMatch.index !== undefined
      ? withoutSummary.slice(0, endStoryMatch.index)
      : withoutSummary;

  const openStoryMatch = STORY_OPEN_TAG_RE.exec(withoutTrailingStoryTag);
  const afterOpenStory =
    openStoryMatch && openStoryMatch.index !== undefined
      ? withoutTrailingStoryTag.slice(openStoryMatch.index + openStoryMatch[0].length)
      : withoutTrailingStoryTag;

  return afterOpenStory
    .replace(ANY_STORY_DELIMITER_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function capStorySummary(
  summary: string,
  maxChars: number = STORY_SUMMARY_MAX_CHARS
): string {
  const limit = Math.max(0, Math.floor(maxChars));
  if (limit === 0) return '';

  const cleaned = summary
    .replace(/\r\n/g, '\n')
    .replace(ANY_STORY_DELIMITER_RE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) return '';
  if (cleaned.length <= limit) return cleaned;

  const window = cleaned.slice(0, limit);

  // Prefer cutting at a complete line/bullet boundary if reasonably filled
  const lastNewline = window.lastIndexOf('\n');
  if (lastNewline >= Math.floor(limit * 0.45)) {
    const candidate = window.slice(0, lastNewline).trimEnd();
    if (candidate) {
      return candidate.slice(0, limit).trimEnd();
    }
  }

  // Otherwise prefer the last complete sentence boundary within the window
  const sentenceBoundaryRe = /[.!?]["'”’)\]]*(?=\s|$)/g;
  let lastSentenceEnd = -1;
  let match: RegExpExecArray | null;
  while ((match = sentenceBoundaryRe.exec(window)) !== null) {
    lastSentenceEnd = match.index + match[0].length;
  }
  if (lastSentenceEnd > 0) {
    const candidate = window.slice(0, lastSentenceEnd).trimEnd();
    if (candidate) {
      return candidate.slice(0, limit).trimEnd();
    }
  }

  // Fallback to the last whitespace boundary inside the window
  const lastSpace = window.search(/\s\S*$/);
  const cut = lastSpace > 0 ? window.slice(0, lastSpace) : window;
  return cut.replace(/[\s\-*•:,;]+$/, '').slice(0, limit).trimEnd();
}

export function sanitizeStoredStoryFields(
  storyText: string,
  summary: string,
  maxSummaryChars: number = STORY_SUMMARY_MAX_CHARS
): { storyText: string; summary: string; changed: boolean } {
  const rawStory = typeof storyText === 'string' ? storyText.replace(/\r\n/g, '\n') : '';
  const rawSummary = typeof summary === 'string' ? summary.replace(/\r\n/g, '\n') : '';

  const summaryMatch = SUMMARY_OPEN_TAG_RE.exec(rawStory);
  let extractedSummary = '';
  if (summaryMatch && summaryMatch.index !== undefined) {
    const afterSummary = rawStory.slice(summaryMatch.index + summaryMatch[0].length);
    extractedSummary = afterSummary
      .split(SUMMARY_END_TAG_RE)[0]
      .replace(ANY_STORY_DELIMITER_RE, '')
      .trim();
  }

  const hasStoryDelimiters = ANY_STORY_DELIMITER_TEST_RE.test(rawStory);
  const cleanedStoryText = hasStoryDelimiters
    ? stripStoryDelimiterArtifacts(rawStory)
    : rawStory.trim();

  const candidateSummary = extractedSummary || rawSummary;
  const cappedSummary = capStorySummary(candidateSummary, maxSummaryChars);

  const changed =
    cleanedStoryText !== (typeof storyText === 'string' ? storyText : '') ||
    cappedSummary !== (typeof summary === 'string' ? summary : '');

  return {
    storyText: cleanedStoryText,
    summary: cappedSummary,
    changed,
  };
}

export interface ParsedStoryEnvelope {
  title: string;
  storyText: string;
  summary: string;
  usedFallback: boolean;
}

export function parseStoryEnvelopeResponse(
  rawText: string,
  fallbackCharacterName: string,
  options: { extractTitle?: boolean; fallbackSummary?: string } = {}
): ParsedStoryEnvelope {
  const { extractTitle = true, fallbackSummary = '' } = options;
  const fallbackTitle = `${fallbackCharacterName.trim() || 'Untitled'} — Story`;
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  const safeFallbackSummary = capStorySummary(fallbackSummary, STORY_SUMMARY_MAX_CHARS);

  if (!normalized) {
    return {
      title: fallbackTitle,
      storyText: '',
      summary: safeFallbackSummary,
      usedFallback: true,
    };
  }

  const finalizeParsed = (
    rawStoryInput: string,
    rawSummaryInput: string,
    usedFallback: boolean,
    explicitTitle?: string
  ): ParsedStoryEnvelope => {
    const cleanStory = stripStoryDelimiterArtifacts(rawStoryInput);
    const cleanedTitle = explicitTitle?.trim();

    let title = cleanedTitle || fallbackTitle;
    let body = cleanStory;
    if (extractTitle && !cleanedTitle && cleanStory) {
      const split = extractStoryTitleAndBody(cleanStory, fallbackCharacterName);
      title = split.title;
      body = split.body;
    }

    const cappedExplicitSummary = capStorySummary(rawSummaryInput, STORY_SUMMARY_MAX_CHARS);
    const resolvedSummary =
      cappedExplicitSummary ||
      safeFallbackSummary ||
      capStorySummary(body, Math.min(360, STORY_SUMMARY_MAX_CHARS));

    return {
      title,
      storyText: body,
      summary: resolvedSummary,
      usedFallback,
    };
  };

  // 1. Tolerant delimiter parsing (handles 2-or-3 angle brackets, missing open tag, typoed end tags)
  const summaryOpenMatch = SUMMARY_OPEN_TAG_RE.exec(normalized);
  const storyOpenMatch = STORY_OPEN_TAG_RE.exec(normalized);
  const storyEndMatch = STORY_END_TAG_RE.exec(normalized);

  if (summaryOpenMatch || storyOpenMatch || storyEndMatch) {
    const summaryStartIdx = summaryOpenMatch?.index;
    const rawStorySection =
      summaryStartIdx !== undefined ? normalized.slice(0, summaryStartIdx) : normalized;

    let rawSummarySection = '';
    if (summaryOpenMatch && summaryStartIdx !== undefined) {
      const afterSummary = normalized.slice(summaryStartIdx + summaryOpenMatch[0].length);
      rawSummarySection = afterSummary
        .split(SUMMARY_END_TAG_RE)[0]
        .replace(ANY_STORY_DELIMITER_RE, '')
        .trim();
    }

    const hasCompleteTags =
      Boolean(storyOpenMatch) && Boolean(storyEndMatch) && Boolean(summaryOpenMatch);

    const parsed = finalizeParsed(rawStorySection, rawSummarySection, !hasCompleteTags);
    if (parsed.storyText) {
      return parsed;
    }
  }

  // 2. JSON / fenced JSON fallback
  const unfenced = normalized
    .replace(/^```(?:json)?\s*\n?/i, '')
    .replace(/\n?```$/i, '')
    .trim();
  if (unfenced.startsWith('{') && unfenced.endsWith('}')) {
    try {
      const parsedJson = JSON.parse(unfenced) as {
        title?: unknown;
        story?: unknown;
        storyText?: unknown;
        summary?: unknown;
      };
      const candidateStory =
        typeof parsedJson.story === 'string'
          ? parsedJson.story.trim()
          : typeof parsedJson.storyText === 'string'
            ? parsedJson.storyText.trim()
            : '';
      if (candidateStory) {
        const candidateSummary =
          typeof parsedJson.summary === 'string' ? parsedJson.summary.trim() : '';
        const explicitTitle =
          typeof parsedJson.title === 'string' ? parsedJson.title.trim() : '';
        return finalizeParsed(candidateStory, candidateSummary, true, explicitTitle || undefined);
      }
    } catch {
      // Fall through to raw plain-text fallback below
    }
  }

  // 3. Plain-text fallback (never leave raw delimiter markers or crash UI)
  return finalizeParsed(normalized, '', true);
}

export function buildStoryGenerationRequestConfig(params: {
  apiKey: string;
  model: string;
  sessionId: string;
  mode: StoryGenerationMode;
  userContent: string;
  promptCachingEnabled: boolean;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}): JournalOpenRouterRequestConfig {
  const {
    apiKey,
    model,
    sessionId,
    mode,
    userContent,
    promptCachingEnabled,
    temperature = 0.7,
    maxTokens,
    signal,
  } = params;

  const addendum =
    mode === 'continuation'
      ? STORY_CONTINUATION_ADDENDUM
      : mode === 'edited-refresh'
        ? STORY_EDITED_REFRESH_ADDENDUM
        : STORY_INITIAL_ADDENDUM;

  const systemText = `${STORY_ADAPTATION_SYSTEM_PROMPT}\n\n${addendum}`;

  const systemContent: ChatApiContent = promptCachingEnabled
    ? [
        {
          type: 'text',
          text: systemText,
          cache_control: { type: 'ephemeral' },
        },
      ]
    : systemText;

  return {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    init: {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : '',
        'X-Title': 'Dark Chat',
      },
      ...(signal ? { signal } : {}),
      body: JSON.stringify({
        model,
        session_id: sessionId,
        stream: false,
        temperature,
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        reasoning: OPENROUTER_DISABLE_REASONING,
        messages: [
          { role: 'system', content: systemContent },
          { role: 'user', content: userContent },
        ],
      }),
    },
  };
}

export function buildEditedStorySummaryRequestConfig(params: {
  apiKey: string;
  model: string;
  sessionId: string;
  storyText: string;
  promptCachingEnabled: boolean;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}): JournalOpenRouterRequestConfig {
  const {
    apiKey,
    model,
    sessionId,
    storyText,
    promptCachingEnabled,
    temperature = 0.3,
    maxTokens = 320,
    signal,
  } = params;

  const systemContent: ChatApiContent = promptCachingEnabled
    ? [
        {
          type: 'text',
          text: STORY_PRE_SUMMARY_SYSTEM_PROMPT,
          cache_control: { type: 'ephemeral' },
        },
      ]
    : STORY_PRE_SUMMARY_SYSTEM_PROMPT;

  return {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    init: {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : '',
        'X-Title': 'Dark Chat',
      },
      ...(signal ? { signal } : {}),
      body: JSON.stringify({
        model,
        session_id: sessionId,
        stream: false,
        temperature,
        max_tokens: maxTokens,
        reasoning: OPENROUTER_DISABLE_REASONING,
        messages: [
          { role: 'system', content: systemContent },
          { role: 'user', content: `Summarize this story:\n\n${storyText}` },
        ],
      }),
    },
  };
}

export function buildStoryOpenRouterRequestConfig(params: {
  apiKey: string;
  model: string;
  sessionId: string;
  transcriptMarkdown: string;
  promptCachingEnabled: boolean;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}): JournalOpenRouterRequestConfig {
  return buildStoryGenerationRequestConfig({
    apiKey: params.apiKey,
    model: params.model,
    sessionId: params.sessionId,
    mode: 'initial',
    userContent: params.transcriptMarkdown,
    promptCachingEnabled: params.promptCachingEnabled,
    temperature: params.temperature,
    maxTokens: params.maxTokens,
    signal: params.signal,
  });
}
