import { runControlCommand } from "../control-shared";

export async function POST() {
  return runControlCommand("POST", "/me/player/next");
}

