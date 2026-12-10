export interface Env {
  FIREBASE_PROJECT_ID: string;
  APP_ORIGINS: string;
  APP_URL: string;
  WORKER_URL: string;
  PLATFORM_FEE_BPS?: string;
  PRICE_PRO_MONTH?: string;
  PRICE_PRO_YEAR?: string;
  PRICE_TEAM_MONTH?: string;
  PRICE_TEAM_YEAR?: string;

  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  STRIPE_CONNECT_WEBHOOK_SECRET?: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
  SECRETS_KEY: string;

  /** Local development only: talk to the Firestore emulator. */
  FIRESTORE_EMULATOR_HOST?: string;
  /** Local development only: accept the Auth emulator's unsigned ID tokens. Never set in production. */
  INSECURE_EMULATOR_AUTH?: string;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}
