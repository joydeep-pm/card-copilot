import { useEffect, useState, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInUp, FadeIn } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight } from 'phosphor-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Carousel from 'react-native-reanimated-carousel';
import { handleGoogleSignIn, isGoogleAuthConfigured } from '@/auth/google';
import { useOnboardingStore } from '@/onboarding/store';
import { ScalePressable } from '@/ui/design-system/pressables';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion } from '@/ui/motion/reducedMotion';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { trackAnalyticsEvent } from '@/analytics/events';
import { ShoppingRewardsIllustration } from '@/ui/illustrations/ShoppingRewardsIllustration';
import { AutomationIllustration } from '@/ui/illustrations/AutomationIllustration';
import { AdviceIllustration } from '@/ui/illustrations/AdviceIllustration';
import { ScreenFocusMotion } from '@/ui/components/motion/ScreenFocusMotion';
import { resolveOnboardingValueHeroLayout } from '@/onboarding/valueHeroLayout';

const SLIDES = [
  {
    id: '1',
    title: 'Maximize Every Spend',
    subtitle: 'Navigate the complex Indian credit card market. Always know which card gives the highest reward for your purchase.',
    Illustration: ShoppingRewardsIllustration,
  },
  {
    id: '2',
    title: 'Zero Manual Entry',
    subtitle: 'Connect your email securely. We automatically decode statements, track hidden milestones, and monitor expiring points.',
    Illustration: AutomationIllustration,
  },
  {
    id: '3',
    title: 'Real-Time Advice',
    subtitle: 'Stop guessing. Get contextual recommendations right before you swipe, ensuring you never leave cash on the table.',
    Illustration: AdviceIllustration,
  },
];

