import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";

const env = import.meta.env;

/** In `npm run dev` we talk to the local emulators unless explicitly disabled. */
export const usingEmulators = env.DEV && env.VITE_USE_EMULATORS !== "false";

const config = usingEmulators
  ? { apiKey: "demo-key", authDomain: "localhost", projectId: "demo-wtconsole", storageBucket: "demo-wtconsole.appspot.com", appId: "demo" }
  : {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      appId: env.VITE_FIREBASE_APP_ID,
    };

export const app = initializeApp(config);

if (!usingEmulators && env.VITE_APPCHECK_SITE_KEY) {
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(env.VITE_APPCHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
}

export const auth = getAuth(app);
export const db = initializeFirestore(app, {
  localCache: usingEmulators ? undefined : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

if (usingEmulators) {
  // Ports from firebase.json; overridable (VITE_*_EMULATOR_PORT) to run a second, separate set.
  connectAuthEmulator(auth, `http://127.0.0.1:${env.VITE_AUTH_EMULATOR_PORT || 9099}`, { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", Number(env.VITE_FIRESTORE_EMULATOR_PORT || 8080));
}

export const PUBLIC_ORIGIN: string = env.VITE_PUBLIC_ORIGIN || window.location.origin;
