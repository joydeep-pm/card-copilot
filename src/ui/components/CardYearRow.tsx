import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useSetCardAnniversary } from '@/hooks/useCardYear';
import { formatCardYear, parseAnniversary, type CardYearSetting } from '@/milestone/cardYear';
import { ScalePressable } from '@/ui/design-system/pressables';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';

interface CardYearRowProps {
  userCardId: number;
  cardName: string;
  anniversary: CardYearSetting;
  /** Lets the screen keep the field and its button above the keyboard. */
  onEditing?: (panel: View | null) => void;
}

/** Asks for the card's issue date, which the bank's milestone year is counted from. */
export function CardYearRow({ userCardId, cardName, anniversary, onEditing }: CardYearRowProps) {
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);
  const save = useSetCardAnniversary();
  const panelRef = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (anniversary === undefined) return null;

  const text = digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
  const close = () => {
    setOpen(false);
    setDigits('');
    setError(null);
  };
  const handleSave = () => {
    const parsed = parseAnniversary(text);
    if (!parsed) {
      setError('Enter a day and month, like 15/03.');
      return;
    }
    save.mutate(
      { userCardId, anniversary: parsed },
      { onSuccess: close, onError: () => setError('The date could not be saved. Please try again.') }
    );
  };

  if (anniversary && !open) {
    return (
      <View style={s.savedRow}>
        <View style={s.savedText}>
          <Text style={s.body}>Card year: {formatCardYear(anniversary)}</Text>
          <Text style={s.hint}>Check that the spend below is from this period.</Text>
        </View>
        <ScalePressable
          onPress={() => setOpen(true)}
          style={s.neutralButton}
          hapticStyle="light"
          accessibilityRole="button"
          accessibilityLabel={`Change issue date for ${cardName}`}
        >
          <Text style={s.neutralText}>Change</Text>
        </ScalePressable>
      </View>
    );
  }

  return (
    <View ref={panelRef} style={s.panel}>
      <Text style={s.title}>When was this card issued?</Text>
      <Text style={s.body}>
        The bank counts yearly spend from this date, not from 1 January. We need it to show the days left.
      </Text>
      <View style={s.inputRow}>
        <TextInput
          value={text}
          onChangeText={(value) => {
            setDigits(value.replace(/\D/g, '').slice(0, 4));
            setError(null);
          }}
          onFocus={() => onEditing?.(panelRef.current)}
          keyboardType="number-pad"
          placeholder="DD/MM"
          placeholderTextColor={colors.text.muted}
          style={s.input}
          accessibilityLabel={`Issue day and month for ${cardName}`}
        />
        <ScalePressable
          onPress={handleSave}
          disabled={save.isPending}
          style={s.primaryButton}
          hapticStyle="medium"
          accessibilityRole="button"
          accessibilityLabel={`Save issue date for ${cardName}`}
        >
          <Text style={s.primaryText}>{save.isPending ? 'Saving...' : 'Save date'}</Text>
        </ScalePressable>
        {anniversary ? (
          <ScalePressable onPress={close} style={s.neutralButton} hapticStyle="light" accessibilityRole="button">
            <Text style={s.neutralText}>Cancel</Text>
          </ScalePressable>
        ) : null}
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}
    </View>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    panel: {
      gap: 8,
      padding: 14,
      marginBottom: 10,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.surface.card,
    },
    savedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
    savedText: { flex: 1, gap: 2 },
    title: { color: c.text.primary, fontSize: 14, fontFamily: 'Satoshi-Bold' },
    body: { color: c.text.secondary, fontSize: 13, lineHeight: 18, fontFamily: 'Satoshi-Regular' },
    hint: { color: c.text.muted, fontSize: 12, fontFamily: 'Satoshi-Regular' },
    error: { color: c.status.danger, fontSize: 12, fontFamily: 'Satoshi-Medium' },
    inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    input: {
      flex: 1,
      color: c.text.primary,
      backgroundColor: c.bg.elevated,
      borderColor: c.border.default,
      borderWidth: 1,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
      fontSize: 15,
      fontFamily: 'Satoshi-Medium',
    },
    primaryButton: {
      backgroundColor: c.accent.primary,
      borderRadius: 12,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    primaryText: { color: c.text.inverse, fontSize: 13, fontFamily: 'Satoshi-Bold' },
    neutralButton: {
      borderColor: c.border.default,
      borderWidth: 1,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    neutralText: { color: c.text.primary, fontSize: 13, fontFamily: 'Satoshi-Bold' },
  });
}
