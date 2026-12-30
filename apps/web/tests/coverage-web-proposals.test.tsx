import React, {
  act,
  createElement,
  isValidElement,
  type ReactNode,
  type ReactElement,
} from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import {
  NluConversation,
  type NluPrepared,
  type NluView,
} from "../src/NluConversation";
import traces from "../../../docs/operacion/evidencias/I02/T-030b/proposals.json";

const common = {
  title: "Consulta",
  place: "Sala",
  reason: "Revisión",
  priority: "NORMAL",
  visibility: "PRIVATE",
  modality: "IN_PERSON",
};
const date = { ...common, type: "DATE_ONLY", startDate: "2028-02-29" };
const day = { ...date, type: "ALL_DAY", endDate: "2028-03-01", busy: true };
const timed = {
  ...common,
  type: "TIMED",
  startsAt: "2028-02-29T15:00:00Z",
  timeZone: "UTC",
};
const create = { action: "CREATE_EVENT", scope: "OWN" };
const valid = [
  { ...create, fields: date },
  { ...create, fields: day },
  { ...create, fields: timed },
  { ...create, scope: "DELEGATED", fields: timed },
  { action: "CANCEL_EVENT", scope: "OWN", title: "Consulta" },
  {
    action: "COMPLETE_EVENT",
    scope: "OWN",
    title: "Consulta",
    startsAt: timed.startsAt,
    timeZone: "UTC",
  },
];
const invalid = [
  ...[
    { startDate: "2027-02-29" },
    { startDate: "not-a-date" },
    { endDate: day.endDate },
    { busy: true },
    { address: " " },
    { title: "" },
    { timeZone: "UTC" },
    { startsAt: timed.startsAt },
  ].map((change) => ({ ...create, fields: { ...date, ...change } })),
  ...[
    { endDate: day.startDate },
    { endDate: "2028-02-31" },
    { busy: null },
  ].map((change) => ({ ...create, fields: { ...day, ...change } })),
  { ...create, scope: "DELEGATED", fields: date },
  { ...create, fields: null },
  { ...create, fields: { ...timed, startDate: date.startDate } },
  { ...valid[4], scope: "DELEGATED" },
  { ...valid[5], title: " " },
  { ...valid[5], startsAt: "invalid" },
];

type ElementProps = {
  children?: ReactNode;
  disabled?: boolean;
  value?: string;
  role?: string;
  onClick?: () => void;
  onChange?: (e: { target: { value: string } }) => void;
  onSubmit?: (e: { preventDefault: () => void }) => void;
};
function elements(node: ReactNode): ReactElement<ElementProps>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<ElementProps>(node)) return [];
  return [node, ...elements(node.props.children)];
}

