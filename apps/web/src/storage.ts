/** Cloud Storage, imported only by the page editor so it stays out of the public bundle. */
import { connectStorageEmulator, getStorage } from "firebase/storage";
import { app, usingEmulators } from "./firebase.ts";

export const storage = getStorage(app);
if (usingEmulators) connectStorageEmulator(storage, "127.0.0.1", Number(import.meta.env.VITE_STORAGE_EMULATOR_PORT || 9199));
