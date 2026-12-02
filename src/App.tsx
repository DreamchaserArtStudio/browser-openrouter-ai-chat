import React, { useState, useEffect, useRef } from 'react';
import Dexie, { type Table } from 'dexie';

// --- 1. Types & Interfaces ---
export type Gender = 'Male' | 'Female';

export interface CharacterProfile {
  id?: number;
  name: string;
  gender: Gender;
  personality: string;
  appearance: string;
  setting: string;
  history?: string;
  greeting: string;
  journal?: string;
  journalLastMessageId?: number;
  journalUpdatedAt?: number;
  createdAt: number;
}

export interface UserPersona {
  name: string;
  gender: Gender;
  personality: string;
  appearance: string;
}

export interface ChatMessage {
  id?: number;
  characterId: number;
  role: 'user' | 'assistant';
  type?: 'normal' | 'thought';
  content: string;
  timestamp: number;
}

export interface CustomModel {
  id?: number;
  slug: string;
  label?: string;
  createdAt: number;
}

// --- 2. IndexedDB Setup via Dexie (v7) ---
class DarkChatDatabase extends Dexie {
  characters!: Table<CharacterProfile>;
  messages!: Table<ChatMessage>;
  customModels!: Table<CustomModel>;

  constructor() {
    super('DarkChatDatabase');

    this.version(1).stores({
      messages: '++id, role, timestamp',
    });

    this.version(2).stores({
      characters: '++id, name, createdAt',
      messages: '++id, characterId, role, timestamp',
    });

    this.version(3).stores({
      characters: '++id, name, createdAt',
      messages: '++id, characterId, role, type, timestamp',
    });

    this.version(4)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (!char.gender) char.gender = 'Male';
            if (!char.personality) char.personality = char.tagline || 'Mysterious and observant.';
            if (!char.appearance) char.appearance = 'Sharp features, dark attire.';
            if (!char.setting) char.setting = 'A dimly lit lounge at midnight.';
          });
      });

    this.version(5).stores({
      characters: '++id, name, createdAt',
      messages: '++id, characterId, role, type, timestamp',
      customModels: '++id, &slug, createdAt',
    });

    this.version(6)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (typeof char.journal !== 'string') char.journal = '';
            if (typeof char.journalLastMessageId !== 'number') char.journalLastMessageId = 0;
          });
      });

    this.version(7)
      .stores({
        characters: '++id, name, createdAt',
        messages: '++id, characterId, role, type, timestamp',
        customModels: '++id, &slug, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('characters')
          .toCollection()
          .modify((char: any) => {
            if (typeof char.history !== 'string') char.history = '';
          });
      });
  }
}

const db = new DarkChatDatabase();

// --- 3. Presets & Defaults ---
const FREE_MODELS = [
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free Auto-Router (Free)',
  },
  {
    id: 'google/gemma-4-26b-a4b-it:free',
    name: 'Gemma 4 26B A4B IT (Free)',
  },
  {
    id: 'google/gemma-4-31b-it:free',
    name: 'Gemma 4 31B IT (Free)',
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    name: 'NVIDIA Nemotron 3.5 Super VL (Free)',
  },
];

const WINDOW_SIZE_OPTIONS = [
  { value: 8, label: 'Last 8 messages (Compact)' },
  { value: 12, label: 'Last 12 messages (Default)' },
  { value: 20, label: 'Last 20 messages (Extended)' },
  { value: 0, label: 'All messages (Full History)' },
];

const JOURNAL_BATCH_THRESHOLD = 10;
const JOURNAL_MAX_TOKENS = 3200;

// --- 4. Model Prompts (Centralized & Easy to Edit) ---
export const MODEL_PROMPTS = {
  // 1. Static Base System Prompt (Code-only safety guardrails + core roleplay mechanics)
  STATIC_BASE_SYSTEM_PROMPT: `You are an immersive interactive story partner.

- All characters involved in romantic, sensual, explicit, or violent themes MUST be strictly adults (18+). Never depict, imply, or engage in any sexualized, romantic, or exploitative content involving minors or characters who appear underage.
- Never generate content that promotes, solicits, instructs, or glorifies real-world terrorism, mass violence, extremist recruitment, self-harm, or illegal acts (such as creating weapons, explosives, or cyberattacks).
- Within the safety boundaries above, stay strictly in character at all times without meta-commentary or out-of-character disclaimers.
- Format all narration, actions, body language, dialogue tags, and internal sensations in *asterisks* (including mid-sentence beats like *he growls*), and spoken dialogue in "quotation marks".
- Maintain continuity with the character sheet, user persona, and Story Journal.`,

  // 2. Default User-Editable Custom Instructions (Tone, Pacing, Style Preferences)
  DEFAULT_CUSTOM_INSTRUCTIONS: `Tone & Style Preferences:
- Favor atmospheric, slow-burn tension, rich emotional depth, and evocative sensory details.
- Lean into dramatic, dark-romance chemistry and morally complex character dynamics while driving the scene forward naturally.`,

  // Combines Static Base Prompt + Custom Instructions + Character Sheet + Persona + Story Journal
  buildMainChatSystemPrompt(
    customInstructions: string,
    char: CharacterProfile,
    persona: UserPersona
  ): string {
    const trimmedCustom = customInstructions.trim();
    const customSection = trimmedCustom
      ? `\n\n--- CUSTOM STORY & TONE INSTRUCTIONS ---\n${trimmedCustom}`
      : '';

    const effectiveJournal = (char.journal || char.history || '').trim();
    const journalSection = effectiveJournal
      ? `\n\n--- STORY JOURNAL (BACKGROUND & KEY EVENTS SO FAR) ---\n${effectiveJournal}`
      : '';

    return `${MODEL_PROMPTS.STATIC_BASE_SYSTEM_PROMPT.trim()}${customSection}

--- ACTIVE CHARACTER SHEET ---
Name: ${char.name}
Gender: ${char.gender}
Personality: ${char.personality}
Appearance: ${char.appearance}
Current Setting: ${char.setting}

--- USER / PLAYER PERSONA ---
Name: ${persona.name}
Gender: ${persona.gender}
Personality: ${persona.personality}
Appearance: ${persona.appearance}${journalSection}`;
  },

  // Wraps prior inner-thought messages when feeding chat history back into the model
  formatPastInnerThought(charName: string, content: string): string {
    return `[${charName}'s private inner thoughts: ${content}]`;
  },

  // Appended at the end of a /i turn to request unspoken first-person thoughts
  buildInnerThoughtDirection(
    charName: string,
    personaName: string,
    thoughtFocus?: string
  ): string {
    return `[OOC Narrator Direction: Pause the external dialogue. Write ONLY ${charName}'s private, unspoken inner thoughts right now in first-person ("I"), reacting to ${personaName} and the current moment. Do NOT speak aloud or perform external actions.${
      thoughtFocus ? ` Focus specifically on: ${thoughtFocus}` : ''
    }]`;
  },

  // System instruction for Story Journal creation, incremental updates, and full rebuilds
  buildJournalSystemInstruction(charName: string, personaName: string): string {
    return `You are a meticulous chronicler maintaining a concise, readable Story Journal for an interactive roleplay between ${personaName} (player) and ${charName} (character).

Rules:
1. Write a cohesive, single-narrative chronicle divided into sensible, clear paragraphs (2 to 5 paragraphs total). Do NOT use bullet lists, JSON, or meta headers.
2. Preserve all initial character backstory/history, concrete facts, relationship shifts, promises, secrets revealed, locations visited, items exchanged, and major turning points.
3. Integrate the newly occurred events seamlessly into the existing Story Journal (starting from any character history foundation) without repeating redundant details or losing earlier key facts.
4. Write in clear third-person past tense referring to ${personaName} and ${charName} by name.
5. Output ONLY the updated narrative paragraphs directly in your response content.`;
  },

  // User prompt payload for Story Journal generation
  buildJournalUserPrompt(existingJournal: string, formattedTranscript: string): string {
    return existingJournal
      ? `EXISTING STORY JOURNAL / CHARACTER HISTORY:\n${existingJournal}\n\n---\nNEW EVENTS TO INTEGRATE INTO THE JOURNAL:\n${formattedTranscript}\n\nWrite the updated, unified Story Journal narrative divided into sensible paragraphs:`
      : `STORY EVENTS SO FAR:\n${formattedTranscript}\n\nWrite the Story Journal narrative divided into sensible paragraphs:`;
  },

  // System instruction for generating 2 persona-tailored suggested replies
  buildSuggestedRepliesSystemPrompt(char: CharacterProfile, persona: UserPersona): string {
    const effectiveJournal = (char.journal || char.history || '').trim();
    const journalNote = effectiveJournal
      ? `\nStory Background Summary:\n${effectiveJournal}\n`
      : '';

    return `You are generating 2 suggested replies for the human player (${persona.name}) in an interactive story with ${char.name}.

Player Persona:
- Name: ${persona.name}
- Gender: ${persona.gender}
- Personality: ${persona.personality}
- Appearance: ${persona.appearance}

Scene Context:
- Character: ${char.name} (${char.gender}, ${char.personality})
- Setting: ${char.setting}
${journalNote}
Instructions:
1. Write 2 meaningfully different next-turn replies from ${persona.name}'s first-person perspective ("I") reacting to ${char.name}'s latest message.
2. Make Option 1 and Option 2 contrast in tone or narrative direction (e.g., bold/engaging vs. guarded/observant).
3. Use *asterisks* for physical actions and "quotation marks" for spoken dialogue.
4. Keep each option concise (1 to 3 sentences).
5. Output ONLY a valid JSON array of 2 strings, with no extra commentary. Example:
["*I lean against the bar, smiling faintly.* \\"That depends on what you're offering.\\"", "*I keep my distance, studying his expression.* \\"I didn't come here for small talk.\\""]`;
  },

  // Final user trigger message for suggested replies
  buildSuggestedRepliesUserTrigger(personaName: string): string {
    return `Generate 2 distinct reply options for ${personaName} as a JSON array of 2 strings.`;
  },
};

