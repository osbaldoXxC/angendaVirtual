import { ConnectionScreen } from "../src/ConnectionScreen";
import { createRequire } from "node:module";
import type { ReactNode, ReactElement } from "react";
import { afterEach, expect, vi } from "vitest";
import { ActionButton } from "../src/ui-primitives";
import {
  NativeThemeProvider,
  type NativeAppearanceStore,
} from "../src/native-theme";
// A single React instance for the renderer and for mobile hooks.
const web = createRequire(new URL("../../web/package.json", import.meta.url));
const React = web("react") as typeof import("react");
const { createRoot } = web(
  "react-dom/client",
) as typeof import("react-dom/client");
export const { act } = React;
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  const react = createRequire(
    new URL("../../web/package.json", import.meta.url),
  )("react");
  return { ...react, default: react };
});
const lifecycle = vi.hoisted(() => new Set<(state: string) => void>());
vi.mock("react-native", () => ({
  Image: "Image",
  ImageBackground: "ImageBackground",
  Text: "Text",
  View: "View",
  Pressable: "Pressable",
  TextInput: "TextInput",
  ScrollView: "ScrollView",
  SafeAreaView: "SafeAreaView",
  Switch: "Switch",
  ActivityIndicator: "ActivityIndicator",
  StatusBar: "StatusBar",
  useColorScheme: () => "light",
  StyleSheet: { create: (style: unknown) => style },
  Platform: { OS: "android" },
  AppState: {
    currentState: "active",
    addEventListener: (_event: string, fn: (s: string) => void) => {
      lifecycle.add(fn);
      return { remove: () => lifecycle.delete(fn) };
    },
  },
}));
export async function background() {
  await act(async () => {
    for (const fn of lifecycle) fn("background");
  });
}
type Control = {
  children?: ReactNode;
  accessibilityLabel?: string;
  accessibilityRole?: string;
  accessibilityLiveRegion?: string;
  accessibilityState?: { disabled?: boolean; selected?: boolean };
  value?: string;
  style?: unknown;
  disabled?: boolean;
  selectable?: boolean;
  onPress?: () => void;
  onChangeText?: (v: string) => void;
};
function nodes(tree: ReactNode): ReactElement<Control>[] {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!React.isValidElement<Control>(tree)) return [];
  if (tree.type === ConnectionScreen) {
    return nodes(
      ConnectionScreen(
        tree.props as unknown as Parameters<typeof ConnectionScreen>[0],
      ),
    );
  }
  if (tree.type === ActionButton) {
    return nodes(
      ActionButton(tree.props as Parameters<typeof ActionButton>[0]),
    );
  }
  return [tree, ...nodes(tree.props.children)];
}
export function text(tree: ReactNode): string {
  if (Array.isArray(tree)) return tree.map(text).join("");
  if (React.isValidElement<Control>(tree)) return text(tree.props.children);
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
  lifecycle.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
export async function mount(
  render: () => ReactNode,
  systemScheme?: "light" | "dark",
  appearanceStore?: NativeAppearanceStore,
) {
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
    const probe = React.createElement(Probe);
    root!.render(
      systemScheme
        ? React.createElement(NativeThemeProvider, {
            systemScheme,
            appearanceStore,
            children: probe,
          })
        : probe,
    );
  });
  const tags = (type: string) =>
    nodes(tree)
      .filter((n) => n.type === type)
      .map((n) => n.props);
  const buttons = () => tags("Pressable");
  const button = (label: string) =>
    buttons().find(
      (n) => text(n.children) === label || n.accessibilityLabel === label,
    );
  const field = (label: string) => {
    const node = tags("TextInput").find((n) => n.accessibilityLabel === label);
    if (!node) throw Error("Missing field " + label);
    return node;
  };
  return {
    tags,
    buttons,
    button,
    field,
    contents: () => text(tree),
    child: <P,>(type: (props: P) => ReactNode) =>
      nodes(tree).find((n) => n.type === type)?.props as P | undefined,
    change: async (label: string, value: string) =>
      act(async () => field(label).onChangeText!(value)),
    press: async (label: string) => {
      const b = button(label);
      expect(b, label).toBeDefined();
      expect(b!.disabled).not.toBe(true);
      expect(b!.accessibilityState?.disabled).not.toBe(true);
      await act(async () => b!.onPress!());
    },
    notice: () =>
      tags("Text")
        .filter(
          (n) =>
            n.accessibilityRole === "alert" ||
            n.accessibilityLiveRegion === "polite",
        )
        .map((n) => text(n.children)),
  };
}
