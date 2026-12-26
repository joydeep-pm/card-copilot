import { create } from 'zustand';

export interface User {
  id: string; // Google ID
  dbId: number; // Database user ID for queries
  email: string;
  displayName: string;
  photoUrl?: string;
}

interface AuthState {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  setUser: (user: User | null) => void;
  setLoading: (loading: boolean) => void;
  signOut: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isLoading: true,
  isAuthenticated: false,
  setUser: (user) => set({
    user,
    isAuthenticated: !!user,
    isLoading: false,
  }),
  setLoading: (isLoading) => set({ isLoading }),
  signOut: () => set({
    user: null,
    isAuthenticated: false,
  }),
}));
