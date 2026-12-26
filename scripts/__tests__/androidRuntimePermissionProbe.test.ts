import {
  ANDROID_RUNTIME_PERMISSIONS,
  parseRuntimePermissionGrantMap,
  probeAndroidRuntimePermissionState,
} from '../lib/androidRuntimePermissionProbe';

describe('scripts/androidRuntimePermissionProbe', () => {
  it('parses runtime permission lines and keeps first-user values', () => {
    const parsed = parseRuntimePermissionGrantMap(`
      runtime permissions:
        android.permission.READ_SMS: granted=true, flags=[ USER_SENSITIVE_WHEN_GRANTED ]
        android.permission.RECORD_AUDIO: granted=false, flags=[ USER_SENSITIVE_WHEN_DENIED ]
      User 10:
        runtime permissions:
          android.permission.READ_SMS: granted=false, flags=[ RESTRICTION_UPGRADE_EXEMPT ]
    `);

    expect(parsed.get(ANDROID_RUNTIME_PERMISSIONS.smsRead)).toBe(true);
    expect(parsed.get(ANDROID_RUNTIME_PERMISSIONS.voiceRecordAudio)).toBe(false);
  });

  it('derives feature permission booleans from dumpsys output', () => {
    const result = probeAndroidRuntimePermissionState({
      adbBin: 'adb',
      packageName: 'com.cardcopilot.app',
      spawn: () => ({
        status: 0,
        stdout: `
          runtime permissions:
            android.permission.RECORD_AUDIO: granted=true, flags=[ USER_SENSITIVE_WHEN_GRANTED ]
            android.permission.ACCESS_FINE_LOCATION: granted=false, flags=[ USER_SENSITIVE_WHEN_DENIED ]
            android.permission.ACCESS_COARSE_LOCATION: granted=true, flags=[ USER_SENSITIVE_WHEN_GRANTED ]
            android.permission.READ_SMS: granted=false, flags=[ USER_SENSITIVE_WHEN_DENIED ]
            android.permission.RECEIVE_SMS: granted=true, flags=[ USER_SENSITIVE_WHEN_GRANTED ]
        `,
        stderr: '',
      }),
    });

    expect(result.available).toBe(true);
    expect(result.voiceQueryPermissionGranted).toBe(true);
    expect(result.locationPermissionGranted).toBe(true);
    expect(result.smsReadPermissionGranted).toBe(false);
    expect(result.smsReceivePermissionGranted).toBe(true);
  });

  it('returns unavailable probe when adb invocation fails', () => {
    const result = probeAndroidRuntimePermissionState({
      adbBin: 'adb',
      spawn: () => ({
        status: 1,
        stdout: '',
        stderr: 'device not found',
      }),
    });

    expect(result.available).toBe(false);
    expect(result.detail).toContain('adb_probe_nonzero');
    expect(result.voiceQueryPermissionGranted).toBeNull();
    expect(result.locationPermissionGranted).toBeNull();
  });
});
