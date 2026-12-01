'use client';

import React from 'react';
import { cn } from '@/shared/utils';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES = {
  sm: 'w-7 h-7 rounded-[var(--radius-md)]',
  md: 'w-8 h-8 rounded-[var(--radius-md)]',
  lg: 'w-10 h-10 rounded-[var(--radius-md)]',
};

const SVG_SIZES = {
  sm: 17,
  md: 19,
  lg: 24,
};

export function BrandLogo({ size = 'md', className }: BrandLogoProps) {
  const iconPx = SVG_SIZES[size];

  return (
    <div
      className={cn(
        'bg-gradient-to-br from-[#6366f1] to-[#4338ca] flex items-center justify-center shadow-xs shrink-0',
        SIZE_CLASSES[size],
        className
      )}
    >
      <svg
        width={iconPx}
        height={iconPx}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M16.8 3.7a1.9 1.9 0 0 1 2.7 0l.8.8a1.9 1.9 0 0 1 0 2.7l-9.9 9.9-4.1 1 1-4.1 9.5-10.3Z"
          stroke="#ffffff"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M14.7 5.8 18.2 9.3"
          stroke="#ffffff"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="M3.5 20.5c2.2-1.4 3.9-1.4 5.7 0 1.8 1.4 3.5 1.4 5.7 0 1.6-1 3.2-1.1 5.6-.5"
          stroke="#c7d2fe"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
