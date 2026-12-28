import type { NormalizedEmailIdentity } from "./email-identity.js";
import { parseRegistrationEmail } from "./registration-email-input.js";

type IdentityCodeMail = {
  identity: NormalizedEmailIdentity;
  code: string;
  expiresAt: Date;
  idempotencyKey: string;
};
type InvitationMail = {
  identity: NormalizedEmailIdentity;
  token: string;
  expiresAt: Date;
  idempotencyKey: string;
};
type Kind =
  | "passwordReset"
  | "register"
  | "login"
  | "recovery"
  | "invitation"
  | "approval";
const subjects: Record<Kind, string> = {
  passwordReset: "Restablece la contraseña de Agenda",
  register: "Verifica tu correo de Agenda",
  login: "Código de acceso a Agenda",
  recovery: "Código de seguridad de Agenda",
  invitation: "Invitación a Agenda",
  approval: "Código de aprobación de Agenda",
};
const idPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const codePattern = /^[A-Z2-9]{8}$/;
const tokenPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

/** Resend is the approved provider for identity mail. Credentials and sender
 * come from the deployment; this factory neither sends mail nor starts I/O. */
export function createResendIdentityMail(config: {
  apiKey: string;
  from: string;
  clock: () => Date;
}) {
  if (
    !/^re_[A-Za-z0-9_]+$/.test(config.apiKey) ||
    /[\r\n]/.test(config.from) ||
    !config.from.trim()
  )
    throw new TypeError("Resend configuration unavailable");

  async function send(
    kind: Kind,
    mail: IdentityCodeMail | InvitationMail,
  ): Promise<"accepted"> {
    const address = `${mail.identity.localPart}@${mail.identity.domainAscii}`;
    const parsed = parseRegistrationEmail(address);
    const now = config.clock().getTime();
    if (
      !parsed ||
      parsed.localPart !== mail.identity.localPart ||
      parsed.domainAscii !== mail.identity.domainAscii ||
      !idPattern.test(mail.idempotencyKey) ||
      !(mail.expiresAt instanceof Date) ||
      !Number.isFinite(mail.expiresAt.getTime()) ||
      !Number.isFinite(now) ||
      now >= mail.expiresAt.getTime()
    )
      throw new TypeError("Invalid or expired mail");
    const secret = "code" in mail ? mail.code : mail.token;
    if (!("code" in mail ? codePattern : tokenPattern).test(secret))
      throw new TypeError("Invalid mail secret");
    const text =
      kind === "passwordReset"
        ? `Tu código para restablecer la contraseña de Agenda es ${secret}. Vence en 10 minutos y solo funciona una vez. Si no lo solicitaste, ignora este mensaje. No lo compartas.`
        : kind === "invitation"
          ? `Recibiste una invitación a Agenda. Introduce este código en la aplicación:\n\n${secret}\n\nSi no esperabas esta invitación, ignora este correo.`
          : `Tu código de Agenda es:\n\n${secret}\n\nSi no solicitaste este código, ignora este correo. No lo compartas.`;
    // Never log requests, secrets, recipient, provider responses or API keys.
    // A 2xx means provider acceptance, not inbox delivery. No automatic retry:
    // timeout is uncertain and must be reconciled by the caller's durable policy.
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `agenda/${kind}/${mail.idempotencyKey.toLowerCase()}`,
      },
      body: JSON.stringify({
        from: config.from,
        to: [address],
        subject: subjects[kind],
        text,
      }),
    });
    if (!response.ok) throw new Error("Identity mail provider unavailable");
    return "accepted";
  }
  return {
    passwordReset: (mail: IdentityCodeMail) => send("passwordReset", mail),
    registration: (mail: IdentityCodeMail) => send("register", mail),
    login: (mail: IdentityCodeMail) => send("login", mail),
    recovery: (mail: IdentityCodeMail) => send("recovery", mail),
    approval: (mail: IdentityCodeMail) => send("approval", mail),
    invitation: (mail: InvitationMail) => send("invitation", mail),
  };
}
