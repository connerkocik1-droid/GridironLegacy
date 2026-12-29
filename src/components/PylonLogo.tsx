/**
 * The mark: PYLON over FANTASY, leaning into the pylon at its left. A light
 * runs down the goal line from right to left, and its arrival at the pylon is
 * what makes the whole mark pulse. On a loop, in CSS (.py-logo and .py-glint in
 * globals.css); still for anybody who has asked for less motion.
 *
 * `id` keeps the gradients apart when two are on one page.
 */
export default function PylonLogo({ id = "pl", width = 101 }: { id?: string; width?: number }) {
  return (
    <svg
      className="py-logo"
      role="img"
      aria-label="Pylon Fantasy"
      width={width}
      height={Math.round((width * 37) / 110.5)}
      viewBox="-1 -1 110.5 37"
      fill="none"
      strokeLinejoin="miter"
      strokeMiterlimit="1.5"
    >
      <defs>
        <linearGradient id={id + "w"} x1="0" y1="6" x2="0" y2="18.5" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="0.5" stopColor="#FFFFFF" />
          <stop offset="0.5" stopColor="#FFC296" />
          <stop offset="1" stopColor="#FFE9D6" />
        </linearGradient>
        <linearGradient id={id + "c"} x1="12" y1="0" x2="48" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF7A26" stopOpacity="0.6" />
          <stop offset="1" stopColor="#FF7A26" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id + "l"} x1="9" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFF3E2" />
          <stop offset="0.22" stopColor="#FFA45F" />
          <stop offset="1" stopColor="#FF8A3D" stopOpacity="0.12" />
        </linearGradient>
        <linearGradient id={id + "a"} x1="0" y1="2" x2="0" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#D26A28" />
          <stop offset="1" stopColor="#7E3510" />
        </linearGradient>
        <linearGradient id={id + "b"} x1="0" y1="2" x2="0" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFB277" />
          <stop offset="0.55" stopColor="#FF8A3D" />
          <stop offset="1" stopColor="#FF6A14" />
        </linearGradient>
        <linearGradient id={id + "f"} x1="0" y1="0" x2="100" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FF8A3D" />
          <stop offset="1" stopColor="#FFBE8E" />
        </linearGradient>
        <radialGradient
          id={id + "g"}
          cx="8"
          cy="21.8"
          r="21"
          gradientUnits="userSpaceOnUse"
          gradientTransform="matrix(1 0 0 .24 0 16.57)"
        >
          <stop offset="0" stopColor="#FF9A52" stopOpacity="0.7" />
          <stop offset="0.5" stopColor="#FF9A52" stopOpacity="0.2" />
          <stop offset="1" stopColor="#FF9A52" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform="translate(8.3 0) skewX(-13)">
        <ellipse cx="8" cy="21.8" rx="21" ry="5" fill={`url(#${id}g)`} />
        <rect x="9.6" y="21.1" width="90.4" height="1.6" fill={`url(#${id}l)`} />
        <rect className="py-glint" x="9.6" y="20.7" width="14" height="2.4" rx="1.2" fill="#FFFFFF" />
        <polygon points="0,1.9 4.5,3.9 4.5,23 0,21.2" fill={`url(#${id}a)`} />
        <polygon points="4.5,3.9 9,1.9 9,21.2 4.5,23" fill={`url(#${id}b)`} />
        <polygon points="4.5,-.2 9,1.9 4.5,3.9 0,1.9" fill="#FFF0DF" />
        <path stroke="#FFF0DF" strokeWidth=".7" d="M4.5 3.9V23" />
        <path
          stroke={`url(#${id}w)`}
          strokeWidth="3"
          d="M15.5 18.5V7.5H24.6L26.9 9.8V11.4L24.6 13.7H15.5M33.4 6V9.8L35.9 12.3H42.3L44.8 9.8V6M39.1 12.3V18.5M51.3 6V14.7L53.6 17H63M69.3 7.5H76.7L79 9.8V14.7L76.7 17H69.3L67 14.7V9.8Z"
        />
        <polygon fill={`url(#${id}w)`} points="84,6 87.6,6 97,14.6 97,6 100,6 100,18.5 96.4,18.5 87,9.9 87,18.5 84,18.5" />
        <path
          stroke={`url(#${id}c)`}
          strokeWidth="3"
          d="M15.5 18.5V7.5H24.6L26.9 9.8V11.4L24.6 13.7H15.5M33.4 6V9.8L35.9 12.3H42.3L44.8 9.8V6M39.1 12.3V18.5M51.3 6V14.7L53.6 17H63M69.3 7.5H76.7L79 9.8V14.7L76.7 17H69.3L67 14.7V9.8Z"
        />
        <path
          stroke={`url(#${id}f)`}
          strokeWidth="1.8"
          d="M.9 34.5V27.1H11.6M.9 30.8H9.8M15.8 34.5V29.2L17.9 27.1H23.2L25.3 29.2V34.5M15.8 31.7H25.3M44 27.1H55.8M49.9 27.1V34.5M59.9 34.5V29.2L62 27.1H67.3L69.4 29.2V34.5M59.9 31.7H69.4M85.2 27.1H74.6V30.4H84.3V33.6H73.6M89.2 26.2V28.4L91.2 30.4H97.1L99.1 28.4V26.2M94.15 30.4V34.5"
        />
        <polygon
          fill={`url(#${id}f)`}
          points="29.4,26.2 31.8,26.2 39.3,32.6 39.3,26.2 41.1,26.2 41.1,34.5 38.7,34.5 31.2,28.1 31.2,34.5 29.4,34.5"
        />
      </g>
    </svg>
  );
}
