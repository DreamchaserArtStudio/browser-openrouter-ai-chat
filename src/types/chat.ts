export type Gender = 'Male' | 'Female';
export type ChatStyleId = 'casual' | 'romance' | 'story' | 'dark';
export type BuiltinSettingPresetId =
  | 'contemporary'
  | 'paranormal'
  | 'fantasy'
  | 'sci-fi'
  | 'victorian'
  | 'cyberpunk'
  | 'post-apo';

export interface SettingPreset {
  id: string;
  name: string;
  description: string;
  isCustom?: boolean;
}

export interface StyleConfig {
  model: string;
  prompt: string;
}

export type StyleConfigs = Record<ChatStyleId, StyleConfig>;

export interface PromptContentPart {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
}

export type ChatApiContent = string | PromptContentPart[];

export interface OpenRouterChoiceMessage {
  content?: string | null;
  reasoning?: string | null;
  delta?: {
    content?: string | null;
  };
}

export interface OpenRouterChoice {
  message?: OpenRouterChoiceMessage;
  delta?: {
    content?: string | null;
  };
  finish_reason?: string | null;
}

export interface OpenRouterErrorPayload {
  message?: string;
}

export interface OpenRouterChatCompletionResponse {
  choices?: OpenRouterChoice[];
  error?: OpenRouterErrorPayload;
}

export type JournalSyncStatus = 'ok' | 'pending' | 'failed' | 'stale';

export interface CharacterProfile {
  id?: number;
  name: string;
  gender: Gender;
  personality: string;
  appearance: string;
  setting: string;
  settingPresetId?: string;
  history?: string;
  memories?: [string, string, string];
  greeting: string;
  chatStyle?: ChatStyleId;
  personaId?: number;
  journal?: string;
  journalLastMessageId?: number;
  journalUpdatedAt?: number;
  journalStatus?: JournalSyncStatus;
  lastJournalError?: string;
  createdAt: number;
}

export interface UserPersona {
  id?: number;
  name: string;
  gender: Gender;
  personality: string;
  appearance: string;
  background?: string;
  isDefault: boolean;
  createdAt: number;
}

export interface ChatMessage {
  id?: number;
  characterId: number;
  role: 'user' | 'assistant';
  type?: 'normal' | 'thought' | 'event';
  isHistory?: boolean;
  content: string;
  model?: string;
  timestamp: number;
}

export interface CustomModel {
  id?: number;
  slug: string;
  label?: string;
  createdAt: number;
}

export interface SavedStory {
  id?: number;
  chatId: number;
  characterSlug: string;
  title: string;
  characterName: string;
  storyText: string;
  summary: string;
  lastMessageCount: number;
  isEdited: boolean;
  updatedAt: number;
}

export type FailedTurnState =
  | {
      kind: 'normal';
      characterId: number;
      userMessageId: number;
      messageIndex: number;
    }
  | {
      kind: 'thought';
      characterId: number;
      rawCommand: string;
      thoughtFocus: string;
    }
  | {
      kind: 'event';
      characterId: number;
      rawCommand: string;
      eventFocus: string;
    };

export type ExportPayloadType = 'full-backup' | 'characters-with-chats' | 'characters-setup-only';
export type ExportImportTab = 'export' | 'import';
export type ImportMode = 'full-backup' | 'characters-with-chats' | 'characters-setup-only';

export interface ParsedImportPreview {
  fileName: string;
  exportType: ExportPayloadType;
  isLegacy: boolean;
  exportedAt?: string;
  rawData: Record<string, any>;
  characters: any[];
  messages: any[];
  personas: any[];
  customSettingPresets: SettingPreset[];
  customModelsCount: number;
  storiesCount: number;
  messageCountsByCharIndex: number[];
}

export const FREE_MODELS = [
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    name: 'NVIDIA Nemotron 3.5 Super VL (Free)',
  },
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free Auto-Router (Free)',
  },
];

export const CHAT_STYLE_IDS: ChatStyleId[] = ['casual', 'romance', 'story', 'dark'];
export const DEFAULT_CHAT_STYLE: ChatStyleId = 'romance';
export const DEFAULT_SETTING_PRESET_ID: BuiltinSettingPresetId = 'contemporary';

export const FIELD_LIMITS = {
  personaName: 60,
  personaAppearance: 500,
  personaPersonality: 500,
  personaBackground: 800,
  characterName: 60,
  characterAppearance: 600,
  characterPersonality: 600,
  characterHistory: 1200,
  settingPresetName: 50,
  settingDescription: 800,
  characterGreeting: 2000,
  persistentMemory: 250,
  chatStylePrompt: 1200,
  storyJournal: 2000,
} as const;

export const CHAT_STYLE_PRESETS = {
  casual: {
    id: 'casual',
    label: 'Casual',
    defaultPrompt: `Tone & Style Preferences:
- Keep the roleplay relaxed, witty, and conversational with natural everyday banter and light pacing.
- Focus on easy chemistry, snappy dialogue, and grounded, engaging character interactions.`,
  },
  romance: {
    id: 'romance',
    label: 'Romance',
    defaultPrompt: `Tone & Style Preferences:
- Favor emotionally rich, slow-burn chemistry, tender intimacy, and heightened romantic tension.
- Highlight lingering glances, subtle vulnerability, and expressive sensory warmth while driving the scene forward naturally.`,
  },
  story: {
    id: 'story',
    label: 'Story',
    defaultPrompt: `Tone & Style Preferences:
- Emphasize plot-driven, cinematic worldbuilding, vivid sensory description, and dramatic narrative momentum.
- Balance dialogue with atmospheric scene-setting, unfolding intrigue, and meaningful character stakes.`,
  },
  dark: {
    id: 'dark',
    label: 'Dark',
    defaultPrompt: `Tone & Style Preferences:
- Lean into intense, atmospheric dark-romance and morally complex dynamics, psychological tension, and raw emotional depth.
- Embrace brooding suspense, sharp power interplay, and evocative sensory details while driving the scene forward naturally.`,
  },
} satisfies Record<ChatStyleId, { id: ChatStyleId; label: string; defaultPrompt: string }>;

export const BUILTIN_SETTING_PRESETS: SettingPreset[] = [
  {
    id: 'contemporary',
    name: 'Contemporary',
    description:
      'Modern-day realistic urban and suburban world with grounded technology, contemporary institutions, and everyday social dynamics.',
  },
  {
    id: 'paranormal',
    name: 'Paranormal',
    description:
      'Modern world shadowed by hidden supernatural beings, secret occult mysteries, arcane undercurrents, and nocturnal danger.',
  },
  {
    id: 'fantasy',
    name: 'Fantasy',
    description:
      'Pre-industrial realm of living magic, ancient kingdoms, mythical creatures, and blade-and-sorcery intrigue.',
  },
  {
    id: 'sci-fi',
    name: 'Sci-Fi',
    description:
      'Far-future interstellar civilization of advanced starships, alien worlds, synthetic intelligence, and high-tech frontier politics.',
  },
  {
    id: 'victorian',
    name: 'Victorian',
    description:
      '19th-century gaslit streets, rigid aristocratic etiquette, foggy cobblestone alleys, and gothic intrigue.',
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk',
    description:
      'Rain-slicked neon megacities ruled by megacorporations, black-market cybernetic augmentation, and street-level survival.',
  },
  {
    id: 'post-apo',
    name: 'Post-Apocalyptic',
    description:
      "Ruined wasteland after civilization's collapse, defined by scarce resources, fortified settlements, and hard-won trust.",
  },
];
