"use client";

import { useEffect, useRef } from "react";
import Script from "next/script";

import { useAdConsent } from "./ad-consent";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

type PublicAdSlotProps = {
  slot: string;
  title: string;
  description: string;
};

const ADSENSE_CLIENT_ID = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID?.trim() ?? "";

export default function PublicAdSlot({
  slot,
  title,
  description,
}: PublicAdSlotProps) {
  const { state } = useAdConsent();
  const adRef = useRef<HTMLModElement | null>(null);

  useEffect(() => {
    if (state !== "granted" || !ADSENSE_CLIENT_ID || !adRef.current) {
      return;
    }

    if (adRef.current.dataset.loaded === "true") {
      return;
    }

    try {
      window.adsbygoogle = window.adsbygoogle ?? [];
      window.adsbygoogle.push({});
      adRef.current.dataset.loaded = "true";
    } catch {
      adRef.current.dataset.loaded = "error";
    }
  }, [state]);

  const showPlaceholder = state !== "granted" || !ADSENSE_CLIENT_ID;

  return (
    <section className="public-ad-slot" aria-label={title}>
      {state === "granted" && ADSENSE_CLIENT_ID ? (
        <Script
          id="adsense-sdk"
          async
          crossOrigin="anonymous"
          src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT_ID}`}
          strategy="afterInteractive"
        />
      ) : null}
      <div className="public-ad-copy">
        <p className="marketing-eyebrow">Advertising</p>
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
      {showPlaceholder ? (
        <div className="public-ad-placeholder">
          {state === "granted"
            ? "Set NEXT_PUBLIC_ADSENSE_CLIENT_ID to activate this slot."
            : "Ads stay disabled here until the visitor opts in."}
        </div>
      ) : (
        <ins
          ref={adRef}
          className="adsbygoogle public-ad-ins"
          data-ad-client={ADSENSE_CLIENT_ID}
          data-ad-format="auto"
          data-ad-slot={slot}
          data-full-width-responsive="true"
        />
      )}
    </section>
  );
}
