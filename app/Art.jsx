import { useState } from "react";
import { pictures } from "./photos";
// A small picture of an item, next to its name.
export default function Art({ p }) {
  const [lost, lose] = useState([]),
    photo = pictures(p).find((v) => !lost.includes(v.small));
  if (photo)
    return (
      <img
        className="gear"
        src={photo.small}
        alt=""
        loading="lazy"
        onError={() => lose((old) => [...old, photo.small])}
      />
    );
  const kind = p.art;
  // No photo yet: the item's initial, since a stock picture would show the wrong thing.
  if (!kind)
    return (
      <svg className="gear" viewBox="0 0 90 72" aria-hidden="true">
        <rect x="9" y="4" width="72" height="64" rx="12" fill="#e4eaf1" />
        <text
          x="45"
          y="47"
          textAnchor="middle"
          fontSize="32"
          fontWeight="600"
          fill="#6b7a8c"
        >
          {(p.name || "?").trim()[0]?.toUpperCase()}
        </text>
      </svg>
    );
  return (
    <svg className="gear" viewBox="0 0 90 72" aria-hidden="true">
      <defs>
        <linearGradient id={"g" + p.id} x2="0" y2="1">
          <stop stopColor="#141518" />
          <stop offset=".3" stopColor="#696d75" />
          <stop offset=".55" stopColor="#34373e" />
          <stop offset=".9" stopColor="#111217" />
        </linearGradient>
      </defs>
      <ellipse cx="45" cy="62" rx="31" ry="3" fill="#10141c" opacity=".1" />
      <g fill={"url(#g" + p.id + ")"} stroke="#17191e" strokeWidth="1.6">
        {kind === "lens" ? (
          <g transform="rotate(-35 45 36)">
            <rect x="12" y="17" width="64" height="39" rx="7" />
            <path d="M29 17v39m21-39v39" stroke="#ea694d" strokeWidth="3" />
            {[19, 22, 38, 41, 44, 55, 58, 61].map((x) => (
              <path key={x} d={"M" + x + " 18v37"} />
            ))}
            <ellipse cx="74" cy="36" rx="7" ry="19" />
            <ellipse cx="74" cy="36" rx="4" ry="14" fill="#203946" />
          </g>
        ) : kind === "light" ? (
          <g transform="rotate(12 45 36)">
            <rect x="12" y="19" width="40" height="32" rx="5" />
            <path d="M47 24L71 12v46L47 46Z" />
            <ellipse cx="71" cy="35" rx="10" ry="23" fill="#dcdee3" />
            <ellipse cx="69" cy="35" rx="6" ry="14" fill="#fffff7" />
            <path d="M28 37v20h23V41m-11 16v9" fill="none" strokeWidth="4" />
            <path d="M17 29h20m-20 4h20m-20 4h7" stroke="black" />
          </g>
        ) : kind === "mic" ? (
          <g transform="rotate(-35 45 36)">
            <rect x="7" y="30" width="76" height="13" rx="5" />
            {Array.from({ length: 13 }, (_, i) => (
              <path key={i} d={"M" + (36 + 3 * i) + " 31v10"} />
            ))}
          </g>
        ) : (
          <>
            {kind === "gimbal" && (
              <path
                d="M15 25v23h57V19M45 48v19M6 18v30M81 18v30"
                strokeWidth="7"
                fill="none"
              />
            )}
            <g
              transform={kind === "gimbal" ? "translate(19 -1) scale(.6)" : ""}
            >
              <rect x="11" y="19" width="65" height="37" rx="6" />
              <rect x="12" y="21" width="15" height="37" rx="5" />
              <path d="M31 20l5-9h20l4 9" />
              <rect x="14" y="14" width="10" height="6" rx="2" />
              <circle cx="68" cy="25" r="2" fill="#ff6045" />
              <circle
                cx="48"
                cy="39"
                r="21"
                stroke={p.id === 1 ? "#c95234" : "#121418"}
              />
              <circle cx="51" cy="40" r="17" />
              <circle cx="51" cy="40" r="12" fill="#10151e" stroke="#767b86" />
              <circle cx="51" cy="40" r="7" fill="#273847" />
              <ellipse
                cx="48"
                cy="36"
                rx="4"
                ry="2"
                fill="#b3d2e7"
                stroke="none"
              />
            </g>
          </>
        )}
      </g>
    </svg>
  );
}
