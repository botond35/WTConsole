import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { auth } from "../firebase.ts";

interface AuthState {
  /** undefined while Firebase restores the session */
  user: User | null | undefined;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({ user: undefined, signOut: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(
    () =>
      onAuthStateChanged(auth, async (u) => {
        if (u) {
          // A saved login whose account no longer exists (deleted, or local
          // emulator data was reset) can't refresh its token: Firestore then
          // retries forever with 400 errors. Sign it out instead.
          try {
            await u.getIdToken();
          } catch (e) {
            const code = (e as { code?: string }).code ?? "";
            if (["auth/invalid-refresh-token", "auth/user-token-expired", "auth/user-not-found", "auth/user-disabled", "auth/invalid-user-token"].includes(code)) {
              await fbSignOut(auth);
              return; // onAuthStateChanged fires again with null
            }
          }
        }
        setUser(u);
      }),
    [],
  );
  return <AuthContext.Provider value={{ user, signOut: () => fbSignOut(auth) }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

/** A signed-in account (anonymous booking sessions don't count). */
export function isRealUser(user: User | null | undefined): user is User {
  return !!user && !user.isAnonymous;
}

export function authErrorKey(err: unknown): string {
  const code = (err as { code?: string }).code ?? "";
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(code)) return "auth.errors.invalid";
  if (code === "auth/email-already-in-use") return "auth.errors.emailInUse";
  if (code === "auth/weak-password") return "auth.errors.weakPassword";
  if (code === "auth/invalid-email") return "auth.errors.invalidEmail";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return "auth.errors.popupClosed";
  if (code === "auth/network-request-failed") return "auth.errors.network";
  return "common.error";
}