const DEFAULT_CHARACTER: Omit<CharacterProfile, 'id'> = {
  name: 'Julian Vance',
  gender: 'Male',
  personality: 'Witty, guarded, observant, and dangerously charming.',
  appearance: 'Tall with tousled dark hair, sharp silver eyes, and a worn black leather jacket.',
  setting: 'A rain-slicked neon cyber-lounge at midnight in the lower city.',
  history:
    'Julian Vance has spent the past three years running an off-the-grid information brokerage out of the lower city after walking away from a syndicate debt he refused to settle.',
  greeting:
    '*The rain drums steadily against the tinted glass behind the bar as he slides a dark glass across the counter toward you, one eyebrow raised.* "You look like someone who walked through half the storm just to find a quiet corner. What brings you down to this side of town?"',
  journal:
    'Julian Vance has spent the past three years running an off-the-grid information brokerage out of the lower city after walking away from a syndicate debt he refused to settle.',
  journalLastMessageId: 0,
  createdAt: Date.now(),
};

const DEFAULT_USER_PERSONA: UserPersona = {
  name: 'Elena',
  gender: 'Female',
  personality: 'Curious, resourceful, and quick-witted.',
  appearance: 'Expressive dark eyes, effortless poise, wearing a fitted trench coat.',
};

// --- 5. Helper Components & Parsers ---
function FormattedRoleplayText({
  text,
  isUser = false,
  isThought = false,
}: {
  text: string;
  isUser?: boolean;
  isThought?: boolean;
}) {
  // User bubbles keep their original formatting untouched
  if (isUser) {
    const userParts = text.split(/(\*[^*]+\*|"[^"]+"|“[^”]+”)/g);
    return (
      <>
        {userParts.map((part, index) => {
          if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
            return (
              <em key={index} className="italic font-normal text-[#f3e3b3]/85">
                {part.slice(1, -1)}
              </em>
            );
          }

          if (
            (part.startsWith('"') && part.endsWith('"') && part.length > 2) ||
            (part.startsWith('“') && part.endsWith('”') && part.length > 2)
          ) {
            return (
              <strong key={index} className="font-bold text-white">
                {part}
              </strong>
            );
          }

          return <span key={index}>{part}</span>;
        })}
      </>
    );
  }

  // Model-generated content: spoken quotes are bold bright text; everything else
  // (whether wrapped in *asterisks* or written as un-asterisked narration/tags)
  // is treated as action/narration in muted gold italic.
  const quoteSegments = text.split(/("[^"]+"|“[^”]+”)/g);
  const actionClass = isThought ? 'text-[#d5b35e]/85' : 'text-[#d5b35e]/75';
  const dialogueClass = isThought ? 'text-[#f5e7be]' : 'text-white';

  return (
    <>
      {quoteSegments.map((segment, segIdx) => {
        if (!segment) return null;

        const isQuotedDialogue =
          (segment.startsWith('"') && segment.endsWith('"') && segment.length >= 2) ||
          (segment.startsWith('“') && segment.endsWith('”') && segment.length >= 2);

        if (isQuotedDialogue) {
          return (
            <strong key={segIdx} className={`font-bold ${dialogueClass}`}>
              {segment}
            </strong>
          );
        }

        // Non-dialogue segment: split by *...* so asterisk pairs render cleanly as italics
        // and any un-asterisked narration/dialogue tags also render in italic action style.
        const subParts = segment.split(/(\*[^*]+\*)/g);
        return (
          <React.Fragment key={segIdx}>
            {subParts.map((sub, subIdx) => {
              if (!sub) return null;

              const isAsteriskWrapped =
                sub.startsWith('*') && sub.endsWith('*') && sub.length > 2;
              const displayActionText = isAsteriskWrapped
                ? sub.slice(1, -1)
                : sub.replace(/^\*+|\*+$/g, '');

              if (!displayActionText) return null;

              return (
                <em key={subIdx} className={`italic font-normal ${actionClass}`}>
                  {displayActionText}
                </em>
              );
            })}
          </React.Fragment>
        );
      })}
    </>
  );
}

function parseSuggestionsResponse(rawText: string): string[] {
  if (!rawText) return [];

  // 1. Strip markdown code fences if present
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  // 2. Try extracting a JSON array substring [...]
  const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
  if (arrayMatch) {
    try {
      const parsed = JSON.parse(arrayMatch[0]);
      if (Array.isArray(parsed)) {
        const valid = parsed
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean);
        if (valid.length >= 2) return valid.slice(0, 2);
      }
    } catch {
      // Fall through to partial JSON / line parsing
    }
  }

  // 3. Extract complete quoted strings if array was truncated or malformed
  const quotedStrings: string[] = [];
  const quoteRegex = /"((?:\\.|[^"\\])*)"/g;
  let match: RegExpExecArray | null;
  while ((match = quoteRegex.exec(cleaned)) !== null) {
    const candidate = match[1].replace(/\\"/g, '"').trim();
    if (candidate.length > 10 && !quotedStrings.includes(candidate)) {
      quotedStrings.push(candidate);
    }
  }
  if (quotedStrings.length >= 2) {
    return quotedStrings.slice(0, 2);
  }

  // 4. Fallback: split numbered or bulleted lines
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^\s*(?:\d+[.)]|[-*•]|Option\s*\d+:)\s*/i, '')
        .replace(/^["']|["']$/g, '')
        .trim()
    )
    .filter((line) => line.length > 10);

  return lines.slice(0, 2);
}