for (const [name, steps] of Object.entries(traces)) {
  const cases =
    name === "Invalid" ? invalid : name === "Discard" ? valid : [valid[2]];
  it.each(cases.map((fields, index) => [index, fields] as const))(
    "review " + name + " %i",
    async (_, fields) => {
      vi.useFakeTimers();
      vi.stubGlobal("React", React);
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      const doc = Object.assign(new EventTarget(), {
        visibilityState: "visible",
        activeElement: null,
      });
      vi.stubGlobal("document", doc);
      vi.stubGlobal("window", {
        document: doc,
        HTMLIFrameElement: class {},
        setInterval,
        clearInterval,
      });
      const root = createRoot({
        nodeType: 1,
        tagName: "DIV",
        ownerDocument: doc,
        addEventListener() {},
      } as unknown as Element);
      const reply = Promise.withResolvers<NluPrepared>();
      const transport = {
        close: vi.fn(),
        prepare: vi.fn(() => reply.promise),
        click: vi.fn(),
      };
      const deny = vi.fn();
      const proposalId = "demo";
      const view = {
        ...fields,
        proposalId,
        expiresAt: Date.now() + 2000,
      } as NluView;
      const token = "a".repeat(64);
      let tree: ReactNode;
      // Run the parent's real hooks and inspect the choices it offers before DOM layout.
      function Probe() {
        tree = NluConversation({
          transport,
          locale: "en-US",
          sessionKey: "one",
          onClose: vi.fn(),
          onUnauthorized: deny,
        });
        return null;
      }
      const find = (type: string, label?: string) =>
        elements(tree).find(
          (el) => el.type === type && (!label || el.props.children === label),
        )?.props;
      const button = (label: string) => find("button", label);
      const confirm = () => button("Confirm this proposal");
      const status = () =>
        elements(tree)
          .filter((e) => e.props.role === "status")
          .map((e) => e.props.children);
      try {
        await act(async () => {
          root.render(createElement(Probe));
        });
        for (const [action] of steps) {
          switch (action) {
            case "typeInstruction":
              await act(async () =>
                find("textarea")!.onChange!({
                  target: { value: "Agendar consulta" },
                }),
              );
              await act(async () =>
                find("input")!.onChange!({ target: { value: "UTC" } }),
              );
              await act(async () =>
                find("select")!.onChange!({ target: { value: "PRIVATE" } }),
              );
              expect(transport.prepare).not.toHaveBeenCalled();
              break;
            case "submit":
              await act(async () =>
                find("form")!.onSubmit!({ preventDefault: vi.fn() }),
              );
              expect(transport.prepare).toHaveBeenCalledWith(
                {
                  text: "Agendar consulta",
                  controls: Array(5).fill({
                    timeZone: "UTC",
                    visibility: "PRIVATE",
                  }),
                },
                expect.any(AbortSignal),
              );
              expect(button("Preparing…")?.disabled).toBe(true);
              break;
            case "receive":
            case "invalid":
              await act(async () =>
                reply.resolve({ status: "review", views: [view] }),
              );
              expect(transport.click).not.toHaveBeenCalled();
              if (action === "invalid") {
                expect(confirm()).toBeUndefined();
                expect(button("Discard")).toBeUndefined();
                expect(status()).toContain(
                  "Could not complete the request. Try again.",
                );
              } else expect(confirm()?.disabled).toBe(false);
              break;
            case "unauthorized":
              await act(async () => reply.resolve({ status: "unauthorized" }));
              expect(deny).toHaveBeenCalledOnce();
              expect(confirm()).toBeUndefined();
              break;
            case "hide":
              doc.visibilityState = "hidden";
              await act(async () => {
                doc.dispatchEvent(new Event("visibilitychange"));
              });
              expect(find("textarea")?.value).toBe("");
              expect(find("article")).toBeUndefined();
              expect(transport.click).not.toHaveBeenCalled();
              break;
            case "expire":
              await act(async () => {
                await vi.advanceTimersByTimeAsync(2000);
              });
              expect(status()).toContain("Proposal expired");
              expect(confirm()).toBeUndefined();
              expect(button("Discard")).toBeUndefined();
              break;
            case "discard":
              transport.click.mockResolvedValueOnce({ status: "discarded" });
              await act(async () => button("Discard")!.onClick!());
              expect(transport.click).toHaveBeenCalledWith(
                { action: "discard", proposalId },
                expect.any(AbortSignal),
              );
              expect(status()).toContain("Proposal discarded.");
              expect(find("article")).toBeUndefined();
              break;
            case "confirm":
              transport.click.mockResolvedValueOnce({
                status: "overlap",
                confirmationToken: token,
              });
              await act(async () => confirm()!.onClick!());
              expect(transport.click).toHaveBeenCalledTimes(1);
              expect(transport.click).toHaveBeenCalledWith(
                { action: "confirm", proposalId },
                expect.any(AbortSignal),
              );
              expect(confirm()?.disabled).toBe(true);
              expect(button("Confirm this overlap")?.disabled).toBe(false);
              break;
            case "acceptOverlap":
              transport.click.mockResolvedValueOnce({ status: "created" });
              await act(async () => button("Confirm this overlap")!.onClick!());
              expect(transport.click).toHaveBeenLastCalledWith(
                {
                  action: "confirm-overlap",
                  proposalId,
                  confirmationToken: token,
                },
                expect.any(AbortSignal),
              );
              expect(find("article")).toBeUndefined();
              expect(status()).toContain("Operation applied.");
              break;
            default:
              throw Error(action);
          }
        }
      } finally {
        await act(async () => root.unmount());
        vi.unstubAllGlobals();
        vi.useRealTimers();
      }
    },
  );
}
import recording from "../../../docs/operacion/evidencias/I02/T-030b/recording.json";
import { VoicePrivacyPanel } from "../src/VoicePrivacyPanel";
import { startWavCapture } from "../src/wavMicrophone";
vi.mock("../src/wavMicrophone", () => ({ startWavCapture: vi.fn() }));

