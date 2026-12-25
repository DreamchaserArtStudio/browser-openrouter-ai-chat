import { expect, test } from '@playwright/test';

test('mobile viewport (390x844) renders under /dark-chat/ with zero horizontal overflow', async ({
  page,
}) => {
  await page.route('https://openrouter.ai/**', async (route) => {
    await route.abort();
  });

  await page.goto('./');
  await page.waitForSelector('header');

  // Seed a long unbroken message + persona directly in IndexedDB to verify real bubble overflow clipping
  await page.evaluate(async () => {
    localStorage.setItem('dc_defaults_seeded', 'true');
    const openReq = indexedDB.open('DarkChatDatabase');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      openReq.onsuccess = () => resolve(openReq.result);
      openReq.onerror = () => reject(openReq.error);
    });

    const tx = db.transaction(['personas', 'characters', 'messages'], 'readwrite');
    const personaId = await new Promise<number>((resolve) => {
      const req = tx.objectStore('personas').add({
        name: 'Clara',
        gender: 'Female',
        personality: 'Bold',
        appearance: 'Coat',
        isDefault: true,
        createdAt: 1000,
      });
      req.onsuccess = () => resolve(Number(req.result));
    });
    const charId = await new Promise<number>((resolve) => {
      const req = tx.objectStore('characters').add({
        name: 'VesperWithAVeryLongCharacterNameForMobileTesting',
        gender: 'Male',
        personality: 'Brooding',
        appearance: 'Tall',
        setting: 'Harbor',
        greeting: 'Welcome.',
        chatStyle: 'dark',
        personaId,
        createdAt: 1000,
      });
      req.onsuccess = () => resolve(Number(req.result));
    });
    tx.objectStore('messages').add({
      characterId: charId,
      role: 'assistant',
      type: 'normal',
      content: `LongToken_${'x'.repeat(180)} end of line.`,
      model: 'nvidia/nemotron-3.5-super-vl:free',
      timestamp: 1200,
    });
    localStorage.setItem('dc_active_char_id', String(charId));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });

  await page.reload();
  await page.waitForSelector('.dc-bubble-assistant');

  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
});
