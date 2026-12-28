import { initializeGT } from "gt-i18n";

let initPromise: Promise<void> | undefined;

/**
 * Upstream @t3tools/client-runtime formats error details with gt-i18n's mSource,
 * which throws if initializeGT() has not run before Connection.layer starts.
 */
export function ensureI18nInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = Promise.resolve(initializeGT({ defaultLocale: "en" })).then(() => undefined);
  }
  return initPromise;
}
