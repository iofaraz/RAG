// Hand-drawn SVG food stickers (100x100 viewBox). Every food in knowledge-graph.json maps to a drawing here.
// Each drawing is rendered twice: once as a thick cream outline (the "sticker" edge), once in colour.

const CREAM = "#fff6e6";
const INK = "#1a0805";

const leafPath = (x, y, s = 1, rot = 0, fill = "#3ccf6e") => (
  <path
    transform={`translate(${x} ${y}) rotate(${rot}) scale(${s})`}
    d="M0 0C-10-8-8-22 0-28C8-22 10-8 0 0Z"
    fill={fill}
  />
);

// Each kind: (colours, outlinePass) => JSX. In the outline pass only flat shapes are drawn.
const KINDS = {
  round: ([a, b], o) => (
    <>
      <circle cx="50" cy="56" r="33" fill={a} />
      {!o && <ellipse cx="38" cy="43" rx="8" ry="11" fill="#fff" opacity="0.28" transform="rotate(30 38 43)" />}
      <path d="M50 24 C50 16 53 12 57 9" stroke={o ? CREAM : "#5a3a1a"} strokeWidth="4" strokeLinecap="round" fill="none" />
      {leafPath(55, 22, 0.8, 70, o ? CREAM : b)}
    </>
  ),
  strawberry: ([a], o) => (
    <>
      <path d="M50 90C24 74 16 52 22 40C28 28 42 32 50 36C58 32 72 28 78 40C84 52 76 74 50 90Z" fill={a} />
      {!o &&
        [[38, 50], [52, 48], [64, 52], [44, 64], [58, 66], [50, 78], [34, 62], [68, 64]].map(([x, y]) => (
          <ellipse key={`${x}${y}`} cx={x} cy={y} rx="1.8" ry="2.6" fill="#ffe14d" />
        ))}
      {leafPath(50, 40, 0.9, 0, o ? CREAM : "#3ccf6e")}
      {leafPath(50, 40, 0.8, -55, o ? CREAM : "#3ccf6e")}
      {leafPath(50, 40, 0.8, 55, o ? CREAM : "#3ccf6e")}
    </>
  ),
  cluster: ([a, b], o) => (
    <>
      {[[34, 62, 20], [64, 60, 20], [49, 36, 20], [48, 74, 14]].map(([x, y, r]) => (
        <g key={`${x}${y}`}>
          <circle cx={x} cy={y} r={r} fill={a} />
          {!o && <circle cx={x - r * 0.3} cy={y - r * 0.3} r={r * 0.28} fill="#fff" opacity="0.3" />}
          {!o && b && <circle cx={x + r * 0.2} cy={y + r * 0.15} r={r * 0.15} fill={b} />}
        </g>
      ))}
    </>
  ),
  banana: ([a], o) => (
    <>
      <path d="M18 34C20 70 52 92 88 70C90 66 86 64 82 66C58 78 36 62 32 30C32 24 20 26 18 34Z" fill={a} />
      <path d="M18 32C16 26 22 22 28 24L32 30L22 38Z" fill={o ? CREAM : "#6b4a1a"} />
      {!o && <path d="M26 40C32 64 52 76 78 70" stroke="#b78a00" strokeWidth="2.5" fill="none" strokeLinecap="round" opacity="0.6" />}
    </>
  ),
  avocado: ([a, b], o) => (
    <>
      <path d="M50 8C70 8 70 36 80 56C90 78 72 94 50 94C28 94 10 78 20 56C30 36 30 8 50 8Z" fill={b} />
      {!o && <path d="M50 18C64 18 64 40 72 58C80 76 66 86 50 86C34 86 20 76 28 58C36 40 36 18 50 18Z" fill={a} />}
      {!o && <circle cx="50" cy="64" r="14" fill="#7a4a24" />}
      {!o && <circle cx="45" cy="59" r="4" fill="#fff" opacity="0.3" />}
    </>
  ),
  leaf: ([a, b], o) => (
    <>
      <path d="M50 94C14 78 6 40 28 20C42 8 62 10 76 24C94 44 82 80 50 94Z" fill={a} />
      {!o && (
        <g stroke={b} strokeWidth="3" strokeLinecap="round" fill="none">
          <path d="M50 92V30" />
          <path d="M50 70L30 52M50 56L70 40M50 78L72 62M50 46L34 34" />
        </g>
      )}
    </>
  ),
  broccoli: ([a, b], o) => (
    <>
      <path d="M42 94L40 66H60L58 94Z" fill={b} />
      {[[30, 52, 20], [70, 52, 20], [50, 38, 24], [38, 66, 14], [64, 66, 14]].map(([x, y, r]) => (
        <circle key={`${x}${y}`} cx={x} cy={y} r={r} fill={a} />
      ))}
      {!o && [[44, 34], [60, 42], [30, 50], [72, 50]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3" fill="#fff" opacity="0.2" />)}
    </>
  ),
  carrot: ([a, b], o) => (
    <>
      <path d="M34 34C40 28 62 28 68 36C74 54 56 80 46 94C40 94 24 54 34 34Z" fill={a} transform="rotate(30 50 60)" />
      {!o && <path d="M44 52h12M40 64h10M46 76h8" stroke="#c43c00" strokeWidth="2.5" strokeLinecap="round" opacity="0.5" transform="rotate(30 50 60)" />}
      {leafPath(26, 24, 1, -20, o ? CREAM : b)}
      {leafPath(26, 24, 0.9, 25, o ? CREAM : b)}
      {leafPath(26, 24, 0.8, -60, o ? CREAM : b)}
    </>
  ),
  blob: ([a, b], o) => (
    <>
      <path d="M16 54C14 34 34 22 56 24C80 26 90 44 84 62C78 80 50 84 32 78C20 74 17 64 16 54Z" fill={a} />
      {!o && [[34, 46], [58, 40], [66, 62], [42, 66]].map(([x, y]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx="3" ry="2" fill={b} opacity="0.7" />)}
    </>
  ),
  bean: ([a, b], o) => (
    <>
      <path d="M22 52C16 30 40 18 62 24C86 30 90 56 70 72C52 86 28 78 22 52Z" fill={a} />
      {!o && <path d="M28 44C34 34 52 30 64 36" stroke={b} strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.5" />}
      {!o && <ellipse cx="44" cy="46" rx="10" ry="5" fill="#fff" opacity="0.18" transform="rotate(-18 44 46)" />}
    </>
  ),
  egg: ([a, b], o) => (
    <>
      <path d="M50 8C72 8 86 46 86 64C86 82 70 94 50 94C30 94 14 82 14 64C14 46 28 8 50 8Z" fill={a} />
      {!o && <ellipse cx="38" cy="40" rx="7" ry="12" fill="#fff" opacity="0.5" transform="rotate(18 38 40)" />}
      {!o && <circle cx="64" cy="70" r="3" fill={b} opacity="0.5" />}
    </>
  ),
  wedge: ([a, b], o) => (
    <>
      <path d="M10 62L70 22L92 44V76H10Z" fill={a} />
      {!o && <path d="M10 62L92 44V50L10 68Z" fill={b} opacity="0.25" />}
      {!o && [[34, 62, 5], [58, 58, 4], [76, 66, 6], [48, 72, 3.5]].map(([x, y, r]) => <circle key={`${x}${y}`} cx={x} cy={y} r={r} fill={b} opacity="0.55" />)}
    </>
  ),
  carton: ([a, b], o) => (
    <>
      <path d="M26 30L50 10L74 30V92H26Z" fill={a} />
      {!o && <rect x="26" y="52" width="48" height="24" fill={b} />}
      {!o && <circle cx="50" cy="64" r="6" fill="#fff" opacity="0.8" />}
      {!o && <path d="M26 30L50 10L74 30Z" fill="#fff" opacity="0.4" />}
    </>
  ),
  cup: ([a, b], o) => (
    <>
      <path d="M20 34H80L72 92H28Z" fill={a} />
      <rect x="16" y="26" width="68" height="12" rx="6" fill={b} />
      {!o && <circle cx="50" cy="22" r="10" fill={b} opacity="0.7" />}
      {!o && <path d="M32 54H68" stroke={b} strokeWidth="6" strokeLinecap="round" opacity="0.5" />}
    </>
  ),
  fish: ([a, b], o) => (
    <>
      <path d="M8 50C24 24 56 22 74 44L94 28V72L74 56C56 78 24 76 8 50Z" fill={a} />
      {!o && <path d="M26 40C40 36 54 40 62 48C52 56 38 60 26 58Z" fill={b} opacity="0.35" />}
      {!o && <circle cx="22" cy="46" r="3.6" fill={INK} />}
      {!o && <path d="M42 36C46 46 46 56 42 66" stroke={b} strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.6" />}
    </>
  ),
  shell: ([a, b], o) => (
    <>
      <path d="M10 70C6 40 28 12 50 12C72 12 94 40 90 70C88 84 72 90 50 90C28 90 12 84 10 70Z" fill={a} />
      {!o && (
        <g stroke={b} strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.6">
          <path d="M50 88V24M50 88L26 34M50 88L74 34M50 88L14 52M50 88L86 52" />
        </g>
      )}
    </>
  ),
  drumstick: ([a, b], o) => (
    <>
      <path d="M18 74C4 50 22 18 52 18C78 18 84 44 66 60C54 70 40 66 32 76Z" fill={a} />
      <rect x="62" y="62" width="9" height="30" rx="4.5" fill={o ? CREAM : b} transform="rotate(-42 66 76)" />
      <circle cx="86" cy="84" r="7" fill={o ? CREAM : b} />
      <circle cx="78" cy="90" r="6" fill={o ? CREAM : b} />
      {!o && <ellipse cx="38" cy="38" rx="9" ry="6" fill="#fff" opacity="0.28" transform="rotate(-30 38 38)" />}
    </>
  ),
  steak: ([a, b], o) => (
    <>
      <path d="M12 52C10 28 36 14 62 20C88 26 94 54 76 74C58 92 18 84 12 52Z" fill={a} />
      {!o && <path d="M30 40C40 34 52 40 50 50C48 60 36 56 30 40Z" fill={b} opacity="0.7" />}
      {!o && <path d="M58 56C66 52 74 58 70 66" stroke={b} strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.7" />}
    </>
  ),
  bread: ([a, b], o) => (
    <>
      <path d="M14 46C6 32 20 12 50 12C80 12 94 32 86 46V88H14Z" fill={b} />
      {!o && <path d="M22 50C16 38 28 22 50 22C72 22 84 38 78 50V80H22Z" fill={a} />}
      {!o && [[38, 48], [56, 56], [48, 68], [64, 42]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="2.2" fill={b} opacity="0.6" />)}
    </>
  ),
  bowl: ([a, b], o) => (
    <>
      <path d="M10 48H90C90 76 72 92 50 92C28 92 10 76 10 48Z" fill={b} />
      {!o && <path d="M16 48C20 26 36 22 50 22C64 22 80 26 84 48Z" fill={a} />}
      {!o && [[32, 38], [46, 30], [60, 36], [70, 42], [40, 44], [56, 44], [26, 46]].map(([x, y]) => <ellipse key={`${x}${y}`} cx={x} cy={y} rx="3.4" ry="2" fill="#fff" opacity="0.4" />)}
    </>
  ),
  seeds: ([a, b], o) => (
    <>
      {[[30, 34, 20], [62, 30, -30], [48, 58, 70], [22, 66, -50], [72, 64, 20]].map(([x, y, r]) => (
        <g key={`${x}${y}`} transform={`rotate(${r} ${x} ${y})`}>
          <path d={`M${x} ${y - 16}C${x + 12} ${y - 6} ${x + 12} ${y + 8} ${x} ${y + 16}C${x - 12} ${y + 8} ${x - 12} ${y - 6} ${x} ${y - 16}Z`} fill={a} />
          {!o && <path d={`M${x} ${y - 11}V${y + 10}`} stroke={b} strokeWidth="2" strokeLinecap="round" opacity="0.6" />}
        </g>
      ))}
    </>
  ),
  almond: ([a, b], o) => (
    <>
      <path d="M50 8C80 24 90 60 70 84C62 94 38 94 30 84C10 60 20 24 50 8Z" fill={a} />
      {!o && <path d="M50 18C66 34 70 62 56 82" stroke={b} strokeWidth="3" strokeLinecap="round" fill="none" opacity="0.6" />}
      {!o && <ellipse cx="38" cy="42" rx="5" ry="12" fill="#fff" opacity="0.22" transform="rotate(14 38 42)" />}
    </>
  ),
  jar: ([a, b], o) => (
    <>
      <rect x="22" y="30" width="56" height="62" rx="12" fill={a} />
      <rect x="26" y="14" width="48" height="20" rx="6" fill={b} />
      {!o && <rect x="30" y="46" width="40" height="28" rx="6" fill="#fff6e6" />}
      {!o && <circle cx="50" cy="60" r="6" fill={a} />}
    </>
  ),
  bar: ([a, b], o) => (
    <>
      <rect x="14" y="20" width="72" height="68" rx="8" fill={a} transform="rotate(-8 50 54)" />
      {!o && (
        <g stroke={b} strokeWidth="3" transform="rotate(-8 50 54)">
          <path d="M14 43H86M14 66H86M38 20V88M62 20V88" />
        </g>
      )}
      {!o && <rect x="18" y="22" width="16" height="16" rx="3" fill="#fff" opacity="0.15" transform="rotate(-8 50 54)" />}
    </>
  ),
  garlic: ([a, b], o) => (
    <>
      <path d="M50 10C54 22 74 30 78 52C82 76 66 92 50 92C34 92 18 76 22 52C26 30 46 22 50 10Z" fill={a} />
      {!o && (
        <g stroke={b} strokeWidth="2.5" strokeLinecap="round" fill="none" opacity="0.7">
          <path d="M50 14C40 36 36 64 48 90M50 14C60 36 64 64 52 90" />
        </g>
      )}
    </>
  ),
  mushroom: ([a, b], o) => (
    <>
      <path d="M38 60H62L66 92H34Z" fill={b} />
      <path d="M8 56C8 28 28 12 50 12C72 12 92 28 92 56Z" fill={a} />
      {!o && [[34, 36, 5], [58, 28, 4], [70, 44, 4.5], [46, 46, 3]].map(([x, y, r]) => <circle key={`${x}${y}`} cx={x} cy={y} r={r} fill="#fff" opacity="0.7" />)}
    </>
  ),
  cube: ([a, b], o) => (
    <>
      <path d="M50 12L88 30V70L50 90L12 70V30Z" fill={a} />
      {!o && <path d="M50 12L88 30L50 48L12 30Z" fill="#fff" opacity="0.4" />}
      {!o && <path d="M50 48V90L12 70V30Z" fill={b} opacity="0.35" />}
    </>
  ),
  pepper: ([a, b], o) => (
    <>
      <path d="M22 46C22 30 38 28 50 36C62 28 78 30 78 46C80 66 70 88 50 90C30 88 20 66 22 46Z" fill={a} />
      {!o && <path d="M36 44C34 58 40 74 46 80" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity="0.25" />}
      <path d="M50 36C50 26 52 20 58 14" stroke={o ? CREAM : "#3d7a1a"} strokeWidth="6" strokeLinecap="round" fill="none" />
      {leafPath(56, 22, 0.7, 60, o ? CREAM : b)}
    </>
  ),
};

// label -> [kind, [colours]]
export const FOOD_ART = {
  Almonds: ["almond", ["#d2a05c", "#a8742f"]],
  Apples: ["round", ["#e63b2e", "#3ccf6e"]],
  Avocado: ["avocado", ["#c4e07a", "#2f7a2b"]],
  Bananas: ["banana", ["#ffd93d"]],
  Beef: ["steak", ["#c0392b", "#ffd6c4"]],
  "Beef liver": ["steak", ["#7a2a2a", "#b05a5a"]],
  "Black beans": ["bean", ["#3a2a30", "#9a7a8a"]],
  Blueberries: ["cluster", ["#3d4fc4", "#1a2478"]],
  Broccoli: ["broccoli", ["#2fa84f", "#8fd16a"]],
  "Brown rice": ["bowl", ["#e0b887", "#d6246e"]],
  Carrots: ["carrot", ["#ff8a1f", "#3ccf6e"]],
  Cheddar: ["wedge", ["#ffb21f", "#c47f00"]],
  "Chia seeds": ["seeds", ["#5a4a52", "#c9bcc2"]],
  Chicken: ["drumstick", ["#e89a4a", "#fff1d6"]],
  Chickpeas: ["cluster", ["#e8c47a", "#b8903a"]],
  Clams: ["shell", ["#c9b8d8", "#7a5aa6"]],
  "Dark chocolate": ["bar", ["#5a2a1a", "#2e130b"]],
  Eggs: ["egg", ["#fff1d6", "#ffb21f"]],
  Garlic: ["garlic", ["#f2e6f0", "#b08ac0"]],
  Kale: ["leaf", ["#2a7a45", "#bfe8a0"]],
  Lentils: ["cluster", ["#c46a2a", "#7a3a14"]],
  Milk: ["carton", ["#f4f0ff", "#4a7bd6"]],
  Mushrooms: ["mushroom", ["#c9906a", "#f4e3d0"]],
  Oats: ["bowl", ["#f0d9a8", "#5b2a86"]],
  Oranges: ["round", ["#ff9a1f", "#3ccf6e"]],
  Parmesan: ["wedge", ["#ffe08a", "#d9b24a"]],
  "Peanut butter": ["jar", ["#d4a05a", "#d6246e"]],
  Potatoes: ["blob", ["#d9ac6e", "#9a6a2e"]],
  "Pumpkin seeds": ["seeds", ["#6bbf4a", "#2f7a2b"]],
  Quinoa: ["bowl", ["#f6e3a8", "#ff4a2b"]],
  "Red peppers": ["pepper", ["#e8231f", "#3ccf6e"]],
  Salmon: ["fish", ["#ff7a5a", "#ffd0c0"]],
  Spinach: ["leaf", ["#1f8a3a", "#9fe0a8"]],
  Strawberries: ["strawberry", ["#ee2a4a"]],
  "Sweet potato": ["blob", ["#d6682a", "#ffb27a"]],
  Tofu: ["cube", ["#fff1d6", "#d9c08a"]],
  Tomatoes: ["round", ["#ff4a2b", "#3ccf6e"]],
  Tuna: ["fish", ["#7a8fb8", "#d0dcf0"]],
  "Whole-wheat bread": ["bread", ["#e8c48a", "#a8742f"]],
  Yogurt: ["cup", ["#fff6e6", "#d6246e"]],
};

export function foodColor(label) {
  return FOOD_ART[label]?.[1]?.[0] ?? "#ffb21f";
}

export default function FoodArt({ label, size = 80, outline = true, className, style }) {
  const [kind, colours] = FOOD_ART[label] ?? ["round", ["#ffb21f", "#3ccf6e"]];
  const draw = KINDS[kind];
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} style={style} aria-hidden="true" focusable="false">
      {outline && (
        <g fill={CREAM} stroke={CREAM} strokeWidth="9" strokeLinejoin="round" strokeLinecap="round">
          {draw(colours, true)}
        </g>
      )}
      <g>{draw(colours, false)}</g>
    </svg>
  );
}
