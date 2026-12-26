import { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { CreditCard } from 'phosphor-react-native';
import { handleGoogleSignIn, isGoogleAuthConfigured } from '@/auth/google';
import { ScalePressable } from '@/ui/design-system/pressables';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';

function GoogleSignInButton() {
  const { isOnline } = useOnlineStatus();
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);

  return (
    <ScalePressable
      onPress={() => handleGoogleSignIn()}
      hapticStyle="medium"
      scaleValue={0.98}
      disabled={!isOnline}
      accessibilityRole="button"
      accessibilityLabel="Sign in with Google"
      accessibilityHint="Continue into Card Co-Pilot with your Google account"
    >
      <View style={[s.signInBtn, !isOnline && s.signInBtnDisabled]}>
        <LinearGradient
          colors={PRIMARY_ACTION_GRADIENT.colors}
          locations={PRIMARY_ACTION_GRADIENT.locations}
          start={PRIMARY_ACTION_GRADIENT.start}
          end={PRIMARY_ACTION_GRADIENT.end}
          style={s.signInGradient}
        >
          <Text style={s.signInText}>{isOnline ? 'Sign in with Google' : 'Offline - connect internet'}</Text>
        </LinearGradient>
      </View>
    </ScalePressable>
  );
}

export default function SignInScreen() {
  const reducedMotion = useReducedMotion();
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={s.container}>
      <Animated.View
        entering={FadeInUp
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
          .delay(withMotionStagger(0, 80, reducedMotion))
          .easing(MOTION_LANGUAGE.easings.standard)}
      >
        <View style={s.iconCircle}>
          <CreditCard size={32} color={colors.accent.primary} />
        </View>
      </Animated.View>

      <Animated.View
        entering={FadeInUp
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
          .delay(withMotionStagger(1, 80, reducedMotion))
          .easing(MOTION_LANGUAGE.easings.standard)}
      >
        <Text style={s.title}>Card Co-Pilot</Text>
        <Text style={s.subtitle}>Maximize rewards on every payment</Text>
      </Animated.View>

      <Animated.View
        style={{ width: '100%', alignItems: 'center', marginTop: 32 }}
        entering={FadeInDown
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
          .delay(withMotionStagger(2, 80, reducedMotion))
          .easing(MOTION_LANGUAGE.easings.standard)}
      >
        {isGoogleAuthConfigured ? (
          <GoogleSignInButton />
        ) : (
          <>
            <View style={[s.signInBtn, { backgroundColor: colors.text.muted, opacity: 0.4 }]}>
              <Text style={[s.signInText, { color: colors.text.secondary }]}>Sign in with Google</Text>
            </View>
            <Text style={s.configHint}>
              Google sign-in is not configured.
            </Text>
          </>
        )}
      </Animated.View>
    </View>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.bg.primary,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    iconCircle: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: c.accent.primary + '18',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 28,
    },
    title: {
      fontSize: 32,
      fontFamily: 'Satoshi-Black',
      color: c.text.primary,
      letterSpacing: -0.5,
      marginBottom: 8,
    },
    subtitle: {
      fontSize: 15,
      color: c.text.muted,
      fontFamily: 'Satoshi-Regular',
    },
    signInBtn: {
      borderRadius: 14,
      minWidth: 240,
      borderWidth: 1,
      borderColor: c.border.subtle,
      overflow: 'hidden',
    },
    signInGradient: {
      paddingHorizontal: 32,
      paddingVertical: 16,
      alignItems: 'center',
      minHeight: 52,
      justifyContent: 'center',
    },
    signInBtnDisabled: {
      opacity: 0.55,
    },
    signInText: {
      fontSize: 15,
      fontFamily: 'Satoshi-Bold',
      color: c.text.inverse,
    },
    configHint: {
      fontSize: 11,
      color: c.text.muted,
      marginTop: 12,
      fontFamily: 'Satoshi-Medium',
    },
  });
}