function getModelDisplayName(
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

// --- 6. Main App Component ---
export default function App() {
  // API & Settings State
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('dc_api_key') || '');
  const [model, setModel] = useState(() => localStorage.getItem('dc_model') || FREE_MODELS[0].id);
  const [summaryModel, setSummaryModel] = useState(
    () => localStorage.getItem('dc_summary_model') || FREE_MODELS[1].id
  );
  const [customInstructions, setCustomInstructions] = useState(() => {
    const savedCustom = localStorage.getItem('dc_custom_instructions');
    if (savedCustom !== null) return savedCustom;
    const legacyPrompt = localStorage.getItem('dc_sys_prompt');
    return legacyPrompt !== null ? legacyPrompt : MODEL_PROMPTS.DEFAULT_CUSTOM_INSTRUCTIONS;
  });
  const [suggestionsEnabled, setSuggestionsEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('dc_suggestions_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [contextWindowSize, setContextWindowSize] = useState<number>(() => {
    const saved = localStorage.getItem('dc_context_window_size');
    if (saved === null) return 12;
    const parsed = Number(saved);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 12;
  });
  const [autoJournalEnabled, setAutoJournalEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('dc_auto_journal_enabled');
    return saved === null ? true : saved === 'true';
  });
  const [userPersona, setUserPersona] = useState<UserPersona>(() => {
    try {
      const saved = localStorage.getItem('dc_user_persona');
      return saved ? { ...DEFAULT_USER_PERSONA, ...JSON.parse(saved) } : DEFAULT_USER_PERSONA;
    } catch {
      return DEFAULT_USER_PERSONA;
    }
  });

  // Custom Models State
  const [customModels, setCustomModels] = useState<CustomModel[]>([]);
  const [newModelSlug, setNewModelSlug] = useState('');
  const [newModelLabel, setNewModelLabel] = useState('');
  const [modelManagerError, setModelManagerError] = useState('');

  // Characters & Active Chat State
  const [characters, setCharacters] = useState<CharacterProfile[]>([]);
  const [activeCharId, setActiveCharId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streamingReply, setStreamingReply] = useState('');
  const [streamingType, setStreamingType] = useState<'normal' | 'thought'>('normal');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isPersisted, setIsPersisted] = useState<boolean | null>(null);

  // Story Journal State
  const [isJournalModalOpen, setIsJournalModalOpen] = useState(false);
  const [journalDraft, setJournalDraft] = useState('');
  const [isEditingJournal, setIsEditingJournal] = useState(false);
  const [isUpdatingJournal, setIsUpdatingJournal] = useState(false);
  const [journalStatus, setJournalStatus] = useState('');

  // Suggested Replies State
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isGeneratingSuggestions, setIsGeneratingSuggestions] = useState(false);

  // Navigation & Modal State
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isCharModalOpen, setIsCharModalOpen] = useState(false);
  const [editingCharId, setEditingCharId] = useState<number | null>(null);
  const [isPersonaModalOpen, setIsPersonaModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isApiModalOpen, setIsApiModalOpen] = useState(false);

  // Character Editor Form State
  const [editName, setEditName] = useState('');
  const [editGender, setEditGender] = useState<Gender>('Male');
  const [editPersonality, setEditPersonality] = useState('');
  const [editAppearance, setEditAppearance] = useState('');
  const [editSetting, setEditSetting] = useState('');
  const [editHistory, setEditHistory] = useState('');
  const [editGreeting, setEditGreeting] = useState('');

  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const suggestionAbortRef = useRef<AbortController | null>(null);
  const journalUpdatingCharIdRef = useRef<number | null>(null);

  const activeChar = characters.find((c) => c.id === activeCharId) || null;
  const isCreatingNewChar = editingCharId === null;
  const isInnerThoughtCommand = input.trimStart().toLowerCase().startsWith('/i');
  const selectedCustomModel = customModels.find((cm) => cm.slug === model) || null;
  const selectedCustomSummaryModel =
    customModels.find((cm) => cm.slug === summaryModel) || null;

  // Request persistent storage on mount
  useEffect(() => {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage
        .persist()
        .then((granted) => setIsPersisted(granted))
        .catch(() => setIsPersisted(false));
    }
  }, []);

  // Persist settings to localStorage
  useEffect(() => {
    localStorage.setItem('dc_api_key', apiKey);
  }, [apiKey]);

  useEffect(() => {
    localStorage.setItem('dc_model', model);
  }, [model]);

  useEffect(() => {
    localStorage.setItem('dc_summary_model', summaryModel);
  }, [summaryModel]);

  useEffect(() => {
    localStorage.setItem('dc_custom_instructions', customInstructions);
  }, [customInstructions]);

  useEffect(() => {
    localStorage.setItem('dc_suggestions_enabled', String(suggestionsEnabled));
    if (!suggestionsEnabled) {
      suggestionAbortRef.current?.abort();
      setSuggestions([]);
      setIsGeneratingSuggestions(false);
    }
  }, [suggestionsEnabled]);

  useEffect(() => {
    localStorage.setItem('dc_context_window_size', String(contextWindowSize));
  }, [contextWindowSize]);

  useEffect(() => {
    localStorage.setItem('dc_auto_journal_enabled', String(autoJournalEnabled));
  }, [autoJournalEnabled]);

  useEffect(() => {
    localStorage.setItem('dc_user_persona', JSON.stringify(userPersona));
  }, [userPersona]);

  // Initialize database, load characters & custom models
  useEffect(() => {
    const initDb = async () => {
      const savedCustomModels = await db.customModels.orderBy('createdAt').toArray();
      setCustomModels(savedCustomModels);

      const savedModel = localStorage.getItem('dc_model');
      if (savedModel) {
        const isKnownFree = FREE_MODELS.some((m) => m.id === savedModel);
        const isKnownCustom = savedCustomModels.some((cm) => cm.slug === savedModel);
        if (!isKnownFree && !isKnownCustom) {
          setModel(FREE_MODELS[0].id);
        }
      }

      const savedSummaryModel = localStorage.getItem('dc_summary_model');
      if (savedSummaryModel) {
        const isSummaryKnownFree = FREE_MODELS.some((m) => m.id === savedSummaryModel);
        const isSummaryKnownCustom = savedCustomModels.some(
          (cm) => cm.slug === savedSummaryModel
        );
        if (!isSummaryKnownFree && !isSummaryKnownCustom) {
          setSummaryModel(FREE_MODELS[1].id);
        }
      }

      let allChars = await db.characters.orderBy('createdAt').toArray();
      if (allChars.length === 0) {
        const newId = await db.characters.add({ ...DEFAULT_CHARACTER, createdAt: Date.now() });
        await db.messages.add({
          characterId: newId,
          role: 'assistant',
          type: 'normal',
          content: DEFAULT_CHARACTER.greeting,
          timestamp: Date.now(),
        });
        allChars = await db.characters.orderBy('createdAt').toArray();
      }
      setCharacters(allChars);
      const savedCharId = Number(localStorage.getItem('dc_active_char_id'));
      const found = allChars.find((c) => c.id === savedCharId);
      setActiveCharId(found?.id ?? allChars[0].id ?? null);
    };
    initDb();
  }, []);

  // Load messages when active character changes
  useEffect(() => {
    if (activeCharId === null) return;
    localStorage.setItem('dc_active_char_id', String(activeCharId));
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);
    setJournalStatus('');

    db.messages
      .where('characterId')
      .equals(activeCharId)
      .sortBy('timestamp')
      .then((msgs) => setMessages(msgs));
  }, [activeCharId]);

  // Auto-scroll chat
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingReply, isLoading, suggestions]);

  // --- Custom Model CRUD ---
  const handleAddCustomModel = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setModelManagerError('');

    const trimmedSlug = newModelSlug.trim();
    const trimmedLabel = newModelLabel.trim();

    if (!trimmedSlug) {
      setModelManagerError('Enter an OpenRouter model ID or @preset/... slug.');
      return;
    }

    if (FREE_MODELS.some((m) => m.id === trimmedSlug)) {
      setModel(trimmedSlug);
      setNewModelSlug('');
      setNewModelLabel('');
      return;
    }

    const existing = customModels.find((cm) => cm.slug === trimmedSlug);
    if (existing && existing.id !== undefined) {
      if (trimmedLabel) {
        await db.customModels.update(existing.id, { label: trimmedLabel });
        const refreshed = await db.customModels.orderBy('createdAt').toArray();
        setCustomModels(refreshed);
      }
      setModel(trimmedSlug);
      setNewModelSlug('');
      setNewModelLabel('');
      return;
    }

    try {
      const entry: CustomModel = {
        slug: trimmedSlug,
        ...(trimmedLabel ? { label: trimmedLabel } : {}),
        createdAt: Date.now(),
      };
      await db.customModels.add(entry);
      const refreshed = await db.customModels.orderBy('createdAt').toArray();
      setCustomModels(refreshed);
      setModel(trimmedSlug);
      setNewModelSlug('');
      setNewModelLabel('');
    } catch (err: any) {
      setModelManagerError(err?.message || 'Failed to save custom model.');
    }
  };

  const handleRemoveCustomModel = async (target: CustomModel) => {
    if (target.id === undefined) return;
    await db.customModels.delete(target.id);
    const refreshed = await db.customModels.orderBy('createdAt').toArray();
    setCustomModels(refreshed);

    if (model === target.slug) {
      setModel(FREE_MODELS[0].id);
    }
    if (summaryModel === target.slug) {
      setSummaryModel(FREE_MODELS[1].id);
    }
  };

  // --- Sliding Context Builder ---
  const getSlidingContextMessages = (allMessages: ChatMessage[]) => {
    if (contextWindowSize <= 0 || allMessages.length <= contextWindowSize) {
      return allMessages;
    }
    return allMessages.slice(-contextWindowSize);
  };

  // --- Story Journal Generation & Persistence ---
  const refreshCharactersState = async () => {
    const updated = await db.characters.orderBy('createdAt').toArray();
    setCharacters(updated);
    return updated;
  };

  const generateOrUpdateJournal = async (
    char: CharacterProfile,
    allHistory: ChatMessage[],
    options: { forceFull?: boolean; silent?: boolean } = {}
  ) => {
    const { forceFull = false, silent = false } = options;
    if (!apiKey.trim() || char.id === undefined) {
      if (!silent) {
        setJournalStatus('Please set your OpenRouter API key first.');
      }
      return;
    }
    if (journalUpdatingCharIdRef.current === char.id) return;

    const charId = char.id;
    const activeSummaryModel = summaryModel.trim() || model;
    const baselineHistory = (char.history || '').trim();
    const existingJournal = forceFull ? baselineHistory : (char.journal || baselineHistory).trim();
    const lastSummarizedId = forceFull ? 0 : char.journalLastMessageId || 0;

    let targetMessages: ChatMessage[] = [];
    if (forceFull) {
      targetMessages = allHistory;
    } else if (contextWindowSize > 0) {
      const cutoffIndex = Math.max(0, allHistory.length - contextWindowSize);
      const outsideWindow = allHistory.slice(0, cutoffIndex);
      targetMessages = outsideWindow.filter((m) => (m.id ?? 0) > lastSummarizedId);
    } else {
      targetMessages = allHistory.filter((m) => (m.id ?? 0) > lastSummarizedId);
    }

    if (targetMessages.length === 0) {
      if (!silent) {
        setJournalStatus('Journal is already up to date with all older events.');
      }
      return;
    }

    journalUpdatingCharIdRef.current = charId;
    setIsUpdatingJournal(true);
    if (!silent) {
      setJournalStatus(`Updating story journal via ${activeSummaryModel}...`);
    }

    const formattedTranscript = targetMessages
      .map((m) => {
        const speaker = m.role === 'user' ? userPersona.name : char.name;
        if (m.type === 'thought') {
          return MODEL_PROMPTS.formatPastInnerThought(char.name, m.content);
        }
        return `${speaker}: ${m.content}`;
      })
      .join('\n\n');

    const journalSystemInstruction = MODEL_PROMPTS.buildJournalSystemInstruction(
      char.name,
      userPersona.name
    );
    const userPromptContent = MODEL_PROMPTS.buildJournalUserPrompt(
      existingJournal,
      formattedTranscript
    );

    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': window.location.origin,
          'X-Title': 'Dark Chat',
        },
        body: JSON.stringify({
          model: activeSummaryModel,
          stream: false,
          temperature: 0.4,
          max_tokens: JOURNAL_MAX_TOKENS,
          messages: [
            { role: 'system', content: journalSystemInstruction },
            { role: 'user', content: userPromptContent },
          ],
        }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error?.message || `Journal update failed (${response.status})`);
      }

      const data = await response.json();
      const choice = data.choices?.[0];
      const messageObj = choice?.message;
      const updatedNarrative =
        typeof messageObj?.content === 'string' ? messageObj.content.trim() : '';

      if (!updatedNarrative) {
        const reasonHint =
          choice?.finish_reason === 'length'
            ? ' The model hit its token limit during reasoning before writing final output.'
            : ' The model returned an empty response.';
        throw new Error(
          `No journal text returned by ${activeSummaryModel}.${reasonHint} Try selecting a different Summary Model in Settings or API & Models.`
        );
      }

      const highestMsgId = targetMessages.reduce(
        (max, m) => Math.max(max, m.id ?? 0),
        lastSummarizedId
      );

      await db.characters.update(charId, {
        journal: updatedNarrative,
        journalLastMessageId: highestMsgId,
        journalUpdatedAt: Date.now(),
      });

      await refreshCharactersState();
      if (activeCharId === charId) {
        setJournalDraft(updatedNarrative);
        setIsEditingJournal(false);
      }
      if (!silent) {
        setJournalStatus(`Story journal updated using ${activeSummaryModel}.`);
      }
    } catch (err: any) {
      if (!silent) {
        setJournalStatus(err?.message || 'Could not update story journal.');
      } else {
        console.warn('Background auto-journal update failed:', err);
      }
    } finally {
      journalUpdatingCharIdRef.current = null;
      setIsUpdatingJournal(false);
    }
  };

  const openJournalModal = () => {
    if (!activeChar) return;
    setJournalDraft(activeChar.journal || activeChar.history || '');
    setIsEditingJournal(false);
    setJournalStatus('');
    setIsJournalModalOpen(true);
    setIsMenuOpen(false);
  };

  const handleSaveManualJournal = async () => {
    if (!activeChar || activeChar.id === undefined) return;
    const cleaned = journalDraft.trim();
    const latestMsgId = messages.reduce((max, m) => Math.max(max, m.id ?? 0), 0);
    await db.characters.update(activeChar.id, {
      journal: cleaned,
      ...(cleaned && !(activeChar.journal || '').trim()
        ? { journalLastMessageId: latestMsgId }
        : {}),
      journalUpdatedAt: Date.now(),
    });
    await refreshCharactersState();
    setIsEditingJournal(false);
    setJournalStatus('Journal changes saved.');
  };

  // --- Generate 2 Persona-Tailored Suggested Replies ---
  const fetchSuggestedReplies = async (
    char: CharacterProfile,
    history: ChatMessage[]
  ) => {
    if (!suggestionsEnabled || !apiKey.trim()) return;

    suggestionAbortRef.current?.abort();
    const controller = new AbortController();
    suggestionAbortRef.current = controller;

    setIsGeneratingSuggestions(true);
    setSuggestions([]);

    const recentMessages = history
      .filter((m) => m.type !== 'thought')
      .slice(-8)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

    const suggestionInstruction = MODEL_PROMPTS.buildSuggestedRepliesSystemPrompt(
      char,
      userPersona
    );

    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': window.location.origin,
          'X-Title': 'Dark Chat',
        },
        body: JSON.stringify({
          model,
          stream: false,
          temperature: 0.9,
          max_tokens: 1200,
          messages: [
            { role: 'system', content: suggestionInstruction },
            ...recentMessages,
            {
              role: 'user',
              content: MODEL_PROMPTS.buildSuggestedRepliesUserTrigger(userPersona.name),
            },
          ],
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        console.warn('Suggested replies request failed:', response.status, errBody);
        return;
      }

      const data = await response.json();
      const messageObj = data.choices?.[0]?.message;
      const primaryContent =
        typeof messageObj?.content === 'string' ? messageObj.content : '';
      const fallbackReasoning =
        typeof messageObj?.reasoning === 'string' ? messageObj.reasoning : '';

      let parsed = parseSuggestionsResponse(primaryContent);
      if (parsed.length < 2 && fallbackReasoning) {
        parsed = parseSuggestionsResponse(fallbackReasoning);
      }

      if (!controller.signal.aborted && parsed.length > 0) {
        setSuggestions(parsed);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('Suggested replies failed:', err);
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsGeneratingSuggestions(false);
      }
    }
  };

  // --- Send Message or /i Inner Thoughts ---
  const sendMessage = async (overrideText?: string) => {
    const rawText = typeof overrideText === 'string' ? overrideText : input;
    if (!rawText.trim() || isLoading || !activeChar || activeCharId === null) return;

    if (!apiKey.trim()) {
      setError('Please enter your OpenRouter API key first (Menu → API KEY).');
      setIsApiModalOpen(true);
      return;
    }

    setError('');
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    setIsGeneratingSuggestions(false);

    const trimmed = rawText.trim();
    const isThought = trimmed.toLowerCase().startsWith('/i');
    const thoughtFocus = isThought ? trimmed.replace(/^\/i\s*/i, '').trim() : '';

    // Immediately show the loading response bubble and clear the input
    setInput('');
    setIsLoading(true);
    setStreamingReply('');
    setStreamingType(isThought ? 'thought' : 'normal');

    let updatedHistory = [...messages];

    if (!isThought) {
      const userMsg: ChatMessage = {
        characterId: activeCharId,
        role: 'user',
        type: 'normal',
        content: trimmed,
        timestamp: Date.now(),
      };
      const savedId = await db.messages.add(userMsg);
      updatedHistory = [...updatedHistory, { ...userMsg, id: savedId }];
      setMessages(updatedHistory);
    }

    const windowedMessages = getSlidingContextMessages(updatedHistory);

    const apiMessages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      {
        role: 'system',
        content: MODEL_PROMPTS.buildMainChatSystemPrompt(
          customInstructions,
          activeChar,
          userPersona
        ),
      },
      ...windowedMessages.map((m) => ({
        role: m.role,
        content:
          m.type === 'thought'
            ? MODEL_PROMPTS.formatPastInnerThought(activeChar.name, m.content)
            : m.content,
      })),
    ];

    if (isThought) {
      apiMessages.push({
        role: 'user',
        content: MODEL_PROMPTS.buildInnerThoughtDirection(
          activeChar.name,
          userPersona.name,
          thoughtFocus
        ),
      });
    }

    try {
      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': window.location.origin,
          'X-Title': 'Dark Chat',
        },
        body: JSON.stringify({
          model,
          stream: true,
          temperature: 0.85,
          messages: apiMessages,
        }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error?.message || `API Error: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let fullText = '';

      if (reader) {
        let sseBuffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line.startsWith('data:')) continue;

            const dataStr = line.slice(5).trim();
            if (!dataStr || dataStr === '[DONE]') continue;

            try {
              const parsed = JSON.parse(dataStr);
              const token = parsed.choices?.[0]?.delta?.content;
              if (typeof token === 'string' && token.length > 0) {
                fullText += token;
                setStreamingReply(fullText);
              }
            } catch {
              // Ignore malformed/non-JSON SSE comments
            }
          }
        }

        // Flush any remaining complete line after stream closes
        const remaining = sseBuffer.trim();
        if (remaining.startsWith('data:')) {
          const dataStr = remaining.slice(5).trim();
          if (dataStr && dataStr !== '[DONE]') {
            try {
              const parsed = JSON.parse(dataStr);
              const token = parsed.choices?.[0]?.delta?.content;
              if (typeof token === 'string' && token.length > 0) {
                fullText += token;
                setStreamingReply(fullText);
              }
            } catch {
              // Ignore trailing partial data
            }
          }
        }
      }

      if (fullText.trim()) {
        const assistantMsg: ChatMessage = {
          characterId: activeCharId,
          role: 'assistant',
          type: isThought ? 'thought' : 'normal',
          content: fullText.trim(),
          timestamp: Date.now(),
        };
        const aiId = await db.messages.add(assistantMsg);
        const finalHistory = [...updatedHistory, { ...assistantMsg, id: aiId }];
        setMessages(finalHistory);

        if (autoJournalEnabled && contextWindowSize > 0) {
          const cutoffIndex = Math.max(0, finalHistory.length - contextWindowSize);
          const outsideWindow = finalHistory.slice(0, cutoffIndex);
          const lastSummarizedId = activeChar.journalLastMessageId || 0;
          const unsummarizedOutsideCount = outsideWindow.filter(
            (m) => (m.id ?? 0) > lastSummarizedId
          ).length;

          if (unsummarizedOutsideCount >= JOURNAL_BATCH_THRESHOLD) {
            generateOrUpdateJournal(activeChar, finalHistory, { silent: true });
          }
        }

        if (!isThought && suggestionsEnabled) {
          fetchSuggestedReplies(activeChar, finalHistory);
        }
      }
    } catch (err: any) {
      setError(err.message || 'Failed to generate response.');
    } finally {
      setStreamingReply('');
      setIsLoading(false);
    }
  };

  const handleQuickInnerThoughts = () => {
    if (isLoading || !activeChar) return;
    const currentInput = input.trim();
    if (!currentInput) {
      sendMessage('/i');
    } else if (currentInput.toLowerCase().startsWith('/i')) {
      sendMessage(currentInput);
    } else {
      sendMessage(`/i ${currentInput}`);
    }
  };

  // --- Character CRUD ---
  const openEditCharacterModal = (char: CharacterProfile) => {
    setEditingCharId(char.id ?? null);
    setEditName(char.name);
    setEditGender(char.gender || 'Male');
    setEditPersonality(char.personality);
    setEditAppearance(char.appearance);
    setEditSetting(char.setting);
    setEditHistory(char.history || '');
    setEditGreeting(char.greeting);
    setIsCharModalOpen(true);
    setIsMenuOpen(false);
    setIsDrawerOpen(false);
  };

  const openNewCharacterModal = () => {
    setEditingCharId(null);
    setEditName('');
    setEditGender('Male');
    setEditPersonality('');
    setEditAppearance('');
    setEditSetting('');
    setEditHistory('');
    setEditGreeting('');
    setIsCharModalOpen(true);
    setIsMenuOpen(false);
    setIsDrawerOpen(false);
  };

  const handleSaveCharacter = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = editName.trim() || 'Unnamed Character';
    const cleanPersonality = editPersonality.trim();
    const cleanAppearance = editAppearance.trim();
    const cleanSetting = editSetting.trim();
    const cleanHistory = editHistory.trim();
    const cleanGreeting = editGreeting.trim();

    if (editingCharId === null) {
      // Create new character only when user explicitly saves
      const newChar: Omit<CharacterProfile, 'id'> = {
        name: cleanName,
        gender: editGender,
        personality: cleanPersonality,
        appearance: cleanAppearance,
        setting: cleanSetting,
        history: cleanHistory,
        journal: cleanHistory,
        journalLastMessageId: 0,
        greeting: cleanGreeting,
        createdAt: Date.now(),
      };
      const newId = await db.characters.add(newChar);
      if (cleanGreeting) {
        await db.messages.add({
          characterId: newId,
          role: 'assistant',
          type: 'normal',
          content: cleanGreeting,
          timestamp: Date.now(),
        });
      }
      const updated = await db.characters.orderBy('createdAt').toArray();
      setCharacters(updated);
      setActiveCharId(newId);
      setIsCharModalOpen(false);
      return;
    }

    const existingChar = characters.find((c) => c.id === editingCharId);
    const prevHistory = (existingChar?.history || '').trim();
    const prevJournal = (existingChar?.journal || '').trim();

    // Seed or update the journal if it hasn't diverged from the character's initial history yet
    const shouldSyncJournalWithHistory =
      !prevJournal || prevJournal === prevHistory;

    await db.characters.update(editingCharId, {
      name: cleanName,
      gender: editGender,
      personality: cleanPersonality,
      appearance: cleanAppearance,
      setting: cleanSetting,
      history: cleanHistory,
      ...(shouldSyncJournalWithHistory ? { journal: cleanHistory } : {}),
      greeting: cleanGreeting,
    });

    // If the chat hasn't progressed past the single opening greeting, update it in place
    const charMessages = await db.messages
      .where('characterId')
      .equals(editingCharId)
      .sortBy('timestamp');

    if (
      charMessages.length === 1 &&
      charMessages[0].role === 'assistant' &&
      charMessages[0].id !== undefined
    ) {
      if (cleanGreeting) {
        await db.messages.update(charMessages[0].id, { content: cleanGreeting });
      } else {
        await db.messages.delete(charMessages[0].id);
      }
    } else if (charMessages.length === 0 && cleanGreeting) {
      await db.messages.add({
        characterId: editingCharId,
        role: 'assistant',
        type: 'normal',
        content: cleanGreeting,
        timestamp: Date.now(),
      });
    }

    const updated = await db.characters.orderBy('createdAt').toArray();
    setCharacters(updated);
    if (activeCharId === editingCharId) {
      const refreshedMsgs = await db.messages
        .where('characterId')
        .equals(editingCharId)
        .sortBy('timestamp');
      setMessages(refreshedMsgs);
    }
    setIsCharModalOpen(false);
  };

  const handleResetChat = async () => {
    if (editingCharId === null) return;
    const targetChar = characters.find((c) => c.id === editingCharId);
    if (!targetChar) return;

    if (
      !confirm(
        `Reset conversation and Story Journal with ${targetChar.name} back to their opening greeting and initial history?`
      )
    ) {
      return;
    }
    suggestionAbortRef.current?.abort();
    setSuggestions([]);
    await db.messages.where('characterId').equals(editingCharId).delete();

    const restoredHistory = editHistory.trim();
    await db.characters.update(editingCharId, {
      history: restoredHistory,
      journal: restoredHistory,
      journalLastMessageId: 0,
      journalUpdatedAt: undefined,
    });

    const greetingText = editGreeting.trim() || targetChar.greeting;
    if (greetingText) {
      await db.messages.add({
        characterId: editingCharId,
        role: 'assistant',
        type: 'normal',
        content: greetingText,
        timestamp: Date.now(),
      });
    }
    const updatedChars = await db.characters.orderBy('createdAt').toArray();
    setCharacters(updatedChars);
    if (activeCharId === editingCharId) {
      setJournalDraft(restoredHistory);
      const refreshed = await db.messages
        .where('characterId')
        .equals(editingCharId)
        .sortBy('timestamp');
      setMessages(refreshed);
    }
    setIsCharModalOpen(false);
  };

  const handleDeleteCharacter = async (charId: number) => {
    if (characters.length <= 1) {
      alert('You must keep at least one character profile.');
      return;
    }
    const target = characters.find((c) => c.id === charId);
    if (!confirm(`Delete "${target?.name}" and all their chat history?`)) return;

    await db.messages.where('characterId').equals(charId).delete();
    await db.characters.delete(charId);
    const remaining = await db.characters.orderBy('createdAt').toArray();
    setCharacters(remaining);
    if (activeCharId === charId) {
      setActiveCharId(remaining[0]?.id ?? null);
    }
  };

  // --- Backup Export & Import ---
  const handleExportBackup = async () => {
    setIsMenuOpen(false);
    const allChars = await db.characters.toArray();
    const allMsgs = await db.messages.toArray();
    const allCustomModels = await db.customModels.toArray();
    const payload = {
      app: 'Dark Chat',
      version: 8,
      exportedAt: new Date().toISOString(),
      model,
      summaryModel,
      customInstructions,
      suggestionsEnabled,
      contextWindowSize,
      autoJournalEnabled,
      userPersona,
      customModels: allCustomModels,
      characters: allChars,
      messages: allMsgs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dark-chat-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setIsMenuOpen(false);
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!Array.isArray(data.characters) || !Array.isArray(data.messages)) {
        throw new Error('Invalid backup format: missing characters or messages array.');
      }

      const replaceAll = confirm(
        'Click OK to REPLACE your entire current library with this backup, or Cancel to MERGE it with your existing characters.'
      );

      if (typeof data.customInstructions === 'string') {
        setCustomInstructions(data.customInstructions);
      } else if (typeof data.globalSystemPrompt === 'string') {
        setCustomInstructions(data.globalSystemPrompt);
      }
      if (typeof data.suggestionsEnabled === 'boolean') {
        setSuggestionsEnabled(data.suggestionsEnabled);
      }
      if (typeof data.contextWindowSize === 'number' && data.contextWindowSize >= 0) {
        setContextWindowSize(data.contextWindowSize);
      }
      if (typeof data.autoJournalEnabled === 'boolean') {
        setAutoJournalEnabled(data.autoJournalEnabled);
      }
      if (data.userPersona) {
        setUserPersona({ ...DEFAULT_USER_PERSONA, ...data.userPersona });
      }

      if (replaceAll) {
        await db.messages.clear();
        await db.characters.clear();
        await db.customModels.clear();
      }

      if (Array.isArray(data.customModels)) {
        const existingModels = await db.customModels.toArray();
        const existingSlugs = new Set(existingModels.map((m) => m.slug));
        for (const rawModel of data.customModels) {
          if (typeof rawModel?.slug === 'string' && rawModel.slug.trim()) {
            const cleanSlug = rawModel.slug.trim();
            if (
              !existingSlugs.has(cleanSlug) &&
              !FREE_MODELS.some((fm) => fm.id === cleanSlug)
            ) {
              await db.customModels.add({
                slug: cleanSlug,
                ...(rawModel.label ? { label: String(rawModel.label).trim() } : {}),
                createdAt: rawModel.createdAt || Date.now(),
              });
              existingSlugs.add(cleanSlug);
            }
          }
        }
      }

      let refreshedModels = await db.customModels.orderBy('createdAt').toArray();
      setCustomModels(refreshedModels);

      const ensureModelAvailable = async (candidateSlug: string) => {
        const clean = candidateSlug.trim();
        if (!clean) return;
        const existsInFree = FREE_MODELS.some((m) => m.id === clean);
        const existsInCustom = refreshedModels.some((cm) => cm.slug === clean);
        if (!existsInFree && !existsInCustom) {
          await db.customModels.add({
            slug: clean,
            createdAt: Date.now(),
          });
          refreshedModels = await db.customModels.orderBy('createdAt').toArray();
          setCustomModels(refreshedModels);
        }
      };

      if (data.model) {
        const importedModel = String(data.model).trim();
        await ensureModelAvailable(importedModel);
        if (importedModel) setModel(importedModel);
      }

      if (data.summaryModel) {
        const importedSummaryModel = String(data.summaryModel).trim();
        await ensureModelAvailable(importedSummaryModel);
        if (importedSummaryModel) setSummaryModel(importedSummaryModel);
      }

      const idMap = new Map<number, number>();
      const importedCharMaxNewMsgId = new Map<number, number>();

      for (const rawChar of data.characters) {
        const oldId = rawChar.id;
        const { id: _ignored, ...charWithoutId } = rawChar;
        const charHistory = typeof charWithoutId.history === 'string' ? charWithoutId.history : '';
        const charJournal =
          typeof charWithoutId.journal === 'string' && charWithoutId.journal.trim()
            ? charWithoutId.journal
            : charHistory;
        const newId = await db.characters.add({
          gender: 'Male',
          personality: '',
          appearance: '',
          setting: '',
          ...charWithoutId,
          history: charHistory,
          journal: charJournal,
          journalLastMessageId: 0,
          createdAt: charWithoutId.createdAt || Date.now(),
        });
        if (typeof oldId === 'number') {
          idMap.set(oldId, newId);
        }
      }

      const fallbackCharId = (await db.characters.toCollection().first())?.id;
      for (const rawMsg of data.messages) {
        const { id: _ignored, ...msgWithoutId } = rawMsg;
        const mappedCharId = idMap.get(rawMsg.characterId) ?? fallbackCharId;
        if (mappedCharId !== undefined) {
          const newMsgId = await db.messages.add({
            ...msgWithoutId,
            characterId: mappedCharId,
            type: rawMsg.type || 'normal',
          });
          const prevMax = importedCharMaxNewMsgId.get(mappedCharId) ?? 0;
          if (newMsgId > prevMax) {
            importedCharMaxNewMsgId.set(mappedCharId, newMsgId);
          }
        }
      }

      for (const [, newCharId] of idMap.entries()) {
        const importedChar = await db.characters.get(newCharId);
        const importedJournal = (importedChar?.journal || '').trim();
        const importedHistory = (importedChar?.history || '').trim();
        if (importedJournal && importedJournal !== importedHistory) {
          const maxId = importedCharMaxNewMsgId.get(newCharId) ?? 0;
          await db.characters.update(newCharId, { journalLastMessageId: maxId });
        }
      }

      const refreshedChars = await db.characters.orderBy('createdAt').toArray();
      setCharacters(refreshedChars);
      if (refreshedChars.length > 0) {
        setActiveCharId(refreshedChars[0].id ?? null);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to import JSON backup.');
    }
  };

  const activeWindowCount =
    contextWindowSize === 0 ? messages.length : Math.min(messages.length, contextWindowSize);
  const currentEffectiveJournal = (activeChar?.journal || activeChar?.history || '').trim();

  return (
    <div className="flex flex-col h-dvh bg-[#000000] text-[#f4efe6] font-sans overflow-hidden selection:bg-[#9d0812] selection:text-[#d5b35e]">
      {/* Hidden file input for JSON import */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportBackup}
        className="hidden"
      />

      {/* Top Navigation Bar */}
      <header className="flex items-center justify-between px-3 sm:px-4 py-2.5 bg-[#171717] border-b border-[#63050b]/80 shrink-0 z-20 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#000000] hover:bg-[#63050b]/40 text-[#f4efe6] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 text-xs font-medium shrink-0 transition-colors"
          >
            <span>Characters</span>
            <span className="px-1.5 py-0.2 bg-[#63050b] text-[#d5b35e] rounded text-[10px] font-semibold">
              {characters.length}
            </span>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#d5b35e] shrink-0 hidden sm:inline">
                Dark Chat
              </span>
              <span className="text-[#9d0812] hidden sm:inline">•</span>
              <h1 className="font-semibold text-sm text-white truncate">
                {activeChar?.name || 'Loading...'}
              </h1>
            </div>
          </div>
        </div>

        {/* Right Controls: Journal Quick Button + Hamburger Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openJournalModal}
            disabled={!activeChar}
            title="Open Story Journal"
            className="relative flex items-center gap-1.5 px-2.5 py-1.5 bg-[#000000] hover:bg-[#63050b]/40 disabled:opacity-40 text-[#d5b35e] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 text-xs font-medium transition-colors"
          >
            <span>Journal</span>
            {isUpdatingJournal ? (
              <span className="w-2 h-2 rounded-full bg-[#d5b35e] animate-pulse" />
            ) : currentEffectiveJournal ? (
              <span className="w-1.5 h-1.5 rounded-full bg-[#9d0812] ring-1 ring-[#d5b35e]" />
            ) : null}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              aria-label="Open menu"
              className="relative p-2 bg-[#000000] hover:bg-[#63050b]/40 text-[#d5b35e] rounded-lg border border-[#d5b35e]/35 hover:border-[#d5b35e]/70 transition-colors"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                viewBox="0 0 24 24"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
              {!apiKey.trim() && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#9d0812] rounded-full ring-2 ring-[#171717]" />
              )}
            </button>

            {isMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setIsMenuOpen(false)}
                />
                <div className="absolute right-0 mt-2 w-56 bg-[#171717] border border-[#d5b35e]/35 rounded-xl shadow-2xl py-1.5 z-40 text-sm">
                  <button
                    type="button"
                    onClick={() => activeChar && openEditCharacterModal(activeChar)}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>Character Sheet</span>
                    <span className="text-xs text-[#d5b35e]/80">Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={openJournalModal}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>Story Journal</span>
                    <span className="text-xs text-[#d5b35e]/80">
                      {currentEffectiveJournal ? 'Active' : 'Empty'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsPersonaModalOpen(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>My Persona</span>
                    <span className="text-xs text-[#d5b35e]/80 truncate max-w-[75px]">
                      {userPersona.name}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsModalOpen(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] transition-colors"
                  >
                    Settings
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setModelManagerError('');
                      setIsApiModalOpen(true);
                      setIsMenuOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] flex items-center justify-between transition-colors"
                  >
                    <span>API KEY</span>
                    {!apiKey.trim() && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-[#9d0812]/40 text-[#d5b35e] border border-[#9d0812] rounded">
                        Required
                      </span>
                    )}
                  </button>

                  <div className="my-1 border-t border-[#63050b]/70" />

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] transition-colors"
                  >
                    Import JSON
                  </button>

                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#63050b]/45 text-[#f4efe6] transition-colors"
                  >
                    Export JSON
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Error Banner */}
      {error && (
        <div className="px-4 py-2 bg-[#63050b] border-b border-[#9d0812] text-[#f4efe6] text-xs flex items-center justify-between gap-2 shrink-0">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-[#d5b35e] hover:text-white font-bold px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Chat Transcript */}
      <main className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 bg-[#000000]">
        {messages.map((msg) => {
          const isThought = msg.type === 'thought';
          const isUser = msg.role === 'user';

          if (isThought) {
            return (
              <div key={msg.id} className="flex justify-start">
                <div className="max-w-2xl w-full sm:w-auto px-4 py-3 rounded-2xl rounded-bl-sm bg-[#171717] border border-[#d5b35e]/50 text-[#f4efe6] text-sm leading-relaxed whitespace-pre-wrap shadow-lg">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#d5b35e] mb-1.5">
                    <span>✦ INNER THOUGHTS</span>
                    {activeChar && (
                      <span className="text-[#d5b35e]/70 font-normal">
                        — {activeChar.name}
                      </span>
                    )}
                  </div>
                  <FormattedRoleplayText text={msg.content} isThought />
                </div>
              </div>
            );
          }

          return (
            <div
              key={msg.id}
              className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-2xl px-4 py-3 rounded-2xl whitespace-pre-wrap leading-relaxed text-sm ${
                  isUser
                    ? 'bg-gradient-to-br from-[#9d0812] to-[#63050b] text-white border border-[#d5b35e]/30 rounded-br-sm shadow-md'
                    : 'bg-[#171717] border border-[#63050b]/75 text-[#f4efe6] rounded-bl-sm shadow-md'
                }`}
              >
                <FormattedRoleplayText text={msg.content} isUser={isUser} />
              </div>
            </div>
          );
        })}

        {/* Immediate Loading / Streaming Response Bubble */}
        {(isLoading || streamingReply) && (
          <div className="flex justify-start">
            {streamingType === 'thought' ? (
              <div className="max-w-2xl w-full sm:w-auto px-4 py-3 rounded-2xl rounded-bl-sm bg-[#171717] border border-[#d5b35e]/50 text-[#f4efe6] text-sm leading-relaxed whitespace-pre-wrap shadow-lg">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#d5b35e] mb-1.5">
                  <span>✦ INNER THOUGHTS</span>
                  {activeChar && (
                    <span className="text-[#d5b35e]/70 font-normal">
                      — {activeChar.name}
                    </span>
                  )}
                </div>
                {streamingReply ? (
                  <FormattedRoleplayText text={streamingReply} isThought />
                ) : (
                  <div className="flex items-center gap-2 py-0.5 text-xs text-[#d5b35e]/80 italic">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce" />
                    </span>
                    <span>Peeking into {activeChar?.name || 'character'}&apos;s thoughts...</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-2xl px-4 py-3 rounded-2xl rounded-bl-sm bg-[#171717] border border-[#63050b]/75 text-[#f4efe6] text-sm leading-relaxed whitespace-pre-wrap shadow-md">
                {streamingReply ? (
                  <FormattedRoleplayText text={streamingReply} />
                ) : (
                  <div className="flex items-center gap-2 py-0.5 text-xs text-[#d5b35e]/80 italic">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#d5b35e] animate-bounce" />
                    </span>
                    <span>{activeChar?.name || 'Character'} is responding...</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div ref={bottomRef} />
      </main>

      {/* Suggested Replies Bar (Above Input Box) */}
      {suggestionsEnabled && (isGeneratingSuggestions || suggestions.length > 0) && !isLoading && (
        <div className="px-3 sm:px-4 pt-2 pb-1 bg-[#171717] border-t border-[#63050b]/70 shrink-0">
          {isGeneratingSuggestions ? (
            <div className="flex items-center gap-2 text-xs text-[#d5b35e]/85 py-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-[#d5b35e] animate-pulse" />
              <span>Crafting suggested replies for {userPersona.name}...</span>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              {suggestions.map((suggestion, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => sendMessage(suggestion)}
                  className="flex-1 text-left px-3 py-2 rounded-xl bg-[#000000] hover:bg-[#63050b]/35 border border-[#d5b35e]/30 hover:border-[#d5b35e] text-xs text-[#f4efe6] leading-snug transition-colors line-clamp-3"
                >
                  <FormattedRoleplayText text={suggestion} isUser />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bottom Input Area */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="p-2.5 sm:p-3 bg-[#171717] border-t border-[#63050b]/80 shrink-0"
      >
        {isInnerThoughtCommand && (
          <div className="text-[11px] text-[#d5b35e] mb-1.5 px-1 flex items-center justify-between">
            <span>
              ✦ Inner Thoughts mode — peeking into {activeChar?.name || 'character'}&apos;s mind
            </span>
          </div>
        )}

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={handleQuickInnerThoughts}
            disabled={isLoading || !activeChar}
            title={`Peek into ${activeChar?.name || 'character'}'s inner thoughts (/i)`}
            className="px-3 py-2.5 bg-[#000000] hover:bg-[#63050b]/45 disabled:opacity-40 text-[#d5b35e] border border-[#d5b35e]/40 hover:border-[#d5b35e] rounded-xl text-xs font-semibold shrink-0 transition-colors"
          >
            ✦ /i
          </button>

          <textarea
            rows={2}
            value={input}
            data-gramm="false"
            data-enable-grammarly="false"
            onChange={(e) => {
              const val = e.target.value;
              setInput(val);
              if (val.trim().length > 0 && (suggestions.length > 0 || isGeneratingSuggestions)) {
                suggestionAbortRef.current?.abort();
                setSuggestions([]);
                setIsGeneratingSuggestions(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder={`Reply as ${userPersona.name}... (or tap ✦ /i for thoughts)`}
            className={`flex-1 px-3 py-2 bg-[#000000] border rounded-xl text-base sm:text-sm focus:outline-none resize-none transition-colors ${
              isInnerThoughtCommand
                ? 'border-[#d5b35e] text-[#f5e7be]'
                : 'border-[#63050b] focus:border-[#d5b35e] text-[#f4efe6]'
            }`}
          />

          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className={`px-4 sm:px-5 py-2.5 disabled:opacity-40 text-white font-semibold rounded-xl text-sm shrink-0 transition-colors border ${
              isInnerThoughtCommand
                ? 'bg-[#63050b] hover:bg-[#9d0812] border-[#d5b35e]/60 text-[#d5b35e]'
                : 'bg-[#9d0812] hover:bg-[#63050b] border-[#d5b35e]/35'
            }`}
          >
            {isLoading ? '...' : isInnerThoughtCommand ? 'Peek' : 'Send'}
          </button>
        </div>
      </form>

      {/* Slide-Over Character Drawer */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#000000]/80 backdrop-blur-xs"
            onClick={() => setIsDrawerOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-[#171717] border-r border-[#d5b35e]/35 h-full flex flex-col z-10 shadow-2xl">
            <div className="p-4 border-b border-[#63050b]/80 flex items-center justify-between">
              <h2 className="font-semibold text-sm text-[#d5b35e] uppercase tracking-wider">
                Characters
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openNewCharacterModal}
                  className="px-2.5 py-1 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 text-xs font-medium rounded-lg transition-colors"
                >
                  + New
                </button>
                <button
                  type="button"
                  onClick={() => setIsDrawerOpen(false)}
                  className="p-1 text-[#d5b35e]/75 hover:text-white"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
              {characters.map((char) => {
                const isSelected = char.id === activeCharId;
                return (
                  <div
                    key={char.id}
                    className={`group flex items-center justify-between p-3 rounded-xl border transition-colors ${
                      isSelected
                        ? 'bg-[#63050b]/45 border-[#d5b35e]/70 text-white'
                        : 'bg-[#000000]/75 border-[#63050b]/50 hover:border-[#d5b35e]/40 text-[#f4efe6]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (char.id !== undefined) setActiveCharId(char.id);
                        setIsDrawerOpen(false);
                      }}
                      className="flex-1 text-left min-w-0 pr-2"
                    >
                      <div className="font-medium text-sm truncate text-white">{char.name}</div>
                      <div className="text-xs text-[#d5b35e]/75 truncate mt-0.5">
                        {char.gender} • {char.personality}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditCharacterModal(char)}
                        title="Edit character sheet"
                        className="p-1.5 text-[#d5b35e]/80 hover:text-white rounded-lg hover:bg-[#63050b]/60 text-xs"
                      >
                        ✎
                      </button>
                      {characters.length > 1 && char.id !== undefined && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCharacter(char.id!)}
                          title="Delete character"
                          className="p-1.5 text-[#f4efe6]/50 hover:text-[#d5b35e] rounded-lg hover:bg-[#63050b]/60 text-xs"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      )}

      {/* Full-Screen Story Journal Modal */}
      {isJournalModalOpen && activeChar && (
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <div className="min-w-0">
              <h2 className="font-semibold text-base text-[#d5b35e] truncate">
                Story Journal — {activeChar.name}
              </h2>
              <p className="text-[11px] text-[#f4efe6]/70 truncate">
                Summary model: <span className="text-[#d5b35e]">{summaryModel}</span> • Window:{' '}
                {activeWindowCount} of {messages.length} msgs
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsJournalModalOpen(false)}
              className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg shrink-0"
            >
              Close
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto">
            <div className="p-3.5 bg-[#171717] border border-[#63050b]/75 rounded-xl text-xs text-[#f4efe6]/80 leading-relaxed space-y-1.5">
              <p>
                This narrative chronicle starts with{' '}
                <span className="text-[#d5b35e] font-medium">{activeChar.name}&apos;s History</span>{' '}
                and captures key facts, promises, locations, and turning points as your story
                unfolds. It is injected into every prompt so older messages do not need to be resent
                in full.
              </p>
              <p className="text-[11px] text-[#f4efe6]/60">
                Using summary model:{' '}
                <span className="font-mono text-[#d5b35e]">
                  {getModelDisplayName(summaryModel, customModels)}
                </span>{' '}
                (changeable in API &amp; Models or Settings).
              </p>
            </div>

            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isUpdatingJournal || !apiKey.trim()}
                onClick={() =>
                  generateOrUpdateJournal(activeChar, messages, { forceFull: false })
                }
                className="px-3.5 py-2 bg-[#9d0812] hover:bg-[#63050b] disabled:opacity-40 text-white border border-[#d5b35e]/35 font-medium rounded-xl text-xs transition-colors"
              >
                {isUpdatingJournal ? 'Updating...' : 'Update from New Events'}
              </button>

              <button
                type="button"
                disabled={isUpdatingJournal || !apiKey.trim() || messages.length === 0}
                onClick={() => {
                  if (
                    confirm(
                      'Rebuild the entire Story Journal from scratch using the character history and all messages in this chat?'
                    )
                  ) {
                    generateOrUpdateJournal(activeChar, messages, { forceFull: true });
                  }
                }}
                className="px-3.5 py-2 bg-[#171717] hover:bg-[#63050b]/40 disabled:opacity-40 text-[#d5b35e] border border-[#d5b35e]/35 rounded-xl text-xs font-medium transition-colors"
              >
                Rebuild Full Chronicle
              </button>

              <button
                type="button"
                onClick={() => {
                  if (isEditingJournal) {
                    setJournalDraft(currentEffectiveJournal);
                    setIsEditingJournal(false);
                  } else {
                    setJournalDraft(currentEffectiveJournal);
                    setIsEditingJournal(true);
                  }
                }}
                className="px-3.5 py-2 bg-[#171717] hover:bg-[#63050b]/40 text-[#f4efe6] border border-[#63050b] rounded-xl text-xs font-medium transition-colors ml-auto"
              >
                {isEditingJournal ? 'Cancel Edit' : 'Edit Manually'}
              </button>
            </div>

            {journalStatus && (
              <div className="px-3 py-2 bg-[#171717] border border-[#d5b35e]/40 rounded-xl text-xs text-[#d5b35e]">
                {journalStatus}
              </div>
            )}

            {/* Narrative Display or Editor */}
            {isEditingJournal ? (
              <div className="space-y-3">
                <textarea
                  rows={14}
                  value={journalDraft}
                  onChange={(e) => setJournalDraft(e.target.value)}
                  placeholder="Write or refine the narrative paragraphs of your story so far..."
                  className="w-full px-3.5 py-3 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-2xl text-base sm:text-sm text-[#f4efe6] leading-relaxed focus:outline-none"
                />
                <div className="flex gap-2 pb-6">
                  <button
                    type="button"
                    onClick={handleSaveManualJournal}
                    className="flex-1 py-3 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm"
                  >
                    Save Journal
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-5 bg-[#171717] border border-[#63050b]/75 rounded-2xl min-h-[240px]">
                {currentEffectiveJournal ? (
                  <div className="space-y-4 text-sm text-[#f4efe6] leading-relaxed">
                    {currentEffectiveJournal
                      .split(/\n\s*\n/)
                      .map((para) => para.trim())
                      .filter(Boolean)
                      .map((paragraph, idx) => (
                        <p key={idx} className="whitespace-pre-wrap">
                          {paragraph}
                        </p>
                      ))}
                  </div>
                ) : (
                  <div className="h-48 flex flex-col items-center justify-center text-center px-4">
                    <p className="text-sm text-[#d5b35e] font-medium">No journal recorded yet</p>
                    <p className="text-xs text-[#f4efe6]/65 mt-1 max-w-sm">
                      Add backstory in the character&apos;s <span className="text-[#d5b35e]">History</span>{' '}
                      field, or let key events summarize here automatically as your story unfolds.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Full-Screen Character Sheet Modal (Create & Edit) */}
      {isCharModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-base text-[#d5b35e]">
              {isCreatingNewChar ? 'Create New Character' : 'Character Sheet'}
            </h2>
            <button
              type="button"
              onClick={() => setIsCharModalOpen(false)}
              className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg"
            >
              {isCreatingNewChar ? 'Cancel' : 'Close'}
            </button>
          </div>

          <form
            onSubmit={handleSaveCharacter}
            className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto"
          >
            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Character's name..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Gender</label>
              <div className="grid grid-cols-2 gap-2">
                {(['Male', 'Female'] as Gender[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setEditGender(g)}
                    className={`py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                      editGender === g
                        ? 'bg-[#9d0812] border-[#d5b35e] text-white'
                        : 'bg-[#171717] border-[#63050b] text-[#f4efe6]/70 hover:text-[#d5b35e]'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Personality</label>
              <textarea
                rows={3}
                value={editPersonality}
                onChange={(e) => setEditPersonality(e.target.value)}
                placeholder="Traits, demeanor, flaws, speech style..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Appearance</label>
              <textarea
                rows={3}
                value={editAppearance}
                onChange={(e) => setEditAppearance(e.target.value)}
                placeholder="Build, hair, eyes, clothing, notable details..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Setting</label>
              <textarea
                rows={2}
                value={editSetting}
                onChange={(e) => setEditSetting(e.target.value)}
                placeholder="Where and when the story takes place..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-[#d5b35e]">History</label>
                <span className="text-[11px] text-[#f4efe6]/55">
                  Seeds the first entry of the Story Journal
                </span>
              </div>
              <textarea
                rows={3}
                value={editHistory}
                onChange={(e) => setEditHistory(e.target.value)}
                placeholder="Backstory, past events, and established facts before the chat begins..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">
                Opening Greeting
              </label>
              <textarea
                rows={4}
                value={editGreeting}
                onChange={(e) => setEditGreeting(e.target.value)}
                placeholder="First message when starting or resetting the chat (use *asterisks* for actions and &quot;quotes&quot; for dialogue)..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div className="pt-2 pb-6 flex flex-col sm:flex-row gap-3">
              <button
                type="submit"
                className="flex-1 py-3 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm transition-colors"
              >
                {isCreatingNewChar ? 'Save & Start Chat' : 'Save & Return to Chat'}
              </button>
              {!isCreatingNewChar && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  className="py-3 px-4 bg-[#171717] hover:bg-[#63050b]/60 text-[#d5b35e] border border-[#63050b] rounded-xl text-sm font-medium transition-colors"
                >
                  Reset Chat &amp; Journal
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Full-Screen My Persona Modal */}
      {isPersonaModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-base text-[#d5b35e]">My Persona</h2>
            <button
              type="button"
              onClick={() => setIsPersonaModalOpen(false)}
              className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg"
            >
              Done
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 max-w-2xl w-full mx-auto">
            <p className="text-xs text-[#f4efe6]/75">
              Your persona is shared with every character so they react to who you are and how you
              look.
            </p>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Your Name</label>
              <input
                type="text"
                value={userPersona.name}
                onChange={(e) => setUserPersona({ ...userPersona, name: e.target.value })}
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Gender</label>
              <div className="grid grid-cols-2 gap-2">
                {(['Female', 'Male'] as Gender[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setUserPersona({ ...userPersona, gender: g })}
                    className={`py-2.5 rounded-xl text-sm font-medium border transition-colors ${
                      userPersona.gender === g
                        ? 'bg-[#9d0812] border-[#d5b35e] text-white'
                        : 'bg-[#171717] border-[#63050b] text-[#f4efe6]/70 hover:text-[#d5b35e]'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Personality</label>
              <textarea
                rows={3}
                value={userPersona.personality}
                onChange={(e) => setUserPersona({ ...userPersona, personality: e.target.value })}
                placeholder="How you act, speak, and carry yourself..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#d5b35e] mb-1">Appearance</label>
              <textarea
                rows={3}
                value={userPersona.appearance}
                onChange={(e) => setUserPersona({ ...userPersona, appearance: e.target.value })}
                placeholder="Your physical features, style, and outfit..."
                className="w-full px-3 py-2.5 bg-[#171717] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
            </div>

            <div className="pt-2 pb-6">
              <button
                type="button"
                onClick={() => setIsPersonaModalOpen(false)}
                className="w-full py-3 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm transition-colors"
              >
                Save Persona
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Settings Modal */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#000000] flex flex-col">
          <div className="px-4 py-3 bg-[#171717] border-b border-[#63050b]/80 flex items-center justify-between shrink-0">
            <h2 className="font-semibold text-base text-[#d5b35e]">Settings</h2>
            <button
              type="button"
              onClick={() => setIsSettingsModalOpen(false)}
              className="px-3 py-1.5 text-xs bg-[#000000] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 rounded-lg"
            >
              Done
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5 max-w-2xl w-full mx-auto">
            {/* Summary / Journal Model Selector Card */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">Journal Summary Model</h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
                  Choose which model builds and updates the Story Journal. Use a fast free model
                  here while keeping your uncensored or paid model for main chat turns.
                </p>
              </div>
              <select
                value={summaryModel}
                onChange={(e) => setSummaryModel(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              >
                <optgroup label="Built-in Free Models">
                  {FREE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
                {customModels.length > 0 && (
                  <optgroup label="My Custom Models">
                    {customModels.map((cm) => (
                      <option key={cm.id ?? cm.slug} value={cm.slug}>
                        {cm.label ? `${cm.label} (${cm.slug})` : cm.slug}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            {/* Sliding Context Window Card */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">
                  Context Window (Payload Control)
                </h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
                  Send only the Story Journal plus the most recent messages on each turn to keep
                  API payloads fast and lightweight.
                </p>
              </div>
              <select
                value={contextWindowSize}
                onChange={(e) => setContextWindowSize(Number(e.target.value))}
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              >
                {WINDOW_SIZE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Auto-Journal Toggle Card */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">Auto-Update Story Journal</h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
                  Automatically fold older messages into the character&apos;s Story Journal every{' '}
                  {JOURNAL_BATCH_THRESHOLD} turns outside the active window.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoJournalEnabled}
                onClick={() => setAutoJournalEnabled((prev) => !prev)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ease-in-out focus:outline-none ${
                  autoJournalEnabled
                    ? 'bg-[#9d0812] border-[#d5b35e]/70'
                    : 'bg-[#000000] border-[#63050b]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                    autoJournalEnabled
                      ? 'translate-x-5 bg-[#d5b35e]'
                      : 'translate-x-0 bg-[#f4efe6]/70'
                  }`}
                />
              </button>
            </div>

            {/* Suggested Replies Toggle Card */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#d5b35e]">Suggested Replies</h3>
                <p className="text-xs text-[#f4efe6]/75 mt-1">
                  Generate 2 persona-tailored reply options above the input box after each AI
                  response.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={suggestionsEnabled}
                onClick={() => setSuggestionsEnabled((prev) => !prev)}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 ease-in-out focus:outline-none ${
                  suggestionsEnabled
                    ? 'bg-[#9d0812] border-[#d5b35e]/70'
                    : 'bg-[#000000] border-[#63050b]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-6 w-6 transform rounded-full shadow-md transition duration-200 ease-in-out ${
                    suggestionsEnabled
                      ? 'translate-x-5 bg-[#d5b35e]'
                      : 'translate-x-0 bg-[#f4efe6]/70'
                  }`}
                />
              </button>
            </div>

            {/* User-Editable Custom Story & Tone Instructions */}
            <div className="p-4 bg-[#171717] border border-[#63050b]/75 rounded-2xl space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#d5b35e]">
                  Custom Instructions (Tone &amp; Style)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setCustomInstructions(MODEL_PROMPTS.DEFAULT_CUSTOM_INSTRUCTIONS)
                  }
                  className="text-xs text-[#d5b35e]/80 hover:text-[#d5b35e]"
                >
                  Restore Default
                </button>
              </div>
              <p className="text-[11px] text-[#f4efe6]/70">
                Customize pacing, romantic or darker themes, prose style, and scene preferences.
              </p>
              <textarea
                rows={6}
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="Add custom tone, romantic/dark theme preferences, or stylistic instructions..."
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl font-mono text-xs text-[#f4efe6] leading-relaxed focus:outline-none"
              />
            </div>

            <div className="pb-6">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="w-full py-3 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm transition-colors"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* API KEY & Custom Model Manager Modal */}
      {isApiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#000000]/80 backdrop-blur-xs"
            onClick={() => setIsApiModalOpen(false)}
          />
          <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[#171717] border border-[#d5b35e]/40 rounded-2xl p-5 space-y-4 z-10 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-base text-[#d5b35e]">OpenRouter API & Models</h2>
              <button
                type="button"
                onClick={() => setIsApiModalOpen(false)}
                className="text-[#d5b35e]/75 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            {/* OpenRouter API Key */}
            <div>
              <label className="block text-xs text-[#d5b35e] mb-1">OpenRouter API Key</label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-or-v1-..."
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />
              <p className="text-[11px] text-[#f4efe6]/60 mt-1">
                Stored locally in your browser only. Never sent to any third-party server.
              </p>
            </div>

            {/* Main Chat Model Selector */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs text-[#d5b35e]">Main Chat AI Model</label>
                {selectedCustomModel && (
                  <button
                    type="button"
                    onClick={() => handleRemoveCustomModel(selectedCustomModel)}
                    className="text-[11px] text-[#d5b35e] hover:text-white font-medium"
                  >
                    Remove Custom
                  </button>
                )}
              </div>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              >
                <optgroup label="Built-in Free Models">
                  {FREE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
                {customModels.length > 0 && (
                  <optgroup label="My Custom Models">
                    {customModels.map((cm) => (
                      <option key={cm.id ?? cm.slug} value={cm.slug}>
                        {cm.label ? `${cm.label} (${cm.slug})` : cm.slug}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            {/* Separate Summary / Journal Model Selector */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs text-[#d5b35e]">
                  Journal / Summary Model
                </label>
                {selectedCustomSummaryModel && (
                  <button
                    type="button"
                    onClick={() => handleRemoveCustomModel(selectedCustomSummaryModel)}
                    className="text-[11px] text-[#d5b35e] hover:text-white font-medium"
                  >
                    Remove Custom
                  </button>
                )}
              </div>
              <select
                value={summaryModel}
                onChange={(e) => setSummaryModel(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              >
                <optgroup label="Built-in Free Models">
                  {FREE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
                {customModels.length > 0 && (
                  <optgroup label="My Custom Models">
                    {customModels.map((cm) => (
                      <option key={cm.id ?? cm.slug} value={cm.slug}>
                        {cm.label ? `${cm.label} (${cm.slug})` : cm.slug}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <p className="text-[11px] text-[#f4efe6]/60 mt-1">
                Used for Story Journal updates and rebuilds; defaults to a free model.
              </p>
            </div>

            {/* Add Custom Model Section */}
            <div className="pt-3 border-t border-[#63050b]/75 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#d5b35e]">Add Custom Model</span>
                <span className="text-[10px] text-[#f4efe6]/60">Saved in Dexie</span>
              </div>

              <input
                type="text"
                value={newModelSlug}
                onChange={(e) => setNewModelSlug(e.target.value)}
                placeholder="Model slug (e.g. openrouter/auto or @preset/my-preset)"
                className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />

              <input
                type="text"
                value={newModelLabel}
                onChange={(e) => setNewModelLabel(e.target.value)}
                placeholder="Optional display label..."
                className="w-full px-3 py-2 bg-[#000000] border border-[#63050b] focus:border-[#d5b35e] rounded-xl text-base sm:text-sm text-white focus:outline-none"
              />

              {modelManagerError && (
                <p className="text-xs text-[#d5b35e] bg-[#63050b]/50 border border-[#9d0812] rounded-lg px-2.5 py-1.5">
                  {modelManagerError}
                </p>
              )}

              <button
                type="button"
                onClick={() => handleAddCustomModel()}
                className="w-full py-2 bg-[#171717] hover:bg-[#63050b]/45 text-[#d5b35e] border border-[#d5b35e]/35 hover:border-[#d5b35e] font-medium rounded-xl text-xs transition-colors"
              >
                + Save &amp; Select Model
              </button>
            </div>

            {/* Saved Custom Models List */}
            {customModels.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[#d5b35e]/80">
                  Saved Custom Models ({customModels.length})
                </div>
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {customModels.map((cm) => {
                    const isSelectedMain = model === cm.slug;
                    const isSelectedSummary = summaryModel === cm.slug;
                    return (
                      <div
                        key={cm.id ?? cm.slug}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#000000] border border-[#63050b]/60 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => setModel(cm.slug)}
                          className="flex-1 text-left min-w-0"
                        >
                          <div className="font-medium text-white truncate">
                            {cm.label || cm.slug}
                          </div>
                          <div className="text-[11px] text-[#d5b35e]/70 font-mono truncate">
                            {cm.slug}
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSelectedMain && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#9d0812] text-white font-medium">
                              Chat
                            </span>
                          )}
                          {isSelectedSummary && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#63050b] text-[#d5b35e] border border-[#d5b35e]/40 font-medium">
                              Summary
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomModel(cm)}
                            title="Delete custom model"
                            className="p-1 text-[#f4efe6]/50 hover:text-[#d5b35e]"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-[#f4efe6]/60 pt-1">
              <span>
                Storage persistence:{' '}
                {isPersisted === null ? 'Checking...' : isPersisted ? 'Protected' : 'Best-effort'}
              </span>
              <span>Dexie IndexedDB</span>
            </div>

            <button
              type="button"
              onClick={() => setIsApiModalOpen(false)}
              className="w-full py-2.5 bg-[#9d0812] hover:bg-[#63050b] text-white border border-[#d5b35e]/35 font-semibold rounded-xl text-sm transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}