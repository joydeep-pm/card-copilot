import { StyleSheet, View } from 'react-native';
import { ICON_BG_PALETTE, type IconBgKey } from '@/ui/design-system/theme';

interface AppIconSlotProps {
  palette: IconBgKey;
  icon: React.ReactNode;
  size?: number;
}

export function AppIconSlot({ palette, icon, size = 40 }: AppIconSlotProps) {
  const { bg } = ICON_BG_PALETTE[palette];
  return (
    <View
      style={[
        s.slot,
        {
          width: size,
          height: size,
          borderRadius: size * 0.3,
          backgroundColor: bg,
        },
      ]}
    >
      {icon}
    </View>
  );
}

const s = StyleSheet.create({
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
