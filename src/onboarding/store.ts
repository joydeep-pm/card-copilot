import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const ONBOARDING_TOTAL_STEPS = 4;

interface OnboardingState {
  hasCompletedOnboarding: boolean;
  onboardingUserId: string | null;
  currentStep: number; // 1 = welcome, 2 = profile-setup, 3 = add-cards, 4 = tutorial
  cardsAddedCount: number;
  completeOnboarding: (userId?: string) => void;
  syncForUser: (userId: string) => void;
  setStep: (step: number) => void;
  setCardsAddedCount: (count: number) => void;
  reset: () => void;
}

const initialState = {
  hasCompletedOnboarding: false,
  onboardingUserId: null as string | null,
  currentStep: 1,
  cardsAddedCount: 0,
};

export const useOnboardingStore = create<OnboardingState>()(
  persist(
    (set) => ({
      ...initialState,
      completeOnboarding: (userId?: string) =>
        set({
          hasCompletedOnboarding: true,
          onboardingUserId: userId ?? null,
          currentStep: 4,
        }),
      syncForUser: (userId: string) =>
        set((state) => {
          if (state.onboardingUserId === userId) {
            return state;
          }

          // New signed-in user: reset onboarding progress for this user.
          return {
            ...initialState,
            onboardingUserId: userId,
          };
        }),
      setStep: (step: number) => set({ currentStep: step }),
      setCardsAddedCount: (count: number) => set({ cardsAddedCount: count }),
      reset: () => set(initialState),
    }),
    {
      name: 'onboarding-store',
      storage: createJSONStorage(() => AsyncStorage),
      version: 3,
      migrate: (persisted: any, version: number) => {
        if (version < 2) {
          // Existing users on old 3-step flow: if they completed onboarding, keep that.
          // Otherwise reset to step 1 so they see the new flow.
          if (persisted?.hasCompletedOnboarding) {
            return { ...persisted, currentStep: 4, onboardingUserId: null };
          }
          return { ...initialState };
        }
        if (version < 3) {
          return {
            ...persisted,
            onboardingUserId: persisted?.onboardingUserId ?? null,
          };
        }
        return persisted;
      },
    }
  )
);
