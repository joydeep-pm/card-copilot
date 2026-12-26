import { useMemo } from 'react';
import { Modal, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CardBrowser } from './CardBrowser';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';

interface AddCardModalProps {
  visible: boolean;
  onClose: () => void;
  onAddCard: (cardDbId: number) => void;
}

export function AddCardModal({ visible, onClose, onAddCard }: AddCardModalProps) {
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);

  const handleSelectCard = (cardDbId: number) => {
    onAddCard(cardDbId);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={s.container}>
        <CardBrowser onSelectCard={handleSelectCard} onClose={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.bg.primary,
    },
  });
}