export default function WelcomeScreen() {
  const router = useRouter();
  const { setStep } = useOnboardingStore();
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const carouselRef = useRef<any>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const isLastSlide = currentIndex === SLIDES.length - 1;
  const reducedMotion = useReducedMotion();
  const { isOnline } = useOnlineStatus();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const colors = useColors();
  const heroLayout = useMemo(() => resolveOnboardingValueHeroLayout(width), [width]);
  const s = useMemo(() => createStyles(colors), [colors]);

  useEffect(() => {
    trackAnalyticsEvent('onboarding_step_viewed', {
      step: 1,
      screen: 'welcome',
      googleAuthConfigured: isGoogleAuthConfigured,
      isOnline,
      heroVariant: heroLayout.heroVariant,
      viewportClass: heroLayout.viewportClass,
    });
  }, [heroLayout.heroVariant, heroLayout.viewportClass, isOnline]);

  const handleGetStarted = async () => {
    trackAnalyticsEvent('onboarding_step_cta_clicked', {
      step: 1,
      screen: 'welcome',
      action: 'get_started',
      isOnline,
      heroVariant: heroLayout.heroVariant,
      viewportClass: heroLayout.viewportClass,
    });
    setError(null);
    if (!isOnline) {
      triggerMotionHaptic('error');
      setError('You are offline. Connect internet to continue.');
      return;
    }
    triggerMotionHaptic('selection');
    setIsSigningIn(true);
    try {
      const success = await handleGoogleSignIn();
      if (success) {
        setStep(2);
        router.push('/(onboarding)/profile-setup');
      } else {
        triggerMotionHaptic('error');
        setError('Sign-in was cancelled. Please try again.');
      }
    } catch {
      triggerMotionHaptic('error');
      setError('Something went wrong. Please try again.');
    } finally {
      setIsSigningIn(false);
    }
  };

  return (
    <ScreenFocusMotion>
      <SafeAreaView style={s.container} edges={['top']}>
        {/* Header */}
        <View style={s.header}>
          {/* Placeholder for future top elements if needed, keeping it empty for focus */}
        </View>

        {/* Hero Carousel */}
        <View style={s.hero}>
          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .easing(MOTION_LANGUAGE.easings.standard)}
            style={{ flex: 1, justifyContent: 'center' }}
          >
            <Carousel
              ref={carouselRef}
              loop={false}
              autoPlay={true}
              autoPlayInterval={3500}
              width={width}
              height={heroLayout.heroImageHeight + (heroLayout.heroVariant === 'compact' ? 140 : 160)}
              data={SLIDES}
              onSnapToItem={(index) => setCurrentIndex(index)}
              renderItem={({ item }) => (
                <View style={[s.slideContainer, { width }]}>
                  <View
                    style={[
                      s.heroImageWrap,
                      {
                        height: heroLayout.heroImageHeight,
                        marginBottom: heroLayout.heroImageMarginBottom,
                      },
                    ]}
                  >
                    <View style={s.heroGlow} />
                    {item.Illustration ? (
                      <item.Illustration />
                    ) : null}
                  </View>
                  <Text
                    style={[
                      s.title,
                      {
                        fontSize: heroLayout.titleFontSize,
                        lineHeight: heroLayout.titleLineHeight,
                      },
                    ]}
                  >
                    {item.title}
                  </Text>
                  <Text style={s.subtitle}>
                    {item.subtitle}
                  </Text>
                </View>
              )}
            />

            {/* Progress Dots Indicator */}
            <View style={s.paginationContainer}>
              {SLIDES.map((_, index) => {
                const isActive = currentIndex === index;
                return (
                  <View key={index} style={[s.dot, isActive && s.activeDot]} />
                );
              })}
            </View>
          </Animated.View>
        </View>

        {/* Pinned Footer Action */}
        <Animated.View
          entering={FadeIn
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(reducedMotion ? 0 : MOTION_LANGUAGE.durations.state)}
          style={[s.footer, { paddingBottom: insets.bottom + 12 }]}
        >
          <LinearGradient
            colors={PRIMARY_ACTION_GRADIENT.colors}
            locations={PRIMARY_ACTION_GRADIENT.locations}
            start={PRIMARY_ACTION_GRADIENT.start}
            end={PRIMARY_ACTION_GRADIENT.end}
            style={s.footerTopRule}
          />
          {isGoogleAuthConfigured ? (
            <ScalePressable
              onPress={() => {
                if (isLastSlide) {
                  handleGetStarted();
                } else {
                  carouselRef.current?.next();
                }
              }}
              disabled={(isLastSlide && isSigningIn) || !isOnline}
              style={[
                s.ctaButton,
                { backgroundColor: colors.accent.primary }, // Flat Champagne Fill
                ((isLastSlide && isSigningIn) || !isOnline) && s.ctaButtonDisabled
              ]}
              hapticStyle="medium"
              scaleValue={0.98}
              accessibilityRole="button"
              accessibilityLabel={isLastSlide ? (isSigningIn ? 'Signing in' : 'Continue with Google') : 'Next slide'}
              accessibilityHint={isLastSlide ? "Sign in and continue onboarding" : "View next feature"}
            >
              <View style={s.ctaContent}>
                <Text style={[s.ctaText, (isLastSlide && isSigningIn) && s.ctaTextDisabled]}>
                  {!isLastSlide ? 'Next' : isSigningIn ? 'Signing in...' : isOnline ? 'Continue with Google' : 'Offline - connect internet'}
                </Text>
                {!(isLastSlide && isSigningIn) && <ArrowRight size={20} color={colors.text.inverse} />}
              </View>
            </ScalePressable>
          ) : (
            <>
              <View style={[s.ctaButton, s.ctaButtonDisabled]}>
                <Text style={s.ctaTextDisabled}>Continue with Google</Text>
              </View>
              <Text style={s.configHint}>
                Google sign-in is not configured.
              </Text>
            </>
          )}

          {error ? (
            <View style={s.errorBanner}>
              <Text style={s.errorText}>{error}</Text>
            </View>
          ) : null}
        </Animated.View>
      </SafeAreaView>
    </ScreenFocusMotion>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg.primary },
    header: {
      position: 'relative',
      height: 24, // Minimal header to push content down slightly
    },
    hero: {
      flex: 1,
      justifyContent: 'center',
    },
    slideContainer: {
      flex: 1,
      alignItems: 'flex-start',
      paddingHorizontal: 24,
    },
    heroImageWrap: {
      position: 'relative',
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'center',
      height: 240,
      marginBottom: 32,
      paddingHorizontal: 10,
    },
    heroGlow: {
      position: 'absolute',
      width: 160,
      height: 160,
      borderRadius: 80,
      backgroundColor: c.accent.primary + '25',
      top: '20%',
      shadowColor: c.accent.primary,
      shadowRadius: 50,
      shadowOpacity: 0.6,
    },
    title: {
      fontSize: 32,
      fontFamily: 'Satoshi-Black',
      color: c.text.primary,
      letterSpacing: -0.5,
      lineHeight: 38,
      marginBottom: 12,
    },
    subtitle: {
      fontSize: 15,
      fontFamily: 'Satoshi-Regular',
      color: c.text.muted,
      lineHeight: 22,
    },
    paginationContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginTop: 20,
      paddingBottom: 20,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: c.border.subtle,
    },
    activeDot: {
      width: 16,
      backgroundColor: c.accent.primary,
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
      opacity: 0.45,
    },
    ctaButton: {
      height: 56,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.subtle,
      overflow: 'hidden',
      shadowColor: '#0B1220',
      shadowOpacity: 0.12,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 2,
    },
    ctaGradient: {
      flex: 1,
      justifyContent: 'center',
    },
    ctaContent: {
      height: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 16,
    },
    ctaButtonDisabled: {
      opacity: 0.55,
      shadowOpacity: 0,
    },
    ctaText: {
      fontSize: 15,
      fontFamily: 'Satoshi-Bold',
      color: c.text.inverse,
    },
    ctaTextDisabled: {
      fontFamily: 'Satoshi-Bold',
      color: c.text.muted,
    },
    configHint: {
      fontSize: 11,
      fontFamily: 'Satoshi-Regular',
      color: c.text.muted,
      textAlign: 'center',
      marginTop: 8,
    },
    errorBanner: {
      marginTop: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.accent.danger + '24',
      backgroundColor: c.accent.danger + '08',
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    errorText: {
      fontSize: 12,
      fontFamily: 'Satoshi-Medium',
      color: c.accent.danger,
      textAlign: 'center',
      lineHeight: 17,
    },
  });
}
