import * as Haptics from 'expo-haptics';

export type MotionHapticEvent =
  | 'selection'
  | 'milestoneTracked'
  | 'favoriteToggled'
  | 'error';

const HAPTIC_BY_EVENT: Record<MotionHapticEvent, Haptics.NotificationFeedbackType | Haptics.ImpactFeedbackStyle> = {
  selection: Haptics.ImpactFeedbackStyle.Light,
  milestoneTracked: Haptics.NotificationFeedbackType.Success,
  favoriteToggled: Haptics.ImpactFeedbackStyle.Light,
  error: Haptics.NotificationFeedbackType.Error,
};

function isNotificationType(value: Haptics.NotificationFeedbackType | Haptics.ImpactFeedbackStyle): value is Haptics.NotificationFeedbackType {
  return (
    value === Haptics.NotificationFeedbackType.Success ||
    value === Haptics.NotificationFeedbackType.Warning ||
    value === Haptics.NotificationFeedbackType.Error
  );
}

export async function triggerMotionHaptic(event: MotionHapticEvent): Promise<void> {
  const mapped = HAPTIC_BY_EVENT[event];

  try {
    if (isNotificationType(mapped)) {
      await Haptics.notificationAsync(mapped);
      return;
    }

    await Haptics.impactAsync(mapped);
  } catch {
    // Haptics are non-critical; ignore failures.
  }
}
