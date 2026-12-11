/** Throw inside the transaction to ensure failed final checks roll back writes. */
export class InvitationRollback extends Error {
  constructor(readonly status: "unauthorized" | "write-unavailable") {
    super(status);
  }
}
