import { runControlCommand } from "../control-shared";

export async function PUT() {
  return runControlCommand("PUT", "/me/player/pause");
}

