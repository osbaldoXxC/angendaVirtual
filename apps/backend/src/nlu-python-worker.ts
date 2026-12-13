import { spawn } from "node:child_process";
import { isAbsolute } from "node:path";

/** Private server-side inference only. The coordinator owns admission, the
 * original deadline and the slot. Cancellation is complete only after close. */
export interface NluExecution {
  readonly deadline: number;
  readonly signal: AbortSignal;
  isCurrent(): Promise<boolean>;
}
export type TextInference = (text: string, execution: NluExecution) => Promise<unknown>;

export async function currentExecution(execution: NluExecution): Promise<boolean> {
  const live = () => !execution.signal.aborted && Number.isSafeInteger(execution.deadline) &&
    execution.deadline > Date.now() && execution.deadline - Date.now() <= 60000;
  try { return live() && await execution.isCurrent() === true && live(); }
  catch { return false; }
}

/** Configured once by the trusted host. No executable, path, environment,
 * model selector, token, actor or confirmation is taken from an utterance. */
export function pythonTextInference(executable: string, source: string, localAppData: string): TextInference {
  if (![executable,source,localAppData].every(isAbsolute)) throw new Error("Absolute server paths required");
  return async (text,execution) => {
    if (typeof text !== "string" || text.length > 1024 || Array.from(text).length > 512 ||
        !text.trim() || !(await currentExecution(execution))) return null;
    const response = await new Promise<unknown>((resolve) => {
      const child = spawn(executable, ["-P","-s","-B","-m","agenda_nlu.text_turn"], {
        shell:false,windowsHide:true,stdio:["pipe","pipe","ignore"],
        env:{ SYSTEMROOT:process.env.SYSTEMROOT, TEMP:process.env.TEMP, TMP:process.env.TMP,
          PYTHONPATH:source, LOCALAPPDATA:localAppData, PYTHONIOENCODING:"utf-8",
          OMP_NUM_THREADS:"1", MKL_NUM_THREADS:"1" },
      });
      let failed=false, size=0;
      const chunks: Buffer[]=[];
      const stop=()=>{
        failed=true;
        if (child.exitCode===null && child.signalCode===null) child.kill("SIGKILL");
      };
      const timeout=setTimeout(stop,Math.max(0,execution.deadline-Date.now()));
      execution.signal.addEventListener("abort",stop,{once:true});
      child.on("error",()=>{failed=true;});
      child.stdin.on("error",stop);
      child.stdout.on("error",stop);
      child.stdout.on("data",(chunk: Buffer)=>{
        // Local adapter bound, well above the JSON for five 512-character inputs.
        size+=chunk.length;
        if (size>65536) stop();
        if (!failed) chunks.push(chunk);
      });
      child.once("close",code=>{
        clearTimeout(timeout);
        execution.signal.removeEventListener("abort",stop);
        if (failed || code!==0 || execution.signal.aborted || Date.now()>=execution.deadline) return resolve(null);
        try { resolve(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)))); }
        catch { resolve(null); }
      });
      if (execution.signal.aborted) stop();
      else child.stdin.end(JSON.stringify({text}),"utf8");
    }).catch(()=>null);
    return response && await currentExecution(execution) ? response : null;
  };
}
