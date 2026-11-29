import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from "firebase/auth";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { authErrorKey, isRealUser, useAuth } from "../../auth/AuthProvider.tsx";
import { auth } from "../../firebase.ts";
import { AuthShell } from "../../layout/AuthShell.tsx";
import { Button, ErrorNote, TextField } from "../../ui/index.tsx";

function GoogleButton({ onError, onDone }: { onError: (k: string) => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="my-6 flex items-center gap-3 text-sm text-muted">
        <span className="h-px flex-1 bg-line" />
        {t("auth.or")}
        <span className="h-px flex-1 bg-line" />
      </div>
      <Button
        variant="secondary"
        className="w-full"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await signInWithPopup(auth, new GoogleAuthProvider());
            onDone();
          } catch (e) {
            onError(authErrorKey(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <svg aria-hidden viewBox="0 0 48 48" className="size-[18px]">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.74 7.18l7.73 6C44.43 37.93 46.98 31.7 46.98 24.55Z" />
          <path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a23.9 23.9 0 0 0 0 21.56l7.98-6.19Z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.14 1.44-4.88 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
        </svg>
        {t("auth.google")}
      </Button>
    </>
  );
}

/** Where to go after signing in/up: ?next=… (in-app paths only, no open redirect). */
function useNext(fallback: string) {
  const [params] = useSearchParams();
  const next = params.get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

function useAfterAuth(fallback = "/console") {
  const navigate = useNavigate();
  const target = useNext(fallback);
  return () => navigate(target, { replace: true });
}

/** Keep ?next= when switching between sign-in and sign-up. */
function useWithNext(path: string) {
  const [params] = useSearchParams();
  const next = params.get("next");
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

export function SignIn() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const done = useAfterAuth();
  const next = useNext("/console");
  const signUpLink = useWithNext("/signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (isRealUser(user)) return <Navigate to={next} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      done();
    } catch (err) {
      setError(authErrorKey(err));
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!email.trim()) {
      setError("auth.errors.invalidEmail");
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfo(t("auth.resetSent"));
      setError(null);
    } catch (err) {
      setError(authErrorKey(err));
    }
  }

  return (
    <AuthShell
      eyebrow={t("auth.signInEyebrow")}
      title={t("auth.signInTitle")}
      intro={t("auth.signInIntro")}
      footer={
        <>
          {t("auth.noAccount")}{" "}
          <Link to={signUpLink} className="font-semibold text-leaf hover:underline">
            {t("auth.signUp")}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField label={t("auth.email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField
          label={t("auth.password")}
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <ErrorNote>{t(error)}</ErrorNote>}
        {info && <p className="text-sm text-emerald-700 dark:text-emerald-400">{info}</p>}
        <Button type="submit" className="w-full" loading={busy}>
          {t("auth.signIn")}
        </Button>
        <button type="button" onClick={reset} className="w-full text-center text-sm text-muted hover:text-leaf hover:underline">
          {t("auth.forgot")}
        </button>
      </form>
      <GoogleButton onError={setError} onDone={done} />
    </AuthShell>
  );
}

export function SignUp() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const done = useAfterAuth("/start");
  const next = useNext("/start");
  const signInLink = useWithNext("/login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (isRealUser(user) && !busy) return <Navigate to={next} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      setError("auth.errors.weakPassword");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() });
      done();
    } catch (err) {
      setError(authErrorKey(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      eyebrow={t("auth.signUpEyebrow")}
      title={t("auth.signUpTitle")}
      intro={t("auth.signUpIntro")}
      footer={
        <>
          {t("auth.haveAccount")}{" "}
          <Link to={signInLink} className="font-semibold text-leaf hover:underline">
            {t("auth.signIn")}
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField label={t("auth.name")} autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
        <TextField label={t("auth.email")} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField
          label={t("auth.password")}
          type="password"
          autoComplete="new-password"
          hint={t("auth.passwordHint")}
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <ErrorNote>{t(error)}</ErrorNote>}
        <Button type="submit" className="w-full" loading={busy}>
          {t("auth.signUp")}
        </Button>
      </form>
      <GoogleButton onError={setError} onDone={done} />
    </AuthShell>
  );
}
