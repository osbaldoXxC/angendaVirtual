import { useEffect, useRef, useState } from "react";
import type { Locale } from "./messages";

// All joints use the coordinates of the approved 1254 x 1254 portrait.
function MobileBody() {
  return (
    <g className="ari-mobile">
      <g className="ari-tail">
        <path
          fill="url(#ari-tail-color)"
          stroke="white"
          strokeWidth="8"
          d="M552 1192 Q789 977 765 831 C724 510 999 383 1177 543 C955 568 1227 743 1147 999 Q1042 1319 552 1192Z"
        />
        <path
          fill="#fff8f0"
          d="M769 831 C724 510 999 383 1177 543 C962 566 1187 720 1114 957 Q1105 847 979 783 Q1010 845 996 872 C965 803 842 790 859 692 Q804 729 769 831Z"
        />
      </g>
      <path
        fill="url(#ari-coat)"
        stroke="white"
        strokeWidth="7"
        d="M340 1000 Q329 727 464 622 L618 634 Q659 705 669 852 L642 829 Q642 916 749 1036 L711 1202 H317Z"
      />
      <ellipse fill="#ab92dd" cx="387" cy="1094" rx="119" ry="120" />
      <ellipse fill="#a28ad6" cx="658" cy="1091" rx="99" ry="108" />
      <path
        fill="#8369be"
        d="M362 897 Q447 998 440 1195 L479 1198 Q499 984 559 939Z"
      />
      <path fill="#ad94df" d="M477 1178 Q482 972 611 855 L550 1177Z" />
      <path
        fill="#fff8f0"
        d="M380 859 C353 766 439 733 470 665 L602 657 C717 840 492 842 476 991 Q358 940 422 813Z"
      />
      <path
        fill="#eed8fa"
        d="M312 1210 Q326 1126 410 1171 Q438 1186 442 1215 Q449 1157 505 1157 Q556 1153 568 1210 Q604 1128 674 1185 Q718 1244 604 1234 L410 1244 Q319 1245 312 1210Z"
      />
      <path
        stroke="#a68bd4"
        strokeWidth="8"
        strokeLinecap="round"
        d="M369 1232l6-26 M411 1229l-2-23 M474 1234l3-28 M522 1234l-5-32 M607 1229l-5-25 M654 1228l-10-25"
      />
      <g className="ari-arm">
        <path
          fill="#a78cdc"
          d="M428 877 Q391 953 332 958 Q272 962 234 875 Q231 805 331 821 Q421 783 428 877Z"
        />
        <g className="ari-wrist">
          <path
            fill="#a78cdc"
            d="M241 887 C100 721 296 680 333 821 Q351 902 241 887Z"
          />
          <ellipse
            fill="#f0dbfa"
            cx="266"
            cy="825"
            rx="30"
            ry="25"
            transform="rotate(-20 266 825)"
          />
          <g fill="#f0dbfa">
            <circle cx="216" cy="807" r="15" />
            <circle cx="238" cy="776" r="16" />
            <circle cx="270" cy="768" r="15" />
          </g>
        </g>
      </g>
    </g>
  );
}
function MobileFace() {
  return (
    <g className="ari-mobile">
      <path
        fill="url(#ari-coat)"
        stroke="white"
        strokeWidth="8"
        d="M221 562 Q77 436 69 208 Q66 63 396 306 L495 285 C757 -224 842 95 776 432 Q798 462 839 448 L772 545 L817 551 C704 738 407 766 249 698 L276 688 Q169 665 151 624 Q190 624 221 562Z"
      />
      <path
        fill="#eed6f8"
        d="M234 510 Q96 356 112 230 Q124 154 331 337 Q266 400 234 510Z M597 293 Q712 1 739 99 Q778 223 725 401 Q673 318 597 293Z"
      />
      <path
        fill="#fff8f0"
        d="M151 624 Q224 620 267 593 Q314 578 359 596 Q424 621 493 595 Q546 547 600 557 Q663 535 696 503 Q739 458 839 448 L772 545 L817 551 C704 738 407 766 249 698 L276 688 Q169 665 151 624Z"
      />
      <path
        fill="#ffe39e"
        d="M484 334 A35 35 0 1 0 526 366 A29 29 0 0 1 484 334Z"
      />
      <path
        fill="#321e39"
        d="M322 452 Q367 380 417 420 Q371 411 322 452 M585 379 Q605 316 657 358 Q616 348 585 379 M550 571 Q563 562 598 567 Q612 572 590 599 Q580 615 550 583Z"
      />
      <path
        stroke="#321e39"
        strokeWidth="10"
        strokeLinecap="round"
        d="M534 633 Q577 666 620 602"
      />
      <g className="ari-tongue">
        <path fill="#542945" d="M535 635 Q589 665 617 608 Q613 689 535 635" />
        <path
          fill="#ec8aab"
          stroke="#bc597f"
          strokeWidth="5"
          d="M551 648 Q585 653 606 631 C623 735 598 809 554 788 Q530 770 552 719 Q569 683 551 648Z"
        />
        <path
          stroke="#c05a7a"
          strokeWidth="6"
          strokeLinecap="round"
          d="M581 658 Q593 706 573 743"
        />
      </g>
    </g>
  );
}
export function AriLogin({ locale }: { locale: Locale }) {
  const [playback, setPlayback] = useState<"off" | "playing" | "paused">(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "off"
      : "playing",
  );
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPlayback(preference.matches ? "off" : "playing");
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  const paused = playback !== "playing";
  const action =
    locale === "es-MX"
      ? {
          off: "Animar a Ari",
          playing: "Pausar animaciones de Ari",
          paused: "Reanudar animaciones de Ari",
        }[playback]
      : {
          off: "Animate Ari",
          playing: "Pause Ari animations",
          paused: "Resume Ari animations",
        }[playback];
  const gaze = useRef<SVGGElement>(null);
  useEffect(() => {
    const eyes = gaze.current;
    if (paused || !eyes) return;

    let idle: number | undefined;
    function reset() {
      window.clearTimeout(idle);
      eyes?.removeAttribute("transform");
    }
    function follow(event: PointerEvent) {
      const rect = eyes?.ownerSVGElement?.getBoundingClientRect();
      if (!rect) return;
      const dx = event.clientX - rect.left - rect.width * 0.41;
      const dy = event.clientY - rect.top - rect.height * 0.4;
      const scale = Math.max(rect.width * 0.22, Math.hypot(dx, dy));
      eyes?.setAttribute(
        "transform",
        "translate(" + (dx * 32) / scale + " " + (dy * 23) / scale + ")",
      );
      window.clearTimeout(idle);
      idle = window.setTimeout(reset, 2100);
    }

    window.addEventListener("pointermove", follow);
    window.addEventListener("pointerdown", follow, { passive: true });
    return () => {
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerdown", follow);
      reset();
    };
  }, [paused]);
  return (
    <div className="ari-scene" data-motion={playback}>
      <button
        className="ari-motion"
        type="button"
        onClick={() => setPlayback(paused ? "playing" : "paused")}
        aria-label={action}
        title={action}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            d={paused ? "M5 2L18 10L5 18Z" : "M4 3H8V17H4Z M12 3H16V17H12Z"}
          />
        </svg>
        {playback === "off" && <span>{action}</span>}
      </button>
      <div className="ari-portrait" aria-hidden="true">
        <img src="/ari.png" alt="" width="1254" height="1254" />
        {/* Eye contours in the coordinate system of Ari's original illustration. */}
        <svg viewBox="0 0 1254 1254" fill="none">
          <defs>
            <linearGradient id="ari-coat" x2="0.5" y2="1">
              <stop stopColor="#b49ae4" />
              <stop offset="1" stopColor="#9377cf" />
            </linearGradient>
            <linearGradient id="ari-tail-color" x2="0.5" y2="1">
              <stop stopColor="#a68cdc" />
              <stop offset="1" stopColor="#785cb6" />
            </linearGradient>
            <clipPath id="ari-eyes">
              <path d="M359 596 C292 516 384 431 448 495 Q490 540 474 603 Q415 618 359 596 M600 557 C573 493 596 399 644 402 Q707 404 698 509 L669 536 Z" />
            </clipPath>
          </defs>
          <MobileBody />
          <g className="ari-head">
            <MobileFace />
            <g className="ari-open" clipPath="url(#ari-eyes)">
              <path fill="#fffafd" d="M300 390H710V622H300Z" />
              <g ref={gaze}>
                <g fill="#321e39">
                  <ellipse
                    cx="411"
                    cy="550"
                    rx="46"
                    ry="58"
                    transform="rotate(-19 411 550)"
                  />
                  <ellipse
                    cx="645"
                    cy="492"
                    rx="39"
                    ry="57"
                    transform="rotate(-11 645 492)"
                  />
                </g>
                <g fill="white">
                  <ellipse cx="416" cy="518" rx="11" ry="16" />
                  <ellipse cx="645" cy="456" rx="10" ry="15" />
                </g>
              </g>
              <path
                fill="#321e39"
                d="M319 595 Q337 463 449 494 L402 447H311Z M591 447 Q655 380 707 488 L697 382H589Z"
              />
            </g>
            <g className="ari-closed">
              <g id="ari-lids">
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
            </g>
            <use className="ari-blink" href="#ari-lids" />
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
