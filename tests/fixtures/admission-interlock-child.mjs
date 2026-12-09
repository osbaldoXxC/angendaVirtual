import { ExperimentalAdmissionInterlock } from "../../apps/backend/src/experimental-admission-interlock.ts";
const options = JSON.parse(process.env.INTERLOCK_TEST_OPTIONS);
const opened = await ExperimentalAdmissionInterlock.openExisting(options);
if (opened.status !== "ok") process.exit(2);
const result = await opened.value.run(async () => {
  process.stdout.write("armed\n");
  await new Promise(() => setInterval(() => {}, 1000));
  return { status: "clear", value: null };
});
process.stdout.write(`${result.status}\n`);
