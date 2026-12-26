import { useCallback, useEffect, useMemo, useState } from 'react';
import * as Location from 'expo-location';
import type { Merchant } from '@/db/schema';
import { useUserPreference } from './useUserPreference';
import {
  DEFAULT_LOCATION_SUGGESTION_LIMIT,
  inferMetroProfile,
  rankLocationSuggestions,
} from './locationSuggestionPolicy';
import {
  getLocationRuntimeBridgeInfo,
  getRuntimeLocationCoordinates,
  requestLocationRuntimePermission,
  type LocationRuntimeBridgeInfo,
} from './locationRuntimeBridge';

const LOCATION_PREF_KEY = 'location_suggestions_enabled';
type PermissionState = 'disabled' | 'undetermined' | 'granted' | 'denied' | 'error';

interface LocationSuggestionsState {
  enabled: boolean;
  permission: PermissionState;
  isLoading: boolean;
  regionLabel: string | null;
  suggestions: Merchant[];
  locationSource: 'none' | 'native_bridge' | 'expo_location';
  runtimeBridge: LocationRuntimeBridgeInfo;
  requestPermission: () => Promise<boolean>;
  refresh: () => Promise<void>;
}

export function useLocationSuggestions(userId: number, merchants: Merchant[]): LocationSuggestionsState {
  const { value: enabledRaw } = useUserPreference(userId, LOCATION_PREF_KEY, 'false');
  const enabled = enabledRaw === 'true';
  const [permission, setPermission] = useState<PermissionState>(enabled ? 'undetermined' : 'disabled');
  const [regionLabel, setRegionLabel] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [locationSource, setLocationSource] = useState<LocationSuggestionsState['locationSource']>('none');
  const runtimeBridge = useMemo(() => getLocationRuntimeBridgeInfo(), []);

  const refresh = useCallback(async () => {
    if (!enabled) {
      setPermission('disabled');
      setRegionLabel(null);
      setCoords(null);
      return;
    }

    setIsLoading(true);
    try {
      const currentPermission = await Location.getForegroundPermissionsAsync();
      if (currentPermission.status !== 'granted') {
        setPermission(currentPermission.status === 'denied' ? 'denied' : 'undetermined');
        setCoords(null);
        setRegionLabel(null);
        setLocationSource('none');
        return;
      }

      const runtimeCoords = await getRuntimeLocationCoordinates({ accuracy: 'balanced' });
      const nextCoords = runtimeCoords
        ? { latitude: runtimeCoords.latitude, longitude: runtimeCoords.longitude }
        : await (async () => {
            const position = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            });
            return {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            };
          })();
      const profile = inferMetroProfile(nextCoords.latitude, nextCoords.longitude);

      setPermission('granted');
      setCoords(nextCoords);
      setRegionLabel(profile?.label ?? 'your area');
      setLocationSource(runtimeCoords ? 'native_bridge' : 'expo_location');
    } catch {
      setPermission('error');
      setCoords(null);
      setRegionLabel(null);
      setLocationSource('none');
    } finally {
      setIsLoading(false);
    }
  }, [enabled]);

  const requestPermission = useCallback(async () => {
    if (!enabled) return false;
    try {
      const runtimePermission = await requestLocationRuntimePermission();
      if (runtimePermission.status === 'granted') {
        setPermission('granted');
        await refresh();
        return true;
      }
      if (runtimePermission.status === 'denied' || runtimePermission.status === 'blocked') {
        setPermission('denied');
        return false;
      }

      const result = await Location.requestForegroundPermissionsAsync();
      const granted = result.status === 'granted';
      setPermission(granted ? 'granted' : 'denied');
      if (granted) {
        await refresh();
      }
      return granted;
    } catch {
      setPermission('error');
      return false;
    }
  }, [enabled, refresh]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const suggestions = useMemo(() => {
    if (!enabled || permission !== 'granted') return [];
    const profile = coords ? inferMetroProfile(coords.latitude, coords.longitude) : null;
    return rankLocationSuggestions(merchants, profile, DEFAULT_LOCATION_SUGGESTION_LIMIT).suggestions;
  }, [coords, enabled, merchants, permission]);

  return {
    enabled,
    permission,
    isLoading,
    regionLabel,
    suggestions,
    locationSource,
    runtimeBridge,
    requestPermission,
    refresh,
  };
}
