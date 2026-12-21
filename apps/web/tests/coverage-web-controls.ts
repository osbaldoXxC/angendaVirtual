import React, {
  act,
  createElement,
  isValidElement,
  type ReactNode,
  type ReactElement,
} from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, vi } from "vitest";
type Control = {
  children?: ReactNode;
  disabled?: boolean;
  checked?: boolean;
  value?: string;
  role?: string;
  onChange?: (event: { target: { value: string; checked: boolean } }) => void;
  onClick?: () => void;
  onSubmit?: (e: { preventDefault: () => void }) => void;
};
function nodes(tree: ReactNode): ReactElement<Control>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!isValidElement<Control>(tree)) return [];
  // Datalist options have no handlers and contain the whole timezone database.
  return tree.type === "datalist" ? [] : [tree, ...nodes(tree.props.children)];
}
function text(tree: ReactNode): string {
  if (Array.isArray(tree)) return tree.map(text).join("");
  if (isValidElement<Control>(tree)) return text(tree.props.children);
  return typeof tree === "string" || typeof tree === "number"
    ? String(tree)
    : "";
}
let root: ReturnType<typeof createRoot> | undefined;
afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = undefined;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
// Run hooks with React while keeping host layout and nested controls out of the probe.
export async function mount(render: () => ReactNode) {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const doc = Object.assign(new EventTarget(), { activeElement: null });
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), {
      document: doc,
      HTMLIFrameElement: class {},
    }),
  );
  vi.stubGlobal("document", doc);
  root = createRoot({
    nodeType: 1,
    tagName: "DIV",
    ownerDocument: doc,
    addEventListener() {},
  } as unknown as Element);
  let tree: ReactNode;
  function Probe() {
    tree = render();
    return null;
  }
  await act(async () => {
    root!.render(createElement(Probe));
  });
  const tags = (name: string) =>
    nodes(tree)
      .filter((n) => n.type === name)
      .map((n) => n.props);
  const button = (label: string) =>
    tags("button").find((n) => text(n.children) === label);
  const field = (label: string) => {
    const row = tags("label").find((n) =>
      text(n.children).trim().startsWith(label),
    );
    const control = nodes(row?.children).find(
      (n) => n.type === "input" || n.type === "select",
    );
    if (!control) throw Error("Missing field " + label);
    return control.props;
  };
  return {
    child: <P>(type: (props: P) => ReactNode) =>
      nodes(tree).find((node) => node.type === type)?.props as P | undefined,
    field,
    button,
    tags,
    contents: () => text(tree),
    change: async (label: string, value: string) =>
      act(async () =>
        field(label).onChange!({ target: { value, checked: true } }),
      ),
    press: async (label: string) => {
      const control = button(label);
      expect(control, label).toBeDefined();
      expect(control!.disabled).not.toBe(true);
      await act(async () => control!.onClick!());
    },
    submit: async () =>
      act(async () => tags("form")[0].onSubmit!({ preventDefault: vi.fn() })),
    notice: () =>
      tags("p")
        .filter((p) => p.role === "alert" || p.role === "status")
        .map((p) => text(p.children)),
  };
}
