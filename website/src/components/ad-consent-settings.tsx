"use client";

import { useAdConsent } from "./ad-consent";

export default function AdConsentSettings() {
  const { state, grant, deny, reset } = useAdConsent();

  return (
    <div className="consent-settings">
      <p className="consent-settings-label">
        Ads on public pages:{" "}
        <strong>
          {state === "granted"
            ? "Allowed"
            : state === "denied"
              ? "Declined"
              : "Not chosen"}
        </strong>
      </p>
      <div className="consent-settings-actions">
        <button className="btn-secondary" type="button" onClick={grant}>
          Allow
        </button>
        <button className="btn-secondary" type="button" onClick={deny}>
          Decline
        </button>
        <button className="btn-secondary" type="button" onClick={reset}>
          Reset
        </button>
      </div>
    </div>
  );
}