for (const [name, steps] of Object.entries(recording)) {
  it("microphone " + name, async () => {
    vi.stubGlobal("React", React);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const doc = Object.assign(new EventTarget(), {
      visibilityState: "visible",
      activeElement: null,
    });
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", {
      document: doc,
      HTMLIFrameElement: class {},
      setInterval,
      clearInterval,
    });
    const root = createRoot({
      nodeType: 1,
      tagName: "DIV",
      ownerDocument: doc,
      addEventListener() {},
    } as unknown as Element);
    const permission = Promise.withResolvers<unknown>(),
      audio = Promise.withResolvers<Blob>(),
      result = Promise.withResolvers<unknown>();
    const voice = {
      configure: vi.fn().mockReturnValue(permission.promise),
      transcribe: vi.fn().mockReturnValue(result.promise),
      prepare: vi.fn(),
      click: vi.fn(),
    };
    const transport = {
      voice,
      close: vi.fn(),
      prepare: vi.fn(),
      click: vi.fn(),
    };
    const wav = new Blob([new Uint8Array(44)], { type: "audio/wav" });
    const stop = vi.fn(() => audio.resolve(wav));
    const capture = vi
      .mocked(startWavCapture)
      .mockReset()
      .mockResolvedValue({ result: audio.promise, stop });
    let tree: ReactNode, panel: ReactNode;
    function Privacy(props: Parameters<typeof VoicePrivacyPanel>[0]) {
      panel = VoicePrivacyPanel(props);
      return null;
    }
    function Probe() {
      tree = NluConversation({
        transport,
        locale: "en-US",
        sessionKey: "recording",
        onClose: vi.fn(),
        onUnauthorized: vi.fn(),
      });
      const privacy = elements(tree).find((e) => e.type === VoicePrivacyPanel)!;
      return createElement(Privacy, {
        ...(privacy.props as Parameters<typeof VoicePrivacyPanel>[0]),
        key: privacy.key,
      });
    }
    const find = (type: string, label?: string) =>
      elements([tree, panel]).find(
        (el) => el.type === type && (!label || el.props.children === label),
      )?.props;
    const press = async (label: string) =>
      act(async () => find("button", label)!.onClick!());
    const submit = async () =>
      act(async () => find("form")!.onSubmit!({ preventDefault: vi.fn() }));
    const edit = async (value: string) =>
      act(async () => find("textarea")!.onChange!({ target: { value } }));
    const corrected = "Cancelar consulta";
    try {
      await act(async () => {
        root.render(createElement(Probe));
      });
      for (const [action] of steps) {
        switch (action) {
          case "enable":
            expect(find("button", "Record instruction")).toBeUndefined();
            await press("Enable microphone for this session");
            expect(capture).not.toHaveBeenCalled();
            expect(voice.configure).not.toHaveBeenCalled();
            break;
          case "start":
            await press("Record instruction");
            expect(voice.configure).toHaveBeenCalledWith(
              {
                microphone: true,
                notices: false,
                rate: 1,
                name: false,
                case: false,
                address: false,
                time: false,
                reason: false,
              },
              expect.any(AbortSignal),
            );
            expect(capture).not.toHaveBeenCalled();
            break;
          case "deny":
            await act(async () =>
              permission.resolve({ status: "unavailable" }),
            );
            expect(capture).not.toHaveBeenCalled();
            expect(
              find(
                "p",
                "Could not record or transcribe. You can type the instruction.",
              ),
            ).toBeDefined();
            break;
          case "grant":
            await act(async () =>
              permission.resolve({ status: "configured", revision: 3 }),
            );
            expect(capture).toHaveBeenCalledTimes(1);
            expect(find("span", "Microphone active")).toBeDefined();
            break;
          case "cancel":
            await press("Cancel audio");
            expect(capture.mock.calls[0][0].aborted).toBe(true);
            await act(async () => audio.resolve(wav));
            expect(voice.transcribe).not.toHaveBeenCalled();
            expect(find("textarea")?.value).toBe("");
            break;
          case "stop":
            await press("Finish recording");
            expect(stop).toHaveBeenCalledOnce();
            expect(voice.transcribe).toHaveBeenCalledWith(
              wav,
              expect.any(AbortSignal),
              3,
            );
            expect(find("span", "Transcribing…")).toBeDefined();
            break;
          case "revoke":
            await press("Disable voice and review privacy");
            expect(capture.mock.calls[0][0].aborted).toBe(true);
            expect(find("button", "Record instruction")).toBeUndefined();
            break;
          case "late":
          case "receive":
            await act(async () =>
              result.resolve({
                status: "review_required",
                text: "Consulta",
                revision: 1,
              }),
            );
            expect(find("textarea")?.value).toBe(
              action === "late" ? "" : "Consulta",
            );
            expect(voice.prepare).not.toHaveBeenCalled();
            break;
          case "edit":
            await edit(corrected);
            expect(find("textarea")?.value).toBe(corrected);
            expect(voice.prepare).not.toHaveBeenCalled();
            break;
          case "clarify":
            voice.prepare.mockResolvedValueOnce({
              status: "clarification_required",
              questions: ["¿Cuál?"],
              transcriptRevision: 2,
            });
            await submit();
            expect(voice.prepare).toHaveBeenCalledWith(
              { text: corrected, revision: 1, controls: [] },
              expect.any(AbortSignal),
            );
            expect(find("p", "¿Cuál?")).toBeDefined();
            expect(find("textarea")?.value).toBe(corrected);
            break;
          case "submit":
            await edit("Cancelar consulta del jueves");
            voice.prepare.mockResolvedValueOnce({
              status: "review",
              views: [
                {
                  ...valid[4],
                  proposalId: "voice",
                  expiresAt: Date.now() + 60000,
                },
              ],
            });
            await submit();
            expect(voice.prepare).toHaveBeenLastCalledWith(
              {
                text: "Cancelar consulta del jueves",
                revision: 2,
                controls: [],
              },
              expect.any(AbortSignal),
            );
            expect(voice.click).not.toHaveBeenCalled();
            break;
          case "discard":
            voice.click.mockResolvedValueOnce({ status: "discarded" });
            await press("Discard");
            expect(voice.click).toHaveBeenCalledWith(
              { action: "discard", proposalId: "voice" },
              expect.any(AbortSignal),
            );
            expect(find("article")).toBeUndefined();
            break;
          default:
            throw Error(action);
        }
      }
      expect(transport.prepare).not.toHaveBeenCalled();
      expect(transport.click).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
}
