/** Waits for the program that runs workflows, while RightPlace asks the person and downloads it. */

export interface ProgramState {
  state: string;
  /** Of the download, from 0 to 1. */
  part: number | null;
  /** RightPlace's question stands in front of the person. */
  asked: boolean;
}

/** `ask`: RightPlace puts its question to the person. Only right after a press. */
export type Program = (ask: boolean) => Promise<ProgramState>;

const LOOK_MS = 700;
/** Nobody answers a question for longer, and "Not now" is not told to an Applet. */
const LOOKS = 850;

export interface Getting {
  /** `asked`: the person has to choose. `coming`: it is being downloaded. `idle`: the button is offered. */
  state: "idle" | "asked" | "coming" | "failed" | "elsewhere";
  part: number | null;
}

/**
 * Follows it until it is there (true), or until it can not come this way (false). `isComing`: the download runs
 * already, so nobody is asked.
 */
export async function getProgram(
  program: Program, isComing: boolean, tell: (now: Getting) => void, isLeft: () => boolean,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<boolean> {
  let hasCome = isComing;
  for (let look = 0; look < LOOKS && !isLeft(); look++) {
    let now: ProgramState;
    try {
      now = await program(look === 0 && !isComing);
    } catch {
      // This says nothing about the program, unless nobody was asked yet.
      if (look === 0) break;
      await wait(LOOK_MS);
      continue;
    }
    if (isLeft()) return false;
    if (now.state === "ready") return true;
    if (now.state === "downloading") {
      hasCome = true;
      tell({ state: "coming", part: now.part });
    } else if (hasCome) {
      // It was coming, and is not any more: stopped by the person, or it failed.
      tell({ state: now.state === "failed" ? "failed" : "idle", part: null });
      return false;
    } else if (look === 0) {
      if (!now.asked) return tell({ state: "elsewhere", part: null }), false;
      tell({ state: "asked", part: null });
    }
    await wait(LOOK_MS);
  }
  if (!isLeft()) tell({ state: "idle", part: null });
  return false;
}
