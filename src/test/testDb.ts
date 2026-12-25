import Dexie, { type Table } from 'dexie';
import type {
  CharacterProfile,
  ChatMessage,
  CustomModel,
  SavedStory,
  UserPersona,
} from '../types/chat';

export class TestDarkChatDatabase extends Dexie {
  characters!: Table<CharacterProfile>;
  messages!: Table<ChatMessage>;
  customModels!: Table<CustomModel>;
  personas!: Table<UserPersona>;
  stories!: Table<SavedStory>;

  constructor() {
    super('DarkChatDatabase');
    this.version(12).stores({
      characters: '++id, name, createdAt',
      messages: '++id, characterId, role, type, timestamp',
      customModels: '++id, &slug, createdAt',
      personas: '++id, name, isDefault, createdAt',
      stories: '++id, chatId, characterSlug, updatedAt',
    });
  }
}

export async function resetDarkChatDb(): Promise<void> {
  const db = new TestDarkChatDatabase();
  await db.open();
  await Promise.all([
    db.characters.clear(),
    db.messages.clear(),
    db.customModels.clear(),
    db.personas.clear(),
    db.stories.clear(),
  ]);
  db.close();
}

export async function withTestDb<T>(fn: (db: TestDarkChatDatabase) => Promise<T>): Promise<T> {
  const db = new TestDarkChatDatabase();
  await db.open();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}
