import { useState } from "react";
import type { Locale } from "./messages";
import { Glyph } from "./WorkspaceNavigation";

export function DayPicker({
  locale,
  anchor,
  select,
}: {
  locale: Locale;
  anchor: Date;
  select: (day: Date) => void;
}) {
  const es = locale === "es-MX";
  const [offset, setOffset] = useState(0);
  const year = anchor.getFullYear(),
    month = anchor.getMonth();
  const first = new Date(year, month + offset, 1);
  const leading = (first.getDay() + 6) % 7;
  const count = new Date(year, month + offset + 1, 0).getDate();
  const dayName = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const long = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
  const monday = anchor.getDate() - ((anchor.getDay() + 6) % 7);
  function control(day: Date, small: boolean) {
    const selected = day.getTime() === anchor.getTime();
    return (
      <button
        key={day.getTime()}
        type="button"
        aria-label={long.format(day)}
        aria-pressed={selected}
        style={
          !small && day.getDate() === 1
            ? { gridColumnStart: leading + 1 }
            : undefined
        }
        onClick={() => select(day)}
      >
        {day.getDate()}
      </button>
    );
  }
  const labels = Array.from({ length: 7 }, (_, i) => (
    <span key={i}>
      {dayName.format(new Date(year, month, monday + i)).slice(0, 2)}
    </span>
  ));
  return (
    <aside
      className="av-picker"
      aria-label={es ? "Elegir fecha" : "Choose date"}
    >
      <div className="av-picker-month">
        <div className="av-picker-head">
          <strong>
            {new Intl.DateTimeFormat(locale, {
              month: "long",
              year: "numeric",
            }).format(first)}
          </strong>
          <button
            type="button"
            aria-label={es ? "Mes anterior" : "Previous month"}
            onClick={() => setOffset(offset - 1)}
          >
            <Glyph name="left" />
          </button>
          <button
            type="button"
            aria-label={es ? "Mes siguiente" : "Next month"}
            onClick={() => setOffset(offset + 1)}
          >
            <Glyph name="right" />
          </button>
        </div>
        <div className="av-picker-grid">
          {labels}
          {Array.from({ length: count }, (_, i) =>
            control(new Date(year, month + offset, i + 1), false),
          )}
        </div>
      </div>
      <div className="av-picker-grid av-picker-week">
        {labels}
        {Array.from({ length: 7 }, (_, i) =>
          control(new Date(year, month, monday + i), true),
        )}
      </div>
    </aside>
  );
}

