import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { NluProposalTurn } from "../src/nlu-proposal-turn.js";
import { generateOpaqueToken } from "../src/opaque-token.js";
import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import { checkedCreationFields } from "../src/nlu-creation-input.js";

it.runIf(process.env.AGENDA_SYNTHETIC_CREATION_MODEL === "1")(
  "validates a synthetic Python creation candidate with the active model in memory",
  async () => {
    const text = 'Crea una cita titulada "Revisión" el 2028-05-20 a las 14:30, motivo: informe, lugar: oficina, modalidad: presencial, dirección: calle Pino 12';
    const range = "Agenda «Revisión» el 2028-05-20 de 14:30 a 15:30, para revisar facturas, en oficina, modalidad: virtual";
    const python = [
      "import json,sys,torch",
      "from agenda_nlu.auto_pipeline import local_directory,current_model",
      "from agenda_nlu.creation_candidate import creation_candidate",
      "torch.set_num_threads(1)",
      "model=current_model(local_directory()/'weak')",
      "from dataclasses import asdict",
      "results=[asdict(creation_candidate(t,model)) for t in json.loads(sys.stdin.buffer.read().decode('utf8'))]",
      "print(json.dumps(results,ensure_ascii=False))",
    ].join("\n");
    const value = execFileSync("python", ["-c", python], {
      input:JSON.stringify([text,range]), encoding:"utf8", timeout:30000, windowsHide:true,
      env:{...process.env, PYTHONIOENCODING:"utf-8"},
    });
    const [result, ranged] = JSON.parse(value);
    expect(result.status).toBe("candidate");
    const controls = {timeZone:"America/Guatemala", visibility:"PRIVATE"};
    expect(checkedCreationFields(text,result.candidate,controls)).toEqual({
      title:"Revisión", reason:"informe", place:"oficina", modality:"IN_PERSON",
      address:"calle Pino 12", startsAt:"2028-05-20T14:30:00-06:00",
      timeZone:"America/Guatemala", visibility:"PRIVATE", priority:"NORMAL",
    });
    expect(checkedCreationFields(range,ranged.candidate,controls)).toMatchObject({
      title:"Revisión", startsAt:"2028-05-20T14:30:00-06:00", endsAt:"2028-05-20T15:30:00-06:00",
      reason:"revisar facturas", place:"oficina", modality:"VIRTUAL",
    });
    // Use real token parsing, confirmation and RPO logic. Only SQL is simulated.
    const owner = randomUUID(), calendar = randomUUID(), session = randomUUID(), token = generateOpaqueToken();
    let writes = 0, authorityChecks = 0;
    const tx = {
      async $queryRaw(strings: TemplateStringsArray) {
        const sql = strings.join("?");
        if (sql.includes("FROM auth_sessions")) return [{id:session}];
        if (sql.includes("UPDATE auth_sessions")) return [{id:session,user_id:owner}];
        if (sql.includes("FROM calendars")) return [{id:calendar}];
        if (sql.includes("FROM rpo_write_authority")) { authorityChecks++; return [{singleton:true}]; }
        throw new Error("Unexpected query");
      },
      async $executeRaw() { writes++; return 1; },
    };
    const database = { $transaction:(work:(db:typeof tx)=>unknown)=>work(tx) } as unknown as PrismaClient;
    const turn = new NluProposalTurn(database,()=>new Date("2028-01-01T00:00:00Z"));
    try {
      const proposal = await turn.creation(token,owner,text,result.candidate,controls);
      expect(proposal?.fields.address).toBe("calle Pino 12");
      expect(await turn.click(token,{action:"confirm",proposalId:proposal?.proposalId})).toEqual({status:"unavailable"});
      expect(authorityChecks).toBe(1);
      expect(writes).toBe(0);
    } finally { turn.close(); }
    const altered = structuredClone(result.candidate);
    altered.entities.find((e: {label: string}) => e.label === "TIME").start++;
    expect(checkedCreationFields(text,altered,controls)).toBeNull();
  }, 35000,
);
