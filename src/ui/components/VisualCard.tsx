import { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CreditCard } from 'phosphor-react-native';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';

export interface VisualCardProps {
    cardName: string;
    issuer: string;
    network?: string | null;
    last4Digits?: string | null;
    style?: any;
}

const CARD_STYLES: Record<string, { colors: readonly [string, string, ...string[]]; text: string; icon: string }> = {
    // HDFC
    'infinia': { colors: ['#232526', '#090A0F'], text: '#E5C07B', icon: '#E5C07B' },
    'diners club black': { colors: ['#1A1A1E', '#000000'], text: '#F2F2F7', icon: '#F2F2F7' },
    'regalia': { colors: ['#1F2937', '#0F172A'], text: '#FFFFFF', icon: '#E2E8F0' },
    'millennia': { colors: ['#1E3A8A', '#082F49'], text: '#FFFFFF', icon: '#BFDBFE' },
    'swiggy': { colors: ['#EA580C', '#9A3412'], text: '#FFFFFF', icon: '#FFEDD5' },
    // ICICI
    'emeralde': { colors: ['#064E3B', '#022C22'], text: '#FDE047', icon: '#FDE047' },
    'sapphiro': { colors: ['#1E3A8A', '#0B1D4B'], text: '#E0E7FF', icon: '#E0E7FF' },
    'rubyx': { colors: ['#991B1B', '#450A0A'], text: '#FEE2E2', icon: '#FEE2E2' },
    'amazon': { colors: ['#111827', '#030712'], text: '#F59E0B', icon: '#F59E0B' },
    // SBI
    'elite': { colors: ['#0F172A', '#020617'], text: '#CBD5E1', icon: '#CBD5E1' },
    'cashback': { colors: ['#312E81', '#1E1B4B'], text: '#A5B4FC', icon: '#A5B4FC' },
    'simplyclick': { colors: ['#475569', '#1E293B'], text: '#F8FAFC', icon: '#F8FAFC' },
    // Axis
    'magnus': { colors: ['#831843', '#4C0519'], text: '#FBCFE8', icon: '#FBCFE8' },
    'atlas': { colors: ['#334155', '#0F172A'], text: '#E2E8F0', icon: '#E2E8F0' },
    'ace': { colors: ['#27272A', '#000000'], text: '#FFFFFF', icon: '#FFFFFF' },
    'flipkart': { colors: ['#1D4ED8', '#1E3A8A'], text: '#FDE047', icon: '#FDE047' },
    // Amex
    'platinum': { colors: ['#94A3B8', '#475569'], text: '#0F172A', icon: '#0F172A' },
    'gold': { colors: ['#EAB308', '#A16207'], text: '#422006', icon: '#422006' },
    'smartearn': { colors: ['#0D9488', '#0F766E'], text: '#CCFBF1', icon: '#CCFBF1' },
};

function getCardStyle(cardName: string) {
    const name = cardName.toLowerCase();
    for (const [key, val] of Object.entries(CARD_STYLES)) {
        if (name.includes(key)) return val;
    }
    return { colors: ['#374151', '#111827'] as readonly [string, string], text: '#F3F4F6', icon: '#F3F4F6' };
}

