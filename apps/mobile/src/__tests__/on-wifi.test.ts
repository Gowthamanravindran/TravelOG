// Plan 108: a build without expo-network's native part answers "not on Wi-Fi" without loading
// expo-network at all (loading it there reports a red error on every sync).
const mockLoaded = jest.fn();

jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireOptionalNativeModule: jest.fn(() => null),
}));
jest.mock('expo-network', () => {
  mockLoaded();
  throw new Error("Cannot find native module 'ExpoNetwork'");
});
jest.mock('@/auth/supabase', () => ({ authClient: jest.fn() }));

import { onWifi } from '@/data/files';

describe('onWifi', () => {
  it("doesn't load expo-network when the build lacks it", async () => {
    await expect(onWifi()).resolves.toBe(false);
    expect(mockLoaded).not.toHaveBeenCalled();
  });
});
