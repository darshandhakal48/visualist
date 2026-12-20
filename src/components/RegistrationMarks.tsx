import React from 'react';

interface RegistrationMarksProps {
  className?: string;
  size?: number;
  inset?: number;
  colorClass?: string;
}

/**
 * Crisp Swiss editorial / analog viewfinder corner `+` registration marks.
 * Decorative only (pointer-events-none, aria-hidden).
 */
export const RegistrationMarks: React.FC<RegistrationMarksProps> = ({
  size = 9,
  inset = -4.5,
  colorClass = 'bg-[#F2EDE4]/35',
  className = '',
}) => {
  const armStyle: React.CSSProperties = { width: size, height: 1 };
  const vertStyle: React.CSSProperties = { width: 1, height: size };
  const corners: Array<React.CSSProperties> = [
    { top: inset, left: inset },
    { top: inset, right: inset },
    { bottom: inset, left: inset },
    { bottom: inset, right: inset },
  ];

  return (
    <div aria-hidden="true" className={`pointer-events-none ${className}`}>
      {corners.map((pos, idx) => (
        <span
          key={idx}
          className="absolute flex items-center justify-center"
          style={{ width: size, height: size, ...pos }}
        >
          <span className={`absolute ${colorClass}`} style={armStyle} />
          <span className={`absolute ${colorClass}`} style={vertStyle} />
        </span>
      ))}
    </div>
  );
};
