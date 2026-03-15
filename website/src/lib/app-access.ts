function isEnabledFlag(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

export function isSyncAppPublicAccessEnabled(): boolean {
  const vercelEnv = process.env.VERCEL_ENV?.trim().toLowerCase();
  if (vercelEnv === "preview" || vercelEnv === "development") {
    return true;
  }

  if (vercelEnv === "production") {
    return isEnabledFlag(process.env.ENABLE_SYNC_APP_PUBLIC_ACCESS);
  }

  if (process.env.NODE_ENV !== "production") {
    return true;
  }

  return isEnabledFlag(process.env.ENABLE_SYNC_APP_PUBLIC_ACCESS);
}
