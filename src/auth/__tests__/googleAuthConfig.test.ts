import fs from 'node:fs';
import path from 'node:path';
import { isGoogleAuthConfiguredFromEnv } from '@/auth/googleAuthConfig';

describe('auth/googleAuthConfig', () => {
  it('returns false when all Google client IDs are absent', () => {
    expect(isGoogleAuthConfiguredFromEnv({})).toBe(false);
  });

  it('treats web client ID as configured', () => {
    expect(
      isGoogleAuthConfiguredFromEnv({
        EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'web-client-id.apps.googleusercontent.com',
      })
    ).toBe(true);
  });

  it('treats iOS client ID as configured', () => {
    expect(
      isGoogleAuthConfiguredFromEnv({
        EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: 'ios-client-id.apps.googleusercontent.com',
      })
    ).toBe(true);
  });

  it('treats Android client ID as configured', () => {
    expect(
      isGoogleAuthConfiguredFromEnv({
        EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: 'android-client-id.apps.googleusercontent.com',
      })
    ).toBe(true);
  });

  it('ignores blank client IDs', () => {
    expect(
      isGoogleAuthConfiguredFromEnv({
        EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: '  ',
        EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: '',
      })
    ).toBe(false);
  });
});

it('names every client ID in full, because Expo only fills in full names for release builds', () => {
  const source = fs.readFileSync(path.join(__dirname, '../googleAuthConfig.ts'), 'utf8');
  for (const platform of ['WEB', 'IOS', 'ANDROID']) {
    expect(source).toContain(`: process.env.EXPO_PUBLIC_GOOGLE_${platform}_CLIENT_ID`);
  }
});
