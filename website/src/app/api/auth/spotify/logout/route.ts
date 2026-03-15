import { NextResponse } from "next/server";

import { clearSpotifySession } from "@/lib/spotify-auth";
import { getBaseUrl } from "@/lib/app-url";

export async function GET(request: Request) {
  await clearSpotifySession();
  return NextResponse.redirect(`${getBaseUrl(request)}/?disconnected=1`);
}

