import {
  BUILTIN_SETTING_PRESETS,
  CHAT_STYLE_IDS,
  CHAT_STYLE_PRESETS,
  DEFAULT_CHAT_STYLE,
  FIELD_LIMITS,
  FREE_MODELS,
  type CharacterProfile,
  type ChatStyleId,
  type CustomModel,
  type SettingPreset,
  type StyleConfigs,
} from '../types/chat';

// --- Pure Normalization, Parsing & Formatting Helpers ---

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

export function buildDefaultStyleConfigs(fallbackModel: string): StyleConfigs {
  return {
    casual: {
      model: fallbackModel,
      prompt: CHAT_STYLE_PRESETS.casual.defaultPrompt,
    },
    romance: {
      model: fallbackModel,
      prompt: CHAT_STYLE_PRESETS.romance.defaultPrompt,
    },
    story: {
      model: fallbackModel,
      prompt: CHAT_STYLE_PRESETS.story.defaultPrompt,
    },
    dark: {
      model: fallbackModel,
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
