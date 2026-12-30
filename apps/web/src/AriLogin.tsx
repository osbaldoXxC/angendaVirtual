import { images } from "./brand-assets";
import { useEffect, useRef } from "react";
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
// The backdrop has its own coordinates so resizing never changes Ari's gaze.
function MoonGarden() {
  return (
    <div className="ari-garden" aria-hidden="true">
      <svg className="ari-moon" viewBox="0 0 360 360">
        <defs>
          <radialGradient id="moonlight" cx=".48" cy=".13" r=".86">
            <stop stopColor="var(--ds-color-scene-light)" />
            <stop offset=".58" stopColor="var(--ds-color-scene-bright)" />
            <stop offset="1" stopColor="var(--ds-color-primary-glow)" />
          </radialGradient>
          <linearGradient id="moon-rim" x2="0" y2="1">
            <stop stopColor="white" stopOpacity=".74" />
            <stop
              offset=".7"
              stopColor="var(--ds-color-scene-light)"
              stopOpacity="0"
            />
          </linearGradient>
        </defs>
        <circle
          cx="180"
          cy="180"
          r="179"
          fill="url(#moonlight)"
          stroke="url(#moon-rim)"
          strokeWidth="2"
        />
        <g fill="var(--ds-color-primary-glow)" opacity=".34">
          <ellipse
            cx="103"
            cy="43"
            rx="33"
            ry="10"
            transform="rotate(-30 103 43)"
          />
          <ellipse
            cx="142"
            cy="56"
            rx="24"
            ry="11"
            transform="rotate(-24 142 56)"
          />
          <ellipse
            cx="216"
            cy="22"
            rx="24"
            ry="8"
            transform="rotate(14 216 22)"
          />
          <ellipse
            cx="269"
            cy="62"
            rx="32"
            ry="13"
            transform="rotate(32 269 62)"
          />
          <ellipse
            cx="322"
            cy="114"
            rx="17"
            ry="33"
            transform="rotate(-28 322 114)"
          />
          <ellipse
            cx="31"
            cy="129"
            rx="13"
            ry="31"
            transform="rotate(24 31 129)"
          />
          <path d="M165 96q22-22 37 4t-12 36q-38 8-25-40M51 86q-9-17 12-28t24 5q-13 20-36 23M288 92q14-5 18 12t-16 15q-18-19-2-27" />
        </g>
      </svg>
      <svg
        className="ari-hills"
        viewBox="0 0 648 592"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="hill" x2=".1" y2=".46">
            <stop stopColor="var(--ds-color-scene-middle)" />
            <stop offset="1" stopColor="var(--ds-color-primary-glow)" />
          </linearGradient>
          <path
            id="star"
            d="M0-16C2-3 3-2 15 0 3 2 2 3 0 16-2 3-3 2-15 0-3-2-2-3 0-16"
          />
          <path id="leaf" d="M0 0Q-17-24 2-48Q17-24 0 0" />
          <g id="sprig" fill="var(--ds-color-scene-shadow)">
            <path d="M0 0Q-30-73-4-140Q-26-63 6 0" />
            <use
              href="#leaf"
              transform="translate(-12 -55) rotate(-52) scale(1.1)"
            />
            <use href="#leaf" transform="translate(-13 -71) rotate(44)" />
            <use
              href="#leaf"
              transform="translate(-12 -92) rotate(-37) scale(.85)"
            />
            <use
              href="#leaf"
              transform="translate(-9 -111) rotate(41) scale(.82)"
            />
            <use
              href="#leaf"
              transform="translate(-5 -134) rotate(8) scale(.77)"
            />
          </g>
          <g id="blossom" fill="var(--ds-color-scene-bright)">
            <path d="M0 0q-16-23-2-24 10 0 5 17Q17-22 22-10 26 1 6 1 23 8 13 14 6 18 0 4-5 19-13 12-20 6-6 1-24 4-22-7-19-19 0 0" />
            <circle r="4" fill="white" />
          </g>
          <g id="garden-edge">
            <path
              fill="var(--ds-color-scene-shadow)"
              d="M0 592V462Q32 471 28 568Q42 501 82 448Q39 506 34 561Q59 520 120 518Q64 539 46 580Q106 542 155 545Q116 556 108 592Z"
            />
            <use href="#sprig" transform="translate(-5 519) rotate(14)" />
            <use
              href="#sprig"
              transform="translate(24 605) rotate(27) scale(1.1)"
            />
            <use
              href="#sprig"
              transform="translate(64 614) rotate(51) scale(.8)"
            />
            <use
              href="#sprig"
              transform="translate(26 595) rotate(-4) scale(.78)"
            />
            <use href="#blossom" transform="translate(90 445) rotate(19)" />
            <use
              href="#blossom"
              transform="translate(166 539) rotate(-12) scale(.6)"
            />
          </g>
        </defs>
        <g fill="var(--ds-color-warning-surface)">
          <use href="#star" x="132" y="48" />
          <use href="#star" x="548" y="60" />
          <use href="#star" x="53" y="162" />
          <use href="#star" transform="translate(88 208) scale(.35)" />
          <use href="#star" transform="translate(533 208) scale(.35)" />
        </g>
        <g fill="var(--ds-color-banner-text)">
          <use href="#star" transform="translate(74 91) scale(.36)" />
          <use href="#star" transform="translate(450 36) scale(.37)" />
          <use href="#star" transform="translate(510 109) scale(.32)" />
          <use href="#star" transform="translate(608 101) scale(.38)" />
        </g>
        <g fill="var(--ds-color-scene-bright)">
          <use href="#star" transform="translate(112 123) scale(.35)" />
          <use href="#star" transform="translate(574 157) scale(.8)" />
        </g>
        <path
          fill="url(#hill)"
          d="M0 315C110 197 167 362 361 310S550 204 648 216V592H0Z"
        />
        <path
          fill="url(#hill)"
          d="M0 296C110 308 165 407 316 331S428 359 556 295Q610 264 648 270V592H0Z"
        />
        <path
          fill="url(#hill)"
          d="M0 428Q105 337 238 390T506 364Q590 315 648 343V592H0Z"
        />
        <path
          fill="var(--ds-color-banner-base)"
          d="M0 513Q51 491 81 546Q261 451 536 527Q614 533 648 502V592H0Z"
        />
        <ellipse
          fill="var(--ds-color-scene-shadow)"
          cx="324"
          cy="512"
          rx="118"
          ry="11"
          opacity=".6"
        />
        <use href="#garden-edge" />
        <use
          href="#garden-edge"
          transform="translate(648 83) scale(-.84 .86)"
        />
      </svg>
    </div>
  );
}

export function LoginIcon({
  name,
}: {
  name: "sun" | "mail" | "arrow" | "lock";
}) {
  const paths = {
    sun: "M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2M18 12a6 6 0 1 1-12 0 6 6 0 1 1 12 0",
    mail: "M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM3 6l9 7 9-7",
    lock: "M5 10h14q2 0 2 2v8q0 2-2 2H5q-2 0-2-2v-8q0-2 2-2ZM7 10V7a5 5 0 0 1 10 0v3m-5 5v3",
    arrow: "M3 12h18m-7-7 7 7-7 7",
  };
  return (
    <svg
      aria-hidden="true"
      className={"login-" + name}
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "arrow" ? 2.6 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function AriLogin() {
  const gaze = useRef<SVGGElement>(null);
  useEffect(() => {
    const eyes = gaze.current;
    if (!eyes) return;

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
  }, []);
  return (
    <div className="ari-scene">
      <MoonGarden />
      <div className="ari-portrait" aria-hidden="true">
        <img src={images.ari} alt="" width="1254" height="1254" />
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
