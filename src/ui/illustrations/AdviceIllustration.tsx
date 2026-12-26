import React from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop, Polygon } from 'react-native-svg';
import { Lightbulb, MapPinLine, TrendUp, BellRinging } from 'phosphor-react-native';
import { useColors } from '../design-system/ThemeProvider';
import Animated, { FadeInUp } from 'react-native-reanimated';

export function AdviceIllustration() {
    const colors = useColors();
    const size = 220;

    return (
        <View style={[styles.container, { width: size, height: size }]}>
            {/* Background Abstract Shapes - Pink Focus */}
            <Svg width="100%" height="100%" viewBox="0 0 100 100">
                <Defs>
                    {/* Primary background circle is pinkish */}
                    <LinearGradient id="bgGradPink" x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={colors.status.danger || '#E95BB0'} stopOpacity="0.08" />
                        <Stop offset="1" stopColor={colors.status.danger || '#E95BB0'} stopOpacity="0.01" />
                    </LinearGradient>
                    <LinearGradient id="accentGradPink" x1="0" y1="0" x2="1" y2="1">
                        <Stop offset="0" stopColor={colors.status.warning} stopOpacity="0.15" />
                        <Stop offset="1" stopColor={colors.status.warning} stopOpacity="0.03" />
                    </LinearGradient>
                </Defs>

                {/* Big soft background circle perfectly centered */}
                <Circle cx="50" cy="50" r="42" fill="url(#bgGradPink)" />

                {/* Abstract upward chart polygon */}
                <Polygon points="20,70 40,50 60,65 85,25 90,30 60,75 40,60 25,75" fill={colors.status.danger || '#E95BB0'} fillOpacity="0.1" />

                {/* Floating data particles */}
                <Circle cx="70" cy="15" r="3" fill={colors.status.danger || '#E95BB0'} fillOpacity="0.4" />
                <Circle cx="15" cy="40" r="2" fill={colors.status.warning} fillOpacity="0.5" />
                <Circle cx="85" cy="65" r="4" fill={colors.status.info || '#3BC3D0'} fillOpacity="0.3" />
            </Svg>

            {/* Foreground Icons */}
            {/* Top left icon */}
            <Animated.View entering={FadeInUp.delay(100).springify().damping(14)} style={[styles.iconFloat, { top: '25%', left: '15%' }]}>
                <View style={[styles.iconCircle, { backgroundColor: colors.bg.elevated, borderColor: colors.border.subtle }]}>
                    <MapPinLine size={24} color={colors.status.warning} weight="duotone" />
                </View>
            </Animated.View>

            {/* Center massive icon properly centered against width=64 height=64 */}
            <Animated.View entering={FadeInUp.delay(200).springify().damping(14)} style={[styles.iconFloat, { top: '50%', left: '50%', marginLeft: -32, marginTop: -32 }]}>
                <View style={[styles.mainCard, { backgroundColor: colors.bg.primary, borderColor: colors.status.danger || '#E95BB0' }]}>
                    <Lightbulb size={40} color={colors.status.danger || '#E95BB0'} weight="fill" />
                </View>
            </Animated.View>

            {/* Bottom left icon */}
            <Animated.View entering={FadeInUp.delay(300).springify().damping(14)} style={[styles.iconFloat, { top: '65%', left: '20%' }]}>
                <View style={[styles.iconCircleSmall, { backgroundColor: colors.bg.elevated, borderColor: colors.status.success }]}>
                    <TrendUp size={20} color={colors.status.success} weight="bold" />
                </View>
            </Animated.View>

            {/* Bottom right icon */}
            <Animated.View entering={FadeInUp.delay(400).springify().damping(14)} style={[styles.iconFloat, { top: '60%', right: '15%' }]}>
                <View style={[styles.iconCircleSmall, { backgroundColor: colors.bg.elevated, borderColor: colors.status.info || '#3BC3D0' }]}>
                    <BellRinging size={18} color={colors.status.info || '#3BC3D0'} weight="duotone" />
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
        width: 48,
        height: 48,
        borderRadius: 24,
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
        width: 64,
        height: 64,
        borderRadius: 32,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.15,
        shadowRadius: 16,
        elevation: 8,
    },
});