// Palette-driven scenery is decorative. Keep it separate from Ari's artwork.
export function NightLake() {
  return (
    <svg
      className="night-lake"
      aria-hidden="true"
      viewBox="0 0 1380 230"
      preserveAspectRatio="xMaxYMid slice"
    >
      <defs>
        <radialGradient
          id="night-sky"
          cx=".72"
          cy=".75"
          r=".52"
          gradientTransform="translate(0 -0.6) scale(1 1.8)"
        >
          <stop stopColor="var(--lake-bright)" />
          <stop offset=".42" stopColor="var(--lake-middle)" />
          <stop offset="1" stopColor="var(--lake-deep)" />
        </radialGradient>
        <linearGradient id="night-water">
          <stop stopColor="var(--lake-deep)" />
          <stop offset=".48" stopColor="var(--lake-middle)" />
          <stop offset=".59" stopColor="var(--lake-bright)" />
          <stop offset=".71" stopColor="var(--lake-middle)" />
          <stop offset="1" stopColor="var(--lake-deep)" />
        </linearGradient>
        <radialGradient id="moon-shine">
          <stop stopColor="var(--lake-snow)" stopOpacity=".8" />
          <stop offset=".28" stopColor="var(--lake-snow)" stopOpacity=".6" />
          <stop offset="1" stopColor="var(--lake-bright)" stopOpacity="0" />
        </radialGradient>
        <path
          id="lake-pine"
          d="M0 0Q-4 20-18 37L-7 34Q-11 47-29 61L-12 57Q-21 72-36 84L-17 81Q-28 99-46 108L-19 104Q-30 121-54 133L-5 126V156H5V126L54 133Q31 121 19 104L46 108Q29 99 17 81L36 84Q20 71 12 57L29 61Q13 49 7 34L18 37Q4 20 0 0"
        />
        <path
          id="lake-bush"
          d="M0 0Q7-18 29-3Q7-40 46-8Q29-60 60-12Q64-51 75-9Q109-42 87-2Q106-21 115 2Z"
        />
        <path id="lake-star" d="M-3 0Q0 0 0-4Q0 0 3 0Q0 0 0 4Q0 0-3 0" />
      </defs>
      <path fill="url(#night-sky)" d="M0 0h1380v230H0z" />
      <g fill="var(--lake-snow)">
        {[
          [535, 71],
          [612, 34],
          [646, 88],
          [692, 18],
          [733, 59],
          [770, 46],
          [834, 25],
          [880, 70],
          [902, 37],
          [1033, 46],
          [1080, 18],
          [1179, 74],
          [1145, 27],
          [1254, 36],
          [1300, 74],
          [465, 21],
          [1045, 71],
          [719, 87],
        ].map(([x, y], i) => (
          <use
            key={x}
            href="#lake-star"
            transform={`translate(${x} ${y}) scale(${[0.5, 1, 0.7][i % 3]})`}
          />
        ))}
      </g>
      <circle cx="957" cy="52" r="80" fill="url(#moon-shine)" />
      <path
        fill="var(--lake-snow)"
        d="M961 30a21 21 0 1 0 20 33 21 21 0 0 1-20-33"
      />
      <path
        fill="var(--lake-middle)"
        d="M220 202L492 142 572 126 654 105 683 119 704 116 734 123 817 87 885 103 952 125 1039 105 1090 122 1200 79 1260 112 1380 65V230H220Z"
      />
      <path
        fill="var(--lake-bright)"
        d="M817 87L845 111 859 112 851 107 894 125 883 114 952 126 884 102ZM963 125L984 133 1039 105 1010 114 1013 110ZM1200 79L1179 103 1190 99 1153 116 1174 112 1128 128 1090 122Z"
      />
      <path
        fill="var(--lake-deep)"
        d="M0 230L477 168 578 151 630 153 688 143 710 147 737 139 803 154 835 146 888 155 968 153 1002 150 1056 142 1098 149 1168 133 1280 111 1380 98V230Z"
      />
      <path fill="url(#night-water)" d="M396 169H1360V230H396Z" />
      <path
        stroke="var(--lake-snow)"
        opacity=".75"
        d="M668 169H1087M792 182h113m67 3h67m-219 5h70m106 14h147m-321 7h67m-160-8h68m121 14h121"
      />
      <path
        fill="var(--lake-snow)"
        opacity=".83"
        d="M904 169H1019L973 171 986 174 928 175 947 172ZM934 178L978 177 969 180 1004 182 917 182 946 180ZM935 187L979 185 971 188 1009 190 923 192 955 189ZM918 197L981 195 967 199 995 200 933 201 956 199ZM943 208L1003 206 979 210 985 212 936 212ZM927 219L977 218 963 222Z"
      />
      <g fill="var(--lake-shadow)">
        <path d="M0 230V199Q280 211 474 164Q564 150 661 191L798 230ZM1032 230L1122 205Q1261 164 1380 138V230Z" />
        <use href="#lake-pine" transform="translate(1326 3) scale(1.15)" />
        <use href="#lake-pine" transform="translate(1281 44) scale(.92)" />
        <use href="#lake-pine" transform="translate(1373 48) scale(.93)" />
        <use href="#lake-pine" transform="translate(610 121) scale(.52)" />
        <use href="#lake-pine" transform="translate(639 139) scale(.44)" />
        <use href="#lake-pine" transform="translate(570 139) scale(.28)" />
        <use href="#lake-bush" transform="translate(476 174) scale(.7)" />
        <use href="#lake-bush" transform="translate(655 229)" />
        <use href="#lake-bush" transform="translate(1010 231) scale(.8)" />
        <use href="#lake-bush" transform="translate(1270 188)" />
        <path d="M508 230Q555 144 648 230M1206 230Q1290 155 1339 230" />
      </g>
      <path
        fill="var(--lake-middle)"
        d="M511 222Q551 174 603 210L570 203 597 222 556 205ZM1260 217Q1310 161 1367 209L1336 201 1351 216 1310 199Z"
      />
    </svg>
  );
}

export function EmptySchedule() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 240 162"
      className="empty-illustration"
    >
      <ellipse
        cx="117"
        cy="144"
        rx="108"
        ry="15"
        fill="var(--lake-shadow)"
        opacity=".75"
      />
      <g transform="rotate(-8 118 100)">
        <path
          d="M48 128L83 43 176 41 140 145 86 146Z"
          fill="var(--lake-deep)"
          stroke="var(--lake-middle)"
          strokeWidth="6"
          strokeLinejoin="round"
        />
        <path
          d="M76 44Q75 35 85 35H183Q191 35 192 43L202 137Q203 146 193 146H96Q85 146 84 137Z"
          fill="var(--lake-snow)"
          stroke="var(--lake-snow)"
          strokeWidth="3"
        />
        <path
          d="M75 45Q74 33 85 33H182Q191 33 192 43L194 61H77Z"
          fill="var(--palette-button)"
        />
        {[97, 131, 165].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <circle cy="44" r="5" fill="var(--lake-deep)" />
            <path
              d="M-10 31C-10 9 10 10 0 44"
              fill="none"
              stroke="var(--lake-snow)"
              strokeWidth="6"
              strokeLinecap="round"
            />
          </g>
        ))}
        {Array.from({ length: 12 }, (_, i) => (
          <rect
            key={i}
            x={93 + 24 * (i % 4) + Math.floor(i / 4) * 2}
            y={71 + 21 * Math.floor(i / 4)}
            rx="3"
            width="17"
            height="14"
            fill="var(--lake-snow)"
            opacity=".75"
          />
        ))}
      </g>
      <circle
        cx="198"
        cy="120"
        r="26"
        fill="var(--palette-button)"
        stroke="var(--lake-middle)"
        strokeWidth="3"
      />
      <path
        d="M186 119l9 9 15-17"
        stroke="var(--on-primary)"
        strokeWidth="6"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        fill="var(--lake-snow)"
        d="M27 72Q39 72 40 57Q41 72 54 72Q41 73 40 87Q39 73 27 72M205 15Q218 14 219 0Q221 14 234 15Q221 16 219 30Q218 16 205 15"
      />
    </svg>
  );
}
