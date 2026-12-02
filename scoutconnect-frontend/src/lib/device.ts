// src/lib/device.ts
// A stable, anonymous id for this phone, sent with every sync so the server's sync log can tell devices apart
// (for example when two phones edit the same athlete offline). It holds no personal data.
import * as SecureStore from 'expo-secure-store';

const KEY = 'deviceId';
let cached: string | null = null;

export async function getDeviceId(): Promise<string | null> {
  if (cached) return cached;
  try {
    let id = await SecureStore.getItemAsync(KEY);
    if (!id) {
      id = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      await SecureStore.setItemAsync(KEY, id);
    }
    cached = id;
    return id;
  } catch {
    return null; // syncing must never fail because the id could not be stored
  }
}
