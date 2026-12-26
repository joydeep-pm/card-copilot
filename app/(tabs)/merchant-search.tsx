import { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MerchantSearch } from '@/ui/components';
import { useAuthStore } from '@/auth/store';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { MotionStage, ScreenFocusMotion } from '@/ui/components/motion';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';

export default function MerchantSearchScreen() {
  const user = useAuthStore((state) => state.user);
  const params = useLocalSearchParams<{ q?: string; merchantId?: string; sharedText?: string; text?: string; source?: string }>();
  const initialMerchantId = params.merchantId ? Number(params.merchantId) : null;
  const initialQuery = params.q ?? params.sharedText ?? params.text;
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);

  if (!user) {
    return <Redirect href="/(auth)/sign-in" />;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg.primary }} edges={['top']}>
      <ScreenFocusMotion>
      <MotionStage index={0}>
      <View style={s.header}>
        <LinearGradient
          colors={PRIMARY_ACTION_GRADIENT.colors}
          locations={PRIMARY_ACTION_GRADIENT.locations}
          start={PRIMARY_ACTION_GRADIENT.start}
          end={PRIMARY_ACTION_GRADIENT.end}
          style={s.headerBottomRule}
        />
        <Text style={s.headerTitle}>
          Find your{'\n'}
          <Text style={s.headerTitleAccentPrimary}>best</Text>{' '}
          <Text style={s.headerTitleAccentCoral}>card</Text>
        </Text>
        <Text style={s.headerSubtitle}>
          Search a merchant and find your best payment option
        </Text>
      </View>
      </MotionStage>

      <View style={s.contentCanvas}>
        <MotionStage index={1} style={{ flex: 1 }}>
          <MerchantSearch
            userId={user.dbId}
            initialQuery={initialQuery}
            initialMerchantId={
              initialMerchantId && Number.isFinite(initialMerchantId) && initialMerchantId > 0
                ? initialMerchantId
                : undefined
            }
            entrySource={params.source}
          />
        </MotionStage>
      </View>
      </ScreenFocusMotion>
    </SafeAreaView>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    header: {
      position: 'relative',
      overflow: 'hidden',
      paddingTop: 20,
      paddingBottom: 12,
      paddingHorizontal: 20,
      backgroundColor: c.bg.primary,
      borderBottomWidth: 0,
    },
    contentCanvas: {
      flex: 1,
      position: 'relative',
      backgroundColor: c.bg.secondary,
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
    },
    headerBottomRule: {
      position: 'absolute',
      left: 20,
      right: 20,
      bottom: 0,
      height: 2,
      borderRadius: 999,
      opacity: 0.28,
    },
    headerTitle: {
      fontSize: 30,
      fontFamily: 'Satoshi-Black',
      color: c.text.primary,
      letterSpacing: -0.6,
      lineHeight: 36,
    },
    headerTitleAccentPrimary: {
      color: c.accent.primary,
    },
    headerTitleAccentCoral: {
      color: c.accent.coral,
    },
    headerSubtitle: {
      fontSize: 14,
      color: c.text.secondary,
      marginTop: 8,
      lineHeight: 20,
      maxWidth: 320,
      fontFamily: 'Satoshi-Regular',
    },
  });
}
