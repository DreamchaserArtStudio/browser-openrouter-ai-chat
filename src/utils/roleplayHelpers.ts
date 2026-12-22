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

      const response = await fetch(requestConfig.url, requestConfig.init);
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

// --- Story Adaptation Prompt & OpenRouter Request Builder ---

export const STORY_ADAPTATION_SYSTEM_PROMPT = `Adapt the provided transcript into a cohesive short story in **tight third-person limited POV of the AI-controlled character**.

Write in **simple past tense** throughout; use past perfect only when referring to events that occurred before the narrative's starting timeline.

Develop the character’s inner thoughts, emotions, and psychological depth based on their established personality, dialogue, and reactions. Never invent the user's character's thoughts, feelings, motives, or intentions; preserve ambiguity.

Stay faithful to the transcript’s events, characters, and dynamics. Do not invent plot points or change the source’s tone. Preserve its emotional atmosphere, whether light, romantic, dark, or morally complex.

Use polished, engaging prose with natural internal reflection, subtext, and vivid but restrained description. Avoid purple prose, filler, repetitive emotional explanations, and literal thought dumps.

Begin with a short, evocative title. Let the narrative deepen what is already present in the source, without changing what happened.`;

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
  const {
    apiKey,
    model,
    sessionId,
    transcriptMarkdown,
    promptCachingEnabled,
    temperature = 0.7,
    maxTokens,
    signal,
  } = params;

  const systemContent: ChatApiContent = promptCachingEnabled
    ? [
        {
          type: 'text',
          text: STORY_ADAPTATION_SYSTEM_PROMPT,
          cache_control: { type: 'ephemeral' },
        },
      ]
    : STORY_ADAPTATION_SYSTEM_PROMPT;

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
        messages: [
          { role: 'system', content: systemContent },
          { role: 'user', content: transcriptMarkdown },
        ],
      }),
    },
  };
}
