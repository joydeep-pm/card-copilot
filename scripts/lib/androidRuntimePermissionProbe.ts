import { spawnSync } from 'node:child_process';

export const ANDROID_RUNTIME_PERMISSIONS = {
  voiceRecordAudio: 'android.permission.RECORD_AUDIO',
  locationFine: 'android.permission.ACCESS_FINE_LOCATION',
  locationCoarse: 'android.permission.ACCESS_COARSE_LOCATION',
  smsRead: 'android.permission.READ_SMS',
  smsReceive: 'android.permission.RECEIVE_SMS',
} as const;

interface SpawnResultLike {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

type SpawnLike = (command: string, args: string[]) => SpawnResultLike;

export interface AndroidRuntimePermissionProbeResult {
  adbBin: string;
  packageName: string;
  available: boolean;
  detail: string;
  voiceQueryPermissionGranted: boolean | null;
  locationPermissionGranted: boolean | null;
  smsReadPermissionGranted: boolean | null;
  smsReceivePermissionGranted: boolean | null;
}

const PERMISSION_LINE_PATTERN = /^\s+(android\.permission\.[A-Z_]+):\s+granted=(true|false)\b/;

function defaultAdbBin(): string {
  if (process.env.ADB_BIN) return process.env.ADB_BIN;
  const home = process.env.HOME ?? '';
  return `${home}/Library/Android/sdk/platform-tools/adb`;
}

function defaultSpawn(command: string, args: string[]): SpawnResultLike {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error ?? undefined,
  };
}

export function parseRuntimePermissionGrantMap(output: string): Map<string, boolean> {
  const grants = new Map<string, boolean>();
  const lines = output.split('\n');
  for (const line of lines) {
    const match = line.match(PERMISSION_LINE_PATTERN);
    if (!match) continue;
    const [, permission, grantedText] = match;
    // Keep first occurrence so User 0 values win over secondary user entries.
    if (!grants.has(permission)) {
      grants.set(permission, grantedText === 'true');
    }
  }
  return grants;
}

function deriveLocationPermission(grants: Map<string, boolean>): boolean | null {
  const fine = grants.get(ANDROID_RUNTIME_PERMISSIONS.locationFine);
  const coarse = grants.get(ANDROID_RUNTIME_PERMISSIONS.locationCoarse);
  if (fine === true || coarse === true) return true;
  if (fine === false && coarse === false) return false;
  return null;
}

export function probeAndroidRuntimePermissionState(input?: {
  adbBin?: string;
  packageName?: string;
  spawn?: SpawnLike;
}): AndroidRuntimePermissionProbeResult {
  const adbBin = input?.adbBin ?? defaultAdbBin();
  const packageName = input?.packageName ?? process.env.APP_PACKAGE ?? 'com.cardcopilot.app';
  const run = input?.spawn ?? defaultSpawn;

  if (!adbBin.trim()) {
    return {
      adbBin,
      packageName,
      available: false,
      detail: 'adb_bin_missing',
      voiceQueryPermissionGranted: null,
      locationPermissionGranted: null,
      smsReadPermissionGranted: null,
      smsReceivePermissionGranted: null,
    };
  }

  const result = run(adbBin, ['shell', 'dumpsys', 'package', packageName]);
  if (result.error) {
    return {
      adbBin,
      packageName,
      available: false,
      detail: `adb_probe_error:${result.error.message}`,
      voiceQueryPermissionGranted: null,
      locationPermissionGranted: null,
      smsReadPermissionGranted: null,
      smsReceivePermissionGranted: null,
    };
  }

  if (result.status !== 0) {
    return {
      adbBin,
      packageName,
      available: false,
      detail: `adb_probe_nonzero:${result.status}${result.stderr ? `:${result.stderr.trim()}` : ''}`,
      voiceQueryPermissionGranted: null,
      locationPermissionGranted: null,
      smsReadPermissionGranted: null,
      smsReceivePermissionGranted: null,
    };
  }

  const grants = parseRuntimePermissionGrantMap(result.stdout);
  const voice = grants.get(ANDROID_RUNTIME_PERMISSIONS.voiceRecordAudio) ?? null;
  const location = deriveLocationPermission(grants);
  const smsRead = grants.get(ANDROID_RUNTIME_PERMISSIONS.smsRead) ?? null;
  const smsReceive = grants.get(ANDROID_RUNTIME_PERMISSIONS.smsReceive) ?? null;

  return {
    adbBin,
    packageName,
    available: grants.size > 0,
    detail: grants.size > 0 ? 'runtime_permissions_parsed' : 'runtime_permissions_missing',
    voiceQueryPermissionGranted: voice,
    locationPermissionGranted: location,
    smsReadPermissionGranted: smsRead,
    smsReceivePermissionGranted: smsReceive,
  };
}
