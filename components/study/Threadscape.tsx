export function LoomMark() {
  return (
    <svg
      width="36"
      height="36"
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className="lm-mark"
    >
      <g stroke="currentColor" strokeWidth="3.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 17 17 4Q20 1 23 4l4 4M4 26 22 8M8 31 30 9" />
        <path d="M36 23 23 36Q20 39 17 36l-4-4M36 14 18 32M32 9 10 31" />
        <path d="M4 17l4 4m4 4 4 4m4-18 4 4m4 4 8 8M4 26l8 8M28 6l8 8" />
      </g>
    </svg>
  );
}

// A small engraved landscape drawn with long threads rather than a bitmap.
const hills = [
  "M5 137 Q72 129 112 109 C149 91 155 106 197 88 S254 57 290 73 S351 47 396 46 C426 45 460 85 495 79 S568 56 642 65",
  "M0 152 C101 148 107 122 152 119 S226 72 278 85 S333 94 383 81 C452 63 471 24 510 36 S579 93 659 78",
  "M32 148 C95 142 155 108 192 108 S241 122 288 106 C362 81 371 60 404 65 S453 97 493 89 C530 81 567 48 592 50 S640 75 680 77",
  "M0 168 C55 152 145 147 227 125 S316 117 339 119 C383 123 435 84 473 79 S549 122 679 98",
  "M155 173 Q252 137 332 133 C413 129 438 117 478 107 S560 61 609 80 S647 92 684 89",
];
export function Threadscape({ prefix = "lm" }: { prefix?: string }) {
  return (
    <svg
      className="lm-scape"
      viewBox="0 0 640 175"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <linearGradient id={prefix + "-horizon"}>
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".23" stopColor="white" stopOpacity=".5" />
          <stop offset=".5" stopColor="white" />
          <stop offset=".85" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={prefix + "-fog"} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="white" />
          <stop offset=".6" stopColor="white" />
          <stop offset=".98" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <mask id={prefix + "-edge"}>
          <rect width="640" height="175" fill={"url(#" + prefix + "-horizon)"} />
        </mask>
        <mask id={prefix + "-valley"}>
          <rect width="640" height="175" fill={"url(#" + prefix + "-fog)"} />
        </mask>
        {hills.map((d, i) => (
          <path d={d} id={prefix + "-slope" + i} key={d} />
        ))}
        <g
          id={prefix + "-bird"}
          fill="none"
          stroke="rgb(42 80 71)"
          strokeWidth="1.1"
          strokeLinecap="round"
        >
          <path d="M0 0q5 -1 8 3q2 -5 8 -6" />
        </g>
      </defs>
      <g mask={"url(#" + prefix + "-valley)"}>
        <g mask={"url(#" + prefix + "-edge)"}>
          <circle cx="318" cy="54" r="25" fill="rgb(230 168 103)" opacity=".85" />
          {hills.map((d, i) => (
            <g key={d}>
              <path d={d + " V240H0Z"} fill="var(--paper)" />
              <path d={d + " V240H0Z"} fill="currentColor" opacity={0.04 + i * 0.018} />
              <g fill="none" stroke="currentColor" strokeWidth={0.86} opacity={0.31 + i * 0.105}>
                {Array.from({ length: 41 }, (_, n) => {
                  const x = n * (i % 2 === 0 ? -2.2 : 2.6);
                  const y = n * 2.68;
                  return (
                    <use
                      key={n}
                      href={"#" + prefix + "-slope" + i}
                      transform={`translate(${x} ${y}) scale(${1 - x / 1100} ${1 - n * 0.002})`}
                    />
                  );
                })}
              </g>
            </g>
          ))}
          <use href={"#" + prefix + "-bird"} transform="translate(228 51) rotate(-8) scale(.74)" />
          <use href={"#" + prefix + "-bird"} transform="translate(244 37) rotate(4) scale(.96)" />
          <use href={"#" + prefix + "-bird"} transform="translate(264 42) rotate(9) scale(.56)" />
        </g>
      </g>
    </svg>
  );
}
