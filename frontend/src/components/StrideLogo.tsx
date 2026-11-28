import React from "react";

interface StrideLogoProps {
  size?: number;
}

/**
 * Custom StrideLab mark: a stylized forward-leaning 'S' ribbon evoking
 * a runner in mid-stride (head dot + kinetic S torso & stride sweep).
 */
export const StrideLogo: React.FC<StrideLogoProps> = ({ size = 42 }) => (
  <div
    className="flex shrink-0 items-center justify-center rounded-full shadow-sm"
    style={{
      width: size,
      height: size,
      backgroundColor: "var(--accent)",
      color: "var(--accent-contrast)",
    }}
    aria-label="StrideLab Logo"
  >
    <svg
      width={Math.round(size * 0.62)}
      height={Math.round(size * 0.62)}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Runner head */}
      <circle cx="21.5" cy="6.2" r="2.6" fill="currentColor" />
      {/* Forward-leaning kinetic 'S' ribbon representing arms, torso & stride */}
      <path
        d="M23.5 11.2C20.8 9.9 15.6 9.8 12.6 11.7C9.9 13.4 10.6 16.5 14.5 17.2L18.1 17.9C21.8 18.6 22.4 21.8 19.3 24C16.4 26 11.3 26.2 7.5 24.7"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Subtle forward motion trail */}
      <path
        d="M6.5 14.8H10.2M4.8 19.5H8.8"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        opacity="0.55"
      />
    </svg>
  </div>
);
