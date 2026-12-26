import React from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { Circle, Rect, Path, Defs, LinearGradient, Stop } from 'react-native-svg';
import { ShoppingBag, CreditCard, Sparkle, HandCoins } from 'phosphor-react-native';
import { useColors } from '../design-system/ThemeProvider';
import Animated, { FadeInUp } from 'react-native-reanimated';

export function ShoppingRewardsIllustration() {
    const colors = useColors();
    const size = 220; // Bound strictly within the 240px container height to prevent Reanimated Carousel clipping.

    return (
        <View style={[styles.container, { width: size, height: size }]}>
            {/* Background Abstract Shapes */}
            <Svg width="100%" height="100%" viewBox="0 0 100 100">
                <Defs>
                    <LinearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={colors.accent.primary} stopOpacity="0.1" />
                        <Stop offset="1" stopColor={colors.accent.primary} stopOpacity="0.02" />
                    </LinearGradient>
                    <LinearGradient id="cardGrad" x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={colors.status.success} stopOpacity="0.2" />
                        <Stop offset="1" stopColor={colors.status.success} stopOpacity="0.05" />
                    </LinearGradient>
                </Defs>

                {/* Big soft background circle */}
                <Circle cx="50" cy="50" r="45" fill="url(#bgGrad)" />

                {/* Accent blobs */}
                <Path d="M20,30 Q30,10 50,20 T80,40 Q90,70 60,80 T20,60 Z" fill={colors.accent.primary} fillOpacity="0.05" />

                {/* Abstract card shape */}
                <Rect x="25" y="45" width="50" height="32" rx="4" fill="url(#cardGrad)" transform="rotate(-10 50 60)" />
            </Svg>

            {/* Foreground Icons */}
            <Animated.View entering={FadeInUp.delay(100).springify().damping(14)} style={[styles.iconFloat, { top: '15%', left: '20%' }]}>
                <View style={[styles.iconCircle, { backgroundColor: colors.bg.elevated, borderColor: colors.border.subtle }]}>
                    <ShoppingBag size={28} color={colors.accent.primary} weight="duotone" />
                </View>
            </Animated.View>

            <Animated.View entering={FadeInUp.delay(200).springify().damping(14)} style={[styles.iconFloat, { top: '50%', left: '50%', marginLeft: -40, marginTop: -28 }]}>
                <View style={[styles.mainCard, { backgroundColor: colors.bg.primary, borderColor: colors.accent.primary }]}>
                    <CreditCard size={40} color={colors.accent.primary} weight="fill" />
                </View>
            </Animated.View>

            <Animated.View entering={FadeInUp.delay(300).springify().damping(14)} style={[styles.iconFloat, { top: '65%', left: '15%' }]}>
                <View style={[styles.iconCircleSmall, { backgroundColor: colors.bg.elevated, borderColor: colors.status.warning }]}>
                    <HandCoins size={20} color={colors.status.warning} weight="duotone" />
                </View>
            </Animated.View>

            <Animated.View entering={FadeInUp.delay(400).springify().damping(14)} style={[styles.iconFloat, { top: '25%', right: '15%' }]}>
                <View style={[styles.iconCircleSmall, { backgroundColor: colors.bg.elevated, borderColor: colors.status.success }]}>
                    <Sparkle size={20} color={colors.status.success} weight="fill" />
                </View>
            </Animated.View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        position: 'relative',
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconFloat: {
        position: 'absolute',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        elevation: 5,
    },
    iconCircle: {
        width: 56,
        height: 56,
        borderRadius: 28,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
    },
    iconCircleSmall: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
    },
    mainCard: {
        width: 80,
        height: 56,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.15,
        shadowRadius: 16,
        elevation: 8,
        transform: [{ rotate: '-8deg' }],
    },
});
