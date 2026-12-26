import React from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { Circle, Rect, Defs, LinearGradient, Stop } from 'react-native-svg';
import { EnvelopeOpen, ArrowsClockwise, MagicWand, ShieldCheck } from 'phosphor-react-native';
import { useColors } from '../design-system/ThemeProvider';
import Animated, { FadeInUp } from 'react-native-reanimated';

export function AutomationIllustration() {
    const colors = useColors();
    const size = 220;

    return (
        <View style={[styles.container, { width: size, height: size }]}>
            {/* Background Abstract Shapes - Teal Focus */}
            <Svg width="100%" height="100%" viewBox="0 0 100 100">
                <Defs>
                    {/* Primary background circle is tealish */}
                    <LinearGradient id="bgGradTeal" x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={colors.status.info || '#3BC3D0'} stopOpacity="0.12" />
                        <Stop offset="1" stopColor={colors.status.info || '#3BC3D0'} stopOpacity="0.02" />
                    </LinearGradient>
                    <LinearGradient id="accentGrad" x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={colors.status.warning} stopOpacity="0.2" />
                        <Stop offset="1" stopColor={colors.status.warning} stopOpacity="0.05" />
                    </LinearGradient>
                </Defs>

                {/* Big soft background circle offset perfectly to center */}
                <Circle cx="50" cy="50" r="42" fill="url(#bgGradTeal)" />

                {/* Abstract server/document stack centralized */}
                <Rect x="35" y="25" width="35" height="45" rx="6" fill="url(#accentGrad)" transform="rotate(15 50 50)" />
                <Rect x="40" y="30" width="35" height="45" rx="6" fill={colors.accent.primary} fillOpacity="0.08" transform="rotate(25 50 50)" />

                {/* Floating data particles */}
                <Circle cx="20" cy="30" r="3" fill={colors.status.info || '#3BC3D0'} fillOpacity="0.4" />
                <Circle cx="80" cy="70" r="2" fill={colors.status.warning} fillOpacity="0.5" />
                <Circle cx="30" cy="80" r="4" fill={colors.accent.primary} fillOpacity="0.3" />
            </Svg>

            {/* Foreground Icons */}
            {/* Top right icon */}
            <Animated.View entering={FadeInUp.delay(100).springify().damping(14)} style={[styles.iconFloat, { top: '20%', right: '20%' }]}>
                <View style={[styles.iconCircle, { backgroundColor: colors.bg.elevated, borderColor: colors.border.subtle }]}>
                    <MagicWand size={28} color={colors.status.info || '#3BC3D0'} weight="duotone" />
                </View>
            </Animated.View>

            {/* Center massive icon strictly centralized */}
            <Animated.View entering={FadeInUp.delay(200).springify().damping(14)} style={[styles.iconFloat, { top: '50%', left: '50%', marginLeft: -36, marginTop: -30 }]}>
                <View style={[styles.mainCard, { backgroundColor: colors.bg.primary, borderColor: colors.status.info || '#3BC3D0' }]}>
                    <EnvelopeOpen size={36} color={colors.status.info || '#3BC3D0'} weight="fill" />
                </View>
            </Animated.View>

            {/* Bottom left icon */}
            <Animated.View entering={FadeInUp.delay(300).springify().damping(14)} style={[styles.iconFloat, { top: '60%', left: '15%' }]}>
                <View style={[styles.iconCircleSmall, { backgroundColor: colors.bg.elevated, borderColor: colors.status.warning }]}>
                    <ArrowsClockwise size={20} color={colors.status.warning} weight="bold" />
                </View>
            </Animated.View>

            {/* Bottom right icon */}
            <Animated.View entering={FadeInUp.delay(400).springify().damping(14)} style={[styles.iconFloat, { top: '75%', right: '25%' }]}>
                <View style={[styles.iconCircleSmall, { backgroundColor: colors.bg.elevated, borderColor: colors.status.success }]}>
                    <ShieldCheck size={20} color={colors.status.success} weight="duotone" />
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
        width: 72,
        height: 60,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.15,
        shadowRadius: 16,
        elevation: 8,
        transform: [{ rotate: '6deg' }], // Slight counter tilt to the orange one
    },
});
