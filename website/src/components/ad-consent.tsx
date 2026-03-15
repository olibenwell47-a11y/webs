"use client";

import {
  createContext,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

type AdConsentState = "unknown" | "granted" | "denied";

type AdConsentContextValue = {
  state: AdConsentState;
  grant: () => void;
  deny: () => void;
  reset: () => void;
};

const STORAGE_KEY = "public-ad-consent";
const CONSENT_EVENT = "public-ad-consent-change";

const AdConsentContext = createContext<AdConsentContextValue | null>(null);

function readStoredConsent(): AdConsentState {
  if (typeof window === "undefined") {
    return "unknown";
  }

  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored === "granted" || stored === "denied") {
    return stored;
  }

  return "unknown";
}

export function AdConsentProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore<AdConsentState>(
    (callback) => {
      if (typeof window === "undefined") {
        return () => undefined;
      }

      const handleChange = () => callback();
      window.addEventListener("storage", handleChange);
      window.addEventListener(CONSENT_EVENT, handleChange);
      return () => {
        window.removeEventListener("storage", handleChange);
        window.removeEventListener(CONSENT_EVENT, handleChange);
      };
    },
    readStoredConsent,
    (): AdConsentState => "unknown",
  );

  const value = useMemo<AdConsentContextValue>(
    () => ({
      state,
      grant: () => {
        window.localStorage.setItem(STORAGE_KEY, "granted");
        window.dispatchEvent(new Event(CONSENT_EVENT));
      },
      deny: () => {
        window.localStorage.setItem(STORAGE_KEY, "denied");
        window.dispatchEvent(new Event(CONSENT_EVENT));
      },
      reset: () => {
        window.localStorage.removeItem(STORAGE_KEY);
        window.dispatchEvent(new Event(CONSENT_EVENT));
      },
    }),
    [state],
  );

  return <AdConsentContext.Provider value={value}>{children}</AdConsentContext.Provider>;
}

export function useAdConsent(): AdConsentContextValue {
  const context = useContext(AdConsentContext);
  if (!context) {
    throw new Error("useAdConsent must be used inside AdConsentProvider.");
  }
  return context;
}

export function AdConsentBanner() {
  const { state, grant, deny } = useAdConsent();

  if (state !== "unknown") {
    return null;
  }

  return (
    <aside className="consent-banner" aria-label="Advertising consent">
      <div>
        <p className="consent-title">Advertising on public pages is optional.</p>
        <p className="consent-copy">
          The site can load ads on public informational pages only. The synchronized
          player stays ad-free. Choose whether public-page ad scripts may run.
        </p>
      </div>
      <div className="consent-actions">
        <button className="btn-secondary" type="button" onClick={deny}>
          Decline Ads
        </button>
        <button className="btn-primary" type="button" onClick={grant}>
          Allow Ads
        </button>
      </div>
    </aside>
  );
}
