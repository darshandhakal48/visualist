import React from 'react';

interface VisualistMarkProps {
  size?: number;
  className?: string;
  label?: string;
}

/**
 * Bespoke geometric SVG brand mark for Visualist (4 primitives on explicit viewBox 0 0 32 32):
 * Four viewfinder corner crop brackets framing a symmetric 3-bar harmonic soundwave.
 * Uses currentColor so it adapts seamlessly to #F2EDE4 ink, #E04F2E live/rec, or #C9A96E personal key.
 */
export const VisualistMark: React.FC<VisualistMarkProps> = ({
  size = 24,
  className = '',
  label,
}) => {
  const decorative = !label;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
    >
      <path
        d="M4 11V5a1 1 0 0 1 1-1h6M21 4h6a1 1 0 0 1 1 1v6M28 21v6a1 1 0 0 1-1 1h-6M11 28H5a1 1 0 0 1-1-1v-6"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="square"
      />
      <rect x="10.2" y="12.5" width="2.6" height="7" rx="0.5" fill="currentColor" />
      <rect x="14.7" y="8.5" width="2.6" height="15" rx="0.5" fill="currentColor" />
      <rect x="19.2" y="12.5" width="2.6" height="7" rx="0.5" fill="currentColor" />
    </svg>
  );
};
