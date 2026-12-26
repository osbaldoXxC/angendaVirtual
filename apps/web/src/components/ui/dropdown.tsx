import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type RefObject,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useIsPresent,
  useReducedMotion,
} from "motion/react";

const OPEN = {
  type: "spring",
  stiffness: 620,
  damping: 38,
  mass: 0.6,
} as const;
const SLIDE = {
  type: "spring",
  stiffness: 700,
  damping: 46,
  mass: 0.5,
} as const;
const CELL = {
  type: "spring",
  stiffness: 520,
  damping: 34,
  mass: 0.45,
} as const;
const NONE = { duration: 0 };

type Menu = { trigger: HTMLSelectElement; key: string; id: number };
const actionMenus = "details.calendar-more, details.av-detail-menu";

function actionKey(event: globalThis.KeyboardEvent, target: Element) {
  const details = target.closest<HTMLDetailsElement>(actionMenus);
  const panel = details ?? target.closest(".chat-item-actions");
  if (!panel) return;
  if (details?.open && event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    details.open = false;
    details.querySelector("summary")?.focus();
    return;
  }
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const buttons = Array.from(
    panel.querySelectorAll<HTMLButtonElement>("button:enabled"),
  );
  if (!buttons.length) return;
  event.preventDefault();
  if (details) details.open = true;
  const index = buttons.findIndex((button) => button.contains(target));
  const last = buttons.length - 1;
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? last
        : event.key === "ArrowUp"
          ? index <= 0
            ? last
            : index - 1
          : (index + 1) % buttons.length;
  buttons[next].focus();
}

// Keep the original controls for labels, required fields, form data and React change handlers.
// Delegate once so selects in lazy views and dialogs use the same popup automatically.
export function Dropdown({ scope }: { scope: RefObject<HTMLElement | null> }) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const dismiss = useCallback(() => setMenu(null), []);
  const serial = useRef(0);
  useEffect(() => {
    const root = scope.current;
    if (!root) return;
    function handle(event: MouseEvent | globalThis.KeyboardEvent) {
      const trigger = event.target;
      if (event.defaultPrevented || !(trigger instanceof Element)) return;
      if (event instanceof KeyboardEvent) actionKey(event, trigger);
      if (
        !(trigger instanceof HTMLSelectElement) ||
        trigger.multiple ||
        trigger.size > 1 ||
        trigger.matches(":disabled") ||
        !trigger.options.length
      )
        return;
      if (event instanceof KeyboardEvent) {
        if (
          !["ArrowUp", "ArrowDown", "Enter", " ", "Home", "End"].includes(
            event.key,
          ) &&
          (event.key.length !== 1 ||
            event.metaKey ||
            event.altKey ||
            event.ctrlKey ||
            event.isComposing)
        )
          return;
      } else if (event.button !== 0) return;
      event.preventDefault();
      if (event.type === "mousedown") return;
      trigger.focus({ preventScroll: true });
      const key = event instanceof KeyboardEvent ? event.key : "";
      const id = ++serial.current;
      setMenu((current) =>
        current?.trigger === trigger ? null : { trigger, key, id },
      );
    }
    function dismissActions(event: Event) {
      for (const details of root!.querySelectorAll<HTMLDetailsElement>(
        actionMenus,
      )) {
        if (details.open && !details.contains(event.target as Node))
          details.open = false;
      }
    }
    root.addEventListener("mousedown", handle);
    root.addEventListener("click", handle);
    root.addEventListener("keydown", handle);
    document.addEventListener("pointerdown", dismissActions, true);
    document.addEventListener("focusin", dismissActions, true);
    return () => {
      root.removeEventListener("mousedown", handle);
      root.removeEventListener("click", handle);
      root.removeEventListener("keydown", handle);
      document.removeEventListener("pointerdown", dismissActions, true);
      document.removeEventListener("focusin", dismissActions, true);
    };
  }, [scope]);
  return (
    <AnimatePresence>
      {menu && <DropdownList key={menu.id} menu={menu} dismiss={dismiss} />}
    </AnimatePresence>
  );
}

