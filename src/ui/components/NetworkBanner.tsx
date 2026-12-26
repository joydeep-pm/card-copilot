import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WifiSlash } from 'phosphor-react-native';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';

export function NetworkBanner() {
  const { isOnline, isChecking } = useOnlineStatus();
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);

  if (isChecking || isOnline) {
    return null;
  }

  return (
    <View style={s.container}>
      <WifiSlash size={14} color={colors.text.inverse} />
      <Text style={s.text}>Offline mode: some actions may be unavailable.</Text>
    </View>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 200,
      backgroundColor: c.status.danger,
      paddingTop: 8,
      paddingBottom: 8,
      paddingHorizontal: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    text: {
      color: c.text.inverse,
      fontSize: 12,
      fontFamily: 'Satoshi-Medium',
    },
  });
}
