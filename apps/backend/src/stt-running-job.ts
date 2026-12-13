import type { PrismaClient } from "@prisma/client";
import type { Readable } from "node:stream";
import { bindRunningExecution, type Dispatch } from "./nlu-running-job.js";
import { stillAuthorized } from "./nlu-text-turn.js";
import { parseSttOutput, type WavTranscription } from "./stt-python-worker.js";

const unavailable={status:"unavailable"} as const;

/** Open the RAM-backed stream only once the active STT lease and selected
 * account scope are verified. The caller owns any ingress before this point. */
export function bindRunningStt(
  db:PrismaClient,dispatch:Dispatch,accessToken:string,openAudio:()=>Readable,
  transcribe:WavTranscription,clock:()=>Date,
) {
  return bindRunningExecution(db,dispatch,"STT",async job=>{
    if (!(await stillAuthorized(db,accessToken,job,clock))) return unavailable;
    const audio=openAudio();
    try {
      const response=await transcribe(audio,{
        deadline:job.deadline,signal:job.signal,isCurrent:job.isCurrent,
      });
      if (!(await stillAuthorized(db,accessToken,job,clock))) return unavailable;
      return parseSttOutput(response);
    } finally {
      audio.destroy();
    }
  });
}