function labelFor(trigger: HTMLSelectElement) {
  const label = trigger.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
  label?.querySelectorAll("select,svg").forEach((el) => el.remove());
  return (
    trigger.getAttribute("aria-label") ||
    label?.textContent?.trim() ||
    trigger.name
  );
}

function useDropdown({ trigger, key }: Menu, dismiss: () => void) {
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const viaKey = useRef(true);
  const buffer = useRef({ text: "", time: 0 });
  const [items] = useState(() =>
    Array.from(trigger.options, (option) => ({
      option,
      label: option.label,
      hint: option.dataset.hint,
      disabled: option.matches(":disabled") || !!option.hidden,
    })),
  );
  const [label] = useState(() => labelFor(trigger));
  const selected = trigger.selectedIndex;
  function step(from: number, dir: 1 | -1) {
    for (let i = 0; i < items.length; i++) {
      from = (from + dir + items.length) % items.length;
      if (!items[from].disabled) return from;
    }
    return -1;
  }
  function search(from: number, query: string) {
    for (let k = 0; k < items.length; k++) {
      const i = (from + k) % items.length;
      if (
        !items[i].disabled &&
        items[i].label.toLocaleLowerCase().startsWith(query)
      )
        return i;
    }
    return -1;
  }
  const [active, setActive] = useState(() => {
    if (key === "ArrowUp" || key === "End") return step(0, -1);
    if (key.length === 1 && key !== " ") {
      const match = search(selected + 1, key.toLocaleLowerCase());
      if (match >= 0) return match;
    }
    return key === "Home" || !items[selected] || items[selected].disabled
      ? step(-1, 1)
      : selected;
  });
  useLayoutEffect(() => {
    if (key.length === 1 && key !== " ")
      buffer.current = { text: key.toLocaleLowerCase(), time: Date.now() };
  }, [key]);
  function close() {
    dismiss();
    trigger.focus({ preventScroll: true });
  }
  function select(index: number) {
    const item = items[index];
    if (
      !item ||
      item.disabled ||
      trigger.matches(":disabled") ||
      trigger.options[index] !== item.option
    )
      return;
    close();
    if (index === trigger.selectedIndex) return;
    trigger.selectedIndex = index;
    trigger.dispatchEvent(new Event("input", { bubbles: true }));
    trigger.dispatchEvent(new Event("change", { bubbles: true }));
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { key } = event;
    if (key === "Tab") {
      close();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    viaKey.current = true;
    if (key === "ArrowDown" || key === "ArrowUp")
      setActive(step(active, key === "ArrowDown" ? 1 : -1));
    else if (key === "Home" || key === "End")
      setActive(key === "Home" ? step(-1, 1) : step(0, -1));
    else if (key === "Escape") close();
    else if (key === "Enter" || key === " ") select(active);
    else if (key.length === 1) {
      const now = Date.now();
      const previous =
        now - buffer.current.time < 600 ? buffer.current.text : "";
      const text = previous + key.toLocaleLowerCase();
      buffer.current = { text, time: now };
      const match = search(previous ? Math.max(0, active) : active + 1, text);
      if (match >= 0) setActive(match);
    } else return;
    event.stopPropagation();
    event.preventDefault();
  }
  const itemId = (i: number) => listId + "-opt-" + i;
  useLayoutEffect(() => {
    if (viaKey.current && active >= 0)
      document
        .getElementById(itemId(active))
        ?.scrollIntoView({ block: "nearest" });
  }, [active]);
  function getItemProps(i: number) {
    return {
      id: itemId(i),
      role: "option",
      "aria-selected": selected === i,
      "aria-disabled": items[i].disabled || undefined,
      onPointerMove: () => {
        if (!items[i].disabled) {
          viaKey.current = false;
          setActive(i);
        }
      },
      onClick: () => select(i),
    };
  }
  return {
    items,
    active,
    selected,
    getItemProps,
    listProps: {
      ref: list,
      id: listId,
      role: "listbox",
      tabIndex: -1,
      "aria-label": label,
      "aria-activedescendant": active >= 0 ? itemId(active) : undefined,
      onKeyDown,
    },
  };
}

function DropdownList({ menu, dismiss }: { menu: Menu; dismiss: () => void }) {
  const { trigger } = menu;
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const popup = useRef<HTMLDivElement>(null);
  const { items, active, selected, listProps, getItemProps } = useDropdown(
    menu,
    dismiss,
  );
  const host = trigger.closest("dialog, .agenda-app");
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(
    Math.max(rect.width, 224),
    document.documentElement.clientWidth - 16,
  );
  const left = Math.max(
    8,
    Math.min(rect.left, document.documentElement.clientWidth - width - 8),
  );
  const below = innerHeight - rect.bottom;
  const above = below < 240 && rect.top > below;
  const available = (above ? rect.top : below) - 26;
  useLayoutEffect(() => {
    const panel = popup.current;
    const list = listProps.ref.current;
    if (!present || !panel || !list) return;
    panel.showPopover?.();
    trigger.setAttribute("aria-controls", list.id);
    trigger.setAttribute("aria-expanded", "true");
    list.focus({ preventScroll: true });
    document
      .getElementById(list.getAttribute("aria-activedescendant") ?? "")
      ?.scrollIntoView({ block: "nearest" });
    function outside(event: Event) {
      if (event.target !== trigger && !panel!.contains(event.target as Node))
        dismiss();
    }
    const observer = new MutationObserver(dismiss);
    observer.observe(trigger, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    const resize = new ResizeObserver(() => {
      if (!trigger.isConnected || !trigger.getClientRects().length) dismiss();
    });
    resize.observe(trigger);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("blur", dismiss);
    window.addEventListener("resize", dismiss);
    return () => {
      observer.disconnect();
      resize.disconnect();
      trigger.removeAttribute("aria-controls");
      trigger.removeAttribute("aria-expanded");
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("blur", dismiss);
      window.removeEventListener("resize", dismiss);
    };
  }, [trigger, present, dismiss]);
  if (!host) return null;
  const offset = above ? 8 : -8;
  return createPortal(
    <div
      ref={popup}
      popover="manual"
      inert={!present}
      aria-hidden={!present}
      className="av-dropdown"
      style={{
        left,
        width,
        ...(above
          ? { bottom: below + rect.height + 6 }
          : { top: rect.bottom + 6 }),
      }}
    >
      <motion.div
        className="av-dropdown-panel"
        initial={reduced ? false : { opacity: 0, scale: 0.94, y: offset }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{
          opacity: 0,
          scale: 0.97,
          y: offset,
          transition: reduced ? NONE : { duration: 0.12, ease: [0.4, 0, 1, 1] },
        }}
        transition={
          reduced
            ? NONE
            : { ...OPEN, opacity: { duration: 0.12, ease: [0.23, 1, 0.32, 1] } }
        }
        style={{ transformOrigin: above ? "bottom left" : "top left" }}
      >
        <div
          {...listProps}
          style={{ maxHeight: Math.max(44, Math.min(216, available)) }}
        >
          {items.map(({ label, hint, option }, i) => (
            <div key={i} {...getItemProps(i)} hidden={!!option.hidden}>
              {i === active && (
                <motion.span
                  aria-hidden
                  className="av-dropdown-highlight"
                  layoutId={listProps.id}
                  transition={reduced ? NONE : SLIDE}
                />
              )}
              <span>{label}</span>
              {hint && <small>{hint}</small>}
              {i === selected && (
                <motion.svg
                  aria-hidden
                  viewBox="0 0 14 14"
                  width="14"
                  height="14"
                  initial={reduced ? false : { scale: 0.7 }}
                  animate={{ scale: 1 }}
                  transition={reduced ? NONE : CELL}
                >
                  <path
                    d="M3 7.4 5.8 10.2 11 4.4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </motion.svg>
              )}
            </div>
          ))}
        </div>
      </motion.div>
    </div>,
    host,
  );
}

export default Dropdown;
