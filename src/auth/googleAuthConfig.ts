/**
 * Expo fills in EXPO_PUBLIC_ values at build time only where the full name is written out.
 * Looking them up by a computed key works in development but is undefined in release builds.
 */
const clientIdsFromBuild = (): Record<string, string | undefined> => ({
  EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID,
});

const GOOGLE_CLIENT_ID_ENV_KEYS = Object.keys(clientIdsFromBuild());

export function isGoogleAuthConfiguredFromEnv(
  source: Record<string, string | undefined> = clientIdsFromBuild()
): boolean {
  return GOOGLE_CLIENT_ID_ENV_KEYS.some((key) => Boolean((source[key] ?? '').trim()));
}