export function VisualCard({ cardName, issuer, network, last4Digits, style }: VisualCardProps) {
    const colors = useColors();
    const { mode } = useTheme();
    const isLight = mode === 'light';
    const s = useMemo(() => createStyles(colors, isLight), [colors, isLight]);
    const cardStyle = useMemo(() => getCardStyle(cardName), [cardName]);

    return (
        <View style={[s.container, style]}>
            <LinearGradient
                colors={cardStyle.colors}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={s.gradient}
            />
            {/* Glass highlight overlay */}
            <LinearGradient
                colors={['rgba(255,255,255,0.2)', 'rgba(255,255,255,0.0)', 'rgba(255,255,255,0.0)']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={s.glassOverlay}
            />
            <View style={s.content}>
                <View style={s.headerRow}>
                    <Text style={[s.issuerText, { color: cardStyle.text }]}>{issuer}</Text>
                    {network?.toLowerCase().includes('visa') ? (
                        <Text style={[s.logoText, { color: cardStyle.icon }]}>VISA</Text>
                    ) : network?.toLowerCase().includes('mastercard') ? (
                        <View style={s.mcLogo}>
                            <View style={[s.mcCircle, { backgroundColor: '#EB001B', opacity: 0.95 }]} />
                            <View style={[s.mcCircle, { backgroundColor: '#F79E1B', marginLeft: -6, opacity: 0.95 }]} />
                        </View>
                    ) : (
                        <CreditCard size={20} color={cardStyle.icon} weight="fill" />
                    )}
                </View>
                <View style={s.footerRow}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text numberOfLines={1} style={[s.cardName, { color: cardStyle.text }]}>
                            {cardName}
                        </Text>
                        <Text style={[s.cardTypeLabel, { color: cardStyle.text }]}>CREDIT</Text>
                    </View>
                    {last4Digits && (
                        <View style={s.chipRow}>
                            <View style={s.contactlessChips}>
                                <View style={[s.chipDot, { backgroundColor: cardStyle.icon }]} />
                                <View style={[s.chipDot, { backgroundColor: cardStyle.icon }]} />
                                <View style={[s.chipDot, { backgroundColor: cardStyle.icon }]} />
                            </View>
                            <Text style={[s.last4, { color: cardStyle.text }]}>
                                {last4Digits}
                            </Text>
                        </View>
                    )}
                </View>
            </View>
        </View>
    );
}

function createStyles(c: ThemeColors, isLight: boolean) {
    return StyleSheet.create({
        container: {
            width: '100%',
            aspectRatio: 1.586, // Standard credit card ratio
            borderRadius: 18,
            overflow: 'hidden',
            borderWidth: 1,
            borderColor: isLight ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.12)',
            shadowColor: '#0B1220',
            shadowOpacity: isLight ? 0.08 : 0.4,
            shadowRadius: 20,
            shadowOffset: { width: 0, height: 10 },
            elevation: 4,
            backgroundColor: c.surface.card,
        },
        gradient: {
            ...StyleSheet.absoluteFillObject,
        },
        glassOverlay: {
            ...StyleSheet.absoluteFillObject,
        },
        content: {
            flex: 1,
            padding: 16,
            justifyContent: 'space-between',
        },
        headerRow: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
        },
        issuerText: {
            fontSize: 12,
            fontFamily: 'Satoshi-Bold',
            letterSpacing: 0.5,
            textTransform: 'uppercase',
            opacity: 0.8,
        },
        logoText: {
            fontSize: 18,
            fontFamily: 'Satoshi-Black',
            fontStyle: 'italic',
            letterSpacing: 1,
            opacity: 0.9,
        },
        mcLogo: {
            flexDirection: 'row',
            alignItems: 'center',
        },
        mcCircle: {
            width: 20,
            height: 20,
            borderRadius: 10,
        },
        footerRow: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
        },
        cardName: {
            fontSize: 15,
            fontFamily: 'Satoshi-Black',
            marginBottom: 2,
            letterSpacing: 0.2,
        },
        cardTypeLabel: {
            fontSize: 8,
            fontFamily: 'Satoshi-Bold',
            letterSpacing: 1.5,
            opacity: 0.6,
        },
        chipRow: {
            alignItems: 'flex-end',
            gap: 6,
        },
        contactlessChips: {
            flexDirection: 'row',
            gap: 2,
            opacity: 0.5,
        },
        chipDot: {
            width: 4,
            height: 4,
            borderRadius: 2,
        },
        last4: {
            fontSize: 14,
            fontFamily: 'Satoshi-Black',
            letterSpacing: 2,
            opacity: 0.9,
        },
    });
}

