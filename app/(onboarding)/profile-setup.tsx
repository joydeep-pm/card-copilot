import { useEffect, useState, useMemo, useRef } from 'react';
import { View, Text, TextInput, ScrollView, Alert, StyleSheet, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight } from 'phosphor-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore } from '@/auth/store';
import { useOnboardingStore } from '@/onboarding/store';
import { updateUserProfile } from '@/db/operations/users';
import { ScalePressable } from '@/ui/design-system/pressables';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { trackAnalyticsEvent } from '@/analytics/events';
import { showPhoneNumberHint } from '@shayrn/react-native-android-phone-number-hint';
import { ScreenFocusMotion } from '@/ui/components/motion/ScreenFocusMotion';

const SPEND_OPTIONS = [
  { value: '0-25k', label: '< ₹25K' },
  { value: '25k-50k', label: '₹25K-50K' },
  { value: '50k-1L', label: '₹50K-1L' },
  { value: '1L-3L', label: '₹1L-3L' },
  { value: '3L+', label: '> ₹3L' },
] as const;

export default function ProfileSetupScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { setStep } = useOnboardingStore();
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);

  const [name, setName] = useState(user?.displayName ?? '');
  const [mobile, setMobile] = useState('');
  const [monthlySpend, setMonthlySpend] = useState<string | null>('50k-1L'); // Pre-selected median
  const [isSaving, setIsSaving] = useState(false);
  const [footerHeight, setFooterHeight] = useState(120);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const mobileInputRef = useRef<TextInput>(null);

  const isNameValid = name.trim().length >= 2;
  const isMobileValid = mobile === '' || /^\d{10}$/.test(mobile);
  const canContinue = isNameValid && isMobileValid && monthlySpend !== null;

  useEffect(() => {
    trackAnalyticsEvent('onboarding_step_viewed', {
      step: 2,
      screen: 'profile_setup',
      hasPrefilledName: Boolean((user?.displayName ?? '').trim()),
    });

    // Use modern Google Identity Services API (PhoneNumberHint)
    const requestNativePhoneNumber = async () => {
      if (Platform.OS !== 'android') return;
      try {
        const hintPhoneNumber = await showPhoneNumberHint();
        if (hintPhoneNumber) {
          // Standardize and extract 10 digits
          const cleaned = hintPhoneNumber.replace(/\D/g, '');
          const last10 = cleaned.slice(-10);
          if (last10.length === 10) {
            setMobile(last10);
          }
        }
      } catch (error) {
        // User dismissed the OS prompt without selecting a number
        console.log('Phone number pick cancelled:', error);
        // Fallback: Manually focus the text input so the standard keyboard pops up
        setTimeout(() => mobileInputRef.current?.focus(), 100);
      }
    };

    requestNativePhoneNumber();
  }, [user?.displayName]);

  const handleContinue = async () => {
    if (!canContinue || !user) return;
    triggerMotionHaptic('selection');
    trackAnalyticsEvent('onboarding_step_cta_clicked', {
      step: 2,
      screen: 'profile_setup',
      action: 'continue',
      spendBand: monthlySpend,
      hasMobile: mobile.length > 0,
    });
    setIsSaving(true);
    try {
      await updateUserProfile(user.dbId, {
        displayName: name.trim(),
        mobileNumber: mobile || null,
        monthlySpend: monthlySpend!,
      });
      setStep(4);
      router.push('/(onboarding)/tutorial');
    } catch {
      triggerMotionHaptic('error');
      Alert.alert('Error', 'Failed to save profile. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSkip = () => {
    triggerMotionHaptic('selection');
    trackAnalyticsEvent('onboarding_step_skipped', {
      step: 2,
      screen: 'profile_setup',
      action: 'skip',
    });
    setStep(4);
    router.push('/(onboarding)/tutorial');
  };

  return (
    <ScreenFocusMotion>
      <SafeAreaView style={s.container} edges={['top']}>
        {/* Header */}
        <View style={s.header}>
          <View style={s.headerRow}>
            <View style={{ flex: 1 }} />
            <ScalePressable
              onPress={handleSkip}
              hapticStyle="light"
              scaleValue={0.98}
              accessibilityRole="button"
              accessibilityLabel="Skip profile setup"
              style={s.skipButton}
            >
              <Text style={s.skipText}>Skip</Text>
            </ScalePressable>
          </View>
          <Text style={s.title}>Tell us about{'\n'}yourself</Text>
          <Text style={s.subtitle}>
            {"We'll pick the best cards for you based on this criteria."}
          </Text>
        </View>

        {/* Content */}
        <ScrollView
          style={s.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: footerHeight + 20 }}
        >
          {/* Name Input */}
          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .delay(withMotionStagger(0, 80, reducedMotion))
              .easing(MOTION_LANGUAGE.easings.standard)}
          >
            <Text style={s.label}>YOUR NAME</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Enter your name"
              placeholderTextColor={colors.text.muted}
              style={s.textInput}
              autoCapitalize="words"
            />
            {name.length > 0 && !isNameValid && (
              <Text style={s.errorHint}>Name must be at least 2 characters</Text>
            )}
          </Animated.View>

          {/* Mobile Input with OS Autofill Triggers */}
          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .delay(withMotionStagger(1, 80, reducedMotion))
              .easing(MOTION_LANGUAGE.easings.standard)}
          >
            <Text style={s.label}>MOBILE NUMBER <Text style={s.optional}>(optional)</Text></Text>
            <TextInput
              value={mobile}
              onChangeText={(text) => setMobile(text.replace(/\D/g, '').slice(0, 10))}
              placeholder="Enter 10-digit mobile number"
              placeholderTextColor={colors.text.muted}
              style={s.textInput}
              keyboardType="phone-pad"
              maxLength={10}
              autoFocus={true}
              autoComplete="tel" // standard autofill as fallback
              textContentType="telephoneNumber"
              importantForAutofill="yes"
            />
            {mobile.length > 0 && !isMobileValid && (
              <Text style={s.errorHint}>Enter a valid 10-digit number</Text>
            )}
          </Animated.View>

          {/* Monthly Spend Pill Row */}
          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .delay(withMotionStagger(2, 80, reducedMotion))
              .easing(MOTION_LANGUAGE.easings.standard)}
          >
            <Text style={s.label}>MONTHLY CARD SPEND</Text>
            <View style={s.spendPillContainer}>
              {SPEND_OPTIONS.map((opt) => {
                const selected = monthlySpend === opt.value;
                return (
                  <ScalePressable
                    key={opt.value}
                    onPress={() => {
                      setMonthlySpend(opt.value);
                      trackAnalyticsEvent('onboarding_step_cta_clicked', {
                        step: 2,
                        screen: 'profile_setup',
                        action: 'select_spend_band',
                        spendBand: opt.value,
                      });
                    }}
                    style={[s.spendPill, selected && s.spendPillActive]}
                    hapticStyle="light"
                    scaleValue={0.94}
                    accessibilityRole="button"
                    accessibilityLabel={opt.label}
                  >
                    <Text style={[s.spendPillText, selected && s.spendPillTextActive]}>
                      {opt.label}
                    </Text>
                  </ScalePressable>
                );
              })}
            </View>
          </Animated.View>
        </ScrollView>

        {/* Footer */}
        <View
          onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          style={[s.footer, { paddingBottom: insets.bottom + 12 }]}
        >
          <LinearGradient
            colors={PRIMARY_ACTION_GRADIENT.colors}
            locations={PRIMARY_ACTION_GRADIENT.locations}
            start={PRIMARY_ACTION_GRADIENT.start}
            end={PRIMARY_ACTION_GRADIENT.end}
            style={s.footerTopRule}
          />
          <ScalePressable
            onPress={handleContinue}
            disabled={!canContinue || isSaving}
            style={[s.ctaButton, (!canContinue || isSaving) && s.ctaButtonDisabled]}
            hapticStyle={canContinue ? 'medium' : 'none'}
            scaleValue={canContinue ? 0.98 : 1}
            accessibilityRole="button"
            accessibilityLabel={isSaving ? 'Saving profile' : 'Continue onboarding'}
            accessibilityHint="Save profile and continue onboarding"
          >
            <LinearGradient
              colors={PRIMARY_ACTION_GRADIENT.colors}
              locations={PRIMARY_ACTION_GRADIENT.locations}
              start={PRIMARY_ACTION_GRADIENT.start}
              end={PRIMARY_ACTION_GRADIENT.end}
              style={s.ctaGradient}
            >
              <Text style={[s.ctaText, (!canContinue || isSaving) && s.ctaTextDisabled]}>
                {isSaving ? 'Saving...' : 'Continue'}
              </Text>
              {canContinue && !isSaving && <ArrowRight size={20} color={colors.text.inverse} />}
            </LinearGradient>
          </ScalePressable>
        </View>
      </SafeAreaView>
    </ScreenFocusMotion>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg.primary },
    header: {
      position: 'relative',
      overflow: 'hidden',
      paddingTop: 16,
      paddingHorizontal: 24,
      paddingBottom: 4,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 20,
    },
    stepBadge: {
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.subtle,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 5,
    },
    stepBadgeText: { fontSize: 10, fontFamily: 'Satoshi-Bold', color: c.text.muted, letterSpacing: 0.8 },
    skipButton: {
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 10,
      paddingVertical: 7,
      minHeight: 34,
      justifyContent: 'center',
    },
    skipText: { fontSize: 14, fontFamily: 'Satoshi-Medium', color: c.text.muted },
    title: {
      fontSize: 28,
      fontFamily: 'Satoshi-Black',
      color: c.text.primary,
      letterSpacing: -0.4,
      lineHeight: 34,
      marginBottom: 8,
    },
    subtitle: { fontSize: 15, fontFamily: 'Satoshi-Regular', color: c.text.muted, lineHeight: 22, marginBottom: 4 },
    scrollContent: { flex: 1, paddingHorizontal: 24, paddingTop: 16 },
    label: {
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
      color: c.text.secondary,
      letterSpacing: 0.35,
      textTransform: 'uppercase',
      marginBottom: 8,
      marginTop: 24,
    },
    optional: { fontFamily: 'Satoshi-Regular', textTransform: 'none', letterSpacing: 0 },
    textInput: {
      borderWidth: 1,
      borderColor: c.border.subtle,
      borderRadius: 12,
      paddingHorizontal: 16,
      paddingVertical: 14,
      fontSize: 15,
      fontFamily: 'Satoshi-Regular',
      color: c.text.primary,
      backgroundColor: c.surface.card,
      minHeight: 52,
      shadowColor: '#0B1220',
      shadowOpacity: 0.015,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    errorHint: { fontSize: 12, fontFamily: 'Satoshi-Medium', color: c.accent.danger, marginTop: 6 },
    spendPillContainer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginTop: 8,
    },
    spendPill: {
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.border.subtle,
      backgroundColor: c.surface.card,
      shadowColor: '#000',
      shadowOpacity: 0.02,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    spendPillActive: {
      borderColor: c.accent.primary,
      backgroundColor: c.accent.primary + '15', // 15% opacity tint
    },
    spendPillText: {
      fontSize: 14,
      fontFamily: 'Satoshi-Medium',
      color: c.text.secondary,
    },
    spendPillTextActive: {
      color: c.accent.primary,
      fontFamily: 'Satoshi-Bold',
    },
    footer: {
      position: 'relative',
      overflow: 'hidden',
      paddingHorizontal: 24,
      paddingBottom: 24,
      paddingTop: 16,
      backgroundColor: c.bg.primary,
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
    },
    footerTopRule: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      height: 2,
      opacity: 0.42,
    },
    ctaButton: {
      height: 56,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.subtle,
      overflow: 'hidden',
      shadowColor: '#0B1220',
      shadowOpacity: 0.11,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 2,
    },
    ctaGradient: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    ctaButtonDisabled: { opacity: 0.4 },
    ctaText: { fontSize: 15, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    ctaTextDisabled: { color: c.text.muted },
  });
}
