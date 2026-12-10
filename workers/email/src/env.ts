export interface Env {
  FIREBASE_PROJECT_ID: string;
  MAIL_FROM: string;
  APP_URL: string;
  WORKER_URL: string;
  /** "1" = log the emails instead of sending them. */
  DRY_RUN?: string;

  RESEND_API_KEY?: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
  UNSUBSCRIBE_SECRET: string;

  /** Local development only: talk to the Firestore emulator. */
  FIRESTORE_EMULATOR_HOST?: string;
}
