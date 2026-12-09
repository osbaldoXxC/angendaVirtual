import { ExperimentalAdmissionInterlock } from "../../apps/backend/src/experimental-admission-interlock.ts";
import { ExperimentalAdmissionSupervisor } from "../../apps/backend/src/experimental-admission-supervisor.ts";
const options = JSON.parse(process.env.INTERLOCK_TEST_OPTIONS);
const opened = await ExperimentalAdmissionInterlock.openExisting(options);
if (opened.status !== "ok") process.exit(2);
const supervisor = new ExperimentalAdmissionSupervisor(opened.value);
const result = await supervisor.start();
process.stdout.write(`${result.status}\n`);
if (result.status === "serving")
  await new Promise(() => setInterval(() => {}, 1000));
