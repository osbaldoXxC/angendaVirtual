import { useEffect, useRef } from "react";
import type { Locale } from "./messages";

export function AriLogin() {
  const gaze = useRef<SVGGElement>(null);
  useEffect(() => {
    const eyes = gaze.current;
    if (!eyes) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    function reset() {
      eyes?.removeAttribute("transform");
    }
    function follow(event: PointerEvent) {
      if (motion.matches || event.pointerType === "touch") return;
      const rect = eyes?.ownerSVGElement?.getBoundingClientRect();
      if (!rect) return;
      const dx = event.clientX - rect.left - rect.width * 0.41;
      const dy = event.clientY - rect.top - rect.height * 0.4;
      const scale = Math.max(100, Math.hypot(dx, dy));
      eyes?.setAttribute(
        "transform",
        "translate(" + (dx * 15) / scale + " " + (dy * 10) / scale + ")",
      );
    }
    motion.addEventListener("change", reset);
    window.addEventListener("pointermove", follow);
    document.documentElement.addEventListener("pointerleave", reset);
    return () => {
      motion.removeEventListener("change", reset);
      window.removeEventListener("pointermove", follow);
      document.documentElement.removeEventListener("pointerleave", reset);
    };
  }, []);
  return (
    <div className="ari-scene" aria-hidden="true">
      <div className="ari-portrait">
        <img src="/ari.png" alt="" width="1254" height="1254" />
        {/* Eye contours in the coordinate system of Ari's original illustration. */}
        <svg viewBox="0 0 1254 1254" fill="none">
          <defs>
            <clipPath id="ari-eyes">
              <path d="M359 596 C292 516 384 431 448 495 Q490 540 474 603 Q415 618 359 596 M600 557 C573 493 596 399 644 402 Q707 404 698 509 L669 536 Z" />
            </clipPath>
          </defs>
          <g className="ari-open" clipPath="url(#ari-eyes)">
            <path fill="#fffafd" d="M300 390H710V622H300Z" />
            <g ref={gaze}>
              <g fill="#321e39">
                <ellipse
                  cx="428"
                  cy="550"
                  rx="46"
                  ry="66"
                  transform="rotate(-19 428 550)"
                />
                <ellipse
                  cx="629"
                  cy="492"
                  rx="39"
                  ry="67"
                  transform="rotate(-11 629 492)"
                />
              </g>
              <g fill="white">
                <ellipse cx="433" cy="518" rx="11" ry="16" />
                <ellipse cx="629" cy="456" rx="10" ry="15" />
              </g>
            </g>
            <path
              fill="#321e39"
              d="M319 595 Q337 463 449 494 L402 447H311Z M591 447 Q655 380 707 488 L697 382H589Z"
            />
          </g>
          <g className="ari-closed">
            <path
              fill="#fff8f0"
              d="M352 595 Q420 605 481 591 L478 615 H352Z M591 550 L701 503 L698 521 L591 569Z"
            />
            <path
              fill="#a48bd9"
              d="M351 594 C281 497 394 417 464 492 Q494 537 480 599 Q421 623 351 594 M592 559 C564 482 592 379 654 394 Q721 403 701 506 L667 544 Z"
            />
            <path
              stroke="#321e39"
              strokeWidth="15"
              strokeLinecap="round"
              d="M355 550 Q414 591 461 521 M601 484 Q643 525 686 458"
            />
          </g>
        </svg>
      </div>
    </div>
  );
}

export function PasswordToggle({
  locale,
  visible,
  onToggle,
}: {
  locale: Locale;
  visible: boolean;
  onToggle: () => void;
}) {
  const toggle =
    locale === "es-MX"
      ? visible
        ? "Ocultar contraseña"
        : "Mostrar contraseña"
      : visible
        ? "Hide password"
        : "Show password";
  return (
    <button type="button" onClick={onToggle}>
      <span className="ari-toggle-label">{toggle}</span>
      <svg
        aria-hidden="true"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
        <circle cx="12" cy="12" r="3" />
        {visible && <path d="M3 3L21 21" />}
      </svg>
    </button>
  );
}
