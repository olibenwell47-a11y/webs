function isEnabledFlag(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

export function isYouTubeSearchFallbackEnabled(): boolean {
  return isEnabledFlag(process.env.ENABLE_YOUTUBE_SEARCH_FALLBACK);
}
