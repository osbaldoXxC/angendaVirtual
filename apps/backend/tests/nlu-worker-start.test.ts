import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
import {
  pythonJsonWorker,
  pythonTextInference,
} from "../src/nlu-python-worker.js";
import { nluStoppedBeforeInference } from "../src/nlu-queue-policy.js";

vi.mock(import("node:child_process"), async (load) => {
  const original = await load();
  return { ...original, spawn: vi.fn(original.spawn) };
});

it.each([
  {
    code: "EAGAIN",
    pid: undefined,
    audio: false,
    cancelled: false,
    expected: nluStoppedBeforeInference,
  },
  {
    code: "ENOENT",
    pid: undefined,
    audio: false,
    cancelled: false,
    expected: null,
  },
  { code: "EAGAIN", pid: 1234, audio: false, cancelled: false, expected: null },
  {
    code: "EAGAIN",
    pid: undefined,
    audio: true,
    cancelled: false,
    expected: null,
  },
  {
    code: "EAGAIN",
    pid: undefined,
    audio: false,
    cancelled: true,
    expected: null,
  },
])(
  "classifies $code after closure (pid: $pid, STT: $audio, cancelled: $cancelled)",
  async ({ code, pid, audio, cancelled, expected }) => {
    const child = Object.assign(new EventEmitter(), {
      pid,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      exitCode: null,
      signalCode: null,
      kill: vi.fn(),
    });
    const starting = Promise.withResolvers<void>();
    vi.mocked(spawn).mockImplementationOnce(() => {
      starting.resolve();
      return child as unknown as ReturnType<typeof spawn>;
    });
    const controller = new AbortController();
    const execution = {
      deadline: Date.now() + 3000,
      signal: controller.signal,
      isCurrent: async () => true,
    };
    const result = audio
      ? pythonJsonWorker(process.execPath, tmpdir(), "stt_turn", {
          AGENDA_STT_MODEL: tmpdir(),
        })(execution, (stdin) => {
          stdin.end();
        })
      : pythonTextInference(
          process.execPath,
          tmpdir(),
          tmpdir(),
        )("Consulta ficticia", execution);
    const settled = vi.fn();
    void result.then(settled);
    await starting.promise;
    child.emit(
      "error",
      Object.assign(new Error("Synthetic spawn failure"), { code }),
    );
    try {
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(settled).not.toHaveBeenCalled();
      if (cancelled) controller.abort();
    } finally {
      child.emit("close", -1);
    }
    await expect(result).resolves.toBe(expected);
  },
);
