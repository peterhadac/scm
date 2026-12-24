// Coffee-cherry mark, per Design.md "Icon + Wordmark lockup". Same silhouette
// as public/favicon.svg. Always "Full colour · Dark": these fills never
// follow the page theme.
export function LogoIcon({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <rect width="64" height="64" rx="14" fill="#351E1C" />
      <g transform="translate(7, 2.625) scale(0.25)">
        <path
          d="M100 20 C63 20 34 49 34 86 C34 133 100 215 100 215 C100 215 166 133 166 86 C166 49 137 20 100 20Z"
          fill="#FF6037"
        />
        <ellipse cx="100" cy="86" rx="30" ry="37" fill="#351E1C" />
        <path
          d="M100 49 C88 61 88 73 100 86 C112 99 112 111 100 123"
          stroke="#FF6037"
          strokeWidth="10"
          strokeLinecap="round"
          fill="none"
        />
      </g>
    </svg>
  );
}
