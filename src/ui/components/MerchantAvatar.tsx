import { memo } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { getMerchantLogo, getMerchantInitials } from '@/ui/merchantLogos';

interface MerchantAvatarProps {
  merchantName: string;
  size?: number;
  borderRadius?: number;
  accentColor: string;
}

export const MerchantAvatar = memo(function MerchantAvatar({
  merchantName,
  size = 40,
  borderRadius = 12,
  accentColor,
}: MerchantAvatarProps) {
  const logo = getMerchantLogo(merchantName);

  if (logo) {
    return (
      <View
        style={[
          styles.container,
          {
            width: size,
            height: size,
            borderRadius,
            borderColor: accentColor + '26',
            backgroundColor: '#FFFFFF',
          },
        ]}
      >
        <Image
          source={logo}
          style={{
            width: size - 4,
            height: size - 4,
            borderRadius: borderRadius - 2,
          }}
          resizeMode="contain"
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius,
          backgroundColor: accentColor + '18',
          borderColor: accentColor + '26',
        },
      ]}
    >
      <Text style={[styles.initials, { color: accentColor, fontSize: size * 0.4 }]}>
        {getMerchantInitials(merchantName)}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    flexShrink: 0,
    overflow: 'hidden',
  },
  initials: {
    fontWeight: '800',
  },
});
