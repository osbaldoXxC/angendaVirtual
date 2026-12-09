import type { PrismaClient } from "@prisma/client";
import {
  sealExperimentalGeneration,
  type ExperimentalGenerationIdentity,
} from "./experimental-generation-fence.js";
import {
  inspectOfflineClosures,
  type OfflineClosureInspection,
} from "./offline-closure-inspection.js";

type Inspected = Extract<OfflineClosureInspection, { status: "inspected" }>;

/** Diagnostic recovery only. No result authorizes activation or removes armed.
 * The external authority needed to establish continuity does not exist here. */
export async function recoverExperimentalClosures(options: {
  prisma: PrismaClient;
  identity: ExperimentalGenerationIdentity;
  directory: string;
  interlockDirectory: string;
}): Promise<
  | {
      status: "sealed";
      identity: ExperimentalGenerationIdentity;
      inspection: Inspected | null;
      reopeningAuthorized: false;
    }
  | { status: "unavailable" | "indeterminate" }
> {
  const sealed = await sealExperimentalGeneration(options);
  if (sealed.status !== "ok") return sealed;
  const inspection = await inspectOfflineClosures({
    prisma: options.prisma,
    directory: options.directory,
    interlockDirectory: options.interlockDirectory,
    expectedStoreId: sealed.value.storeId,
    expectedDbEpoch: sealed.value.dbEpoch,
    expectedSealedGeneration: sealed.value.generation,
  });
  return {
    status: "sealed",
    identity: sealed.value,
    inspection: inspection.status === "inspected" ? inspection : null,
    reopeningAuthorized: false,
  };
}
