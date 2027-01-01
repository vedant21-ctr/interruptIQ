import React from 'react';

export function Logo({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="32" height="32" rx="8" fill="#101014" />
        <rect x="1" y="1" width="30" height="30" rx="7" stroke="#27272F" strokeWidth="1.5" />
        <path
          d="M7 16H11.5L14 10L18 22L20.5 16H25"
          stroke="#8B7CF6"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="25" cy="16" r="2" fill="#2DD4BF" />
      </svg>
      {!collapsed && (
        <div className="leading-tight">
          <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
            Interrupt<span className="text-[var(--accent-primary)]">IQ</span>
          </span>
          <span className="block text-[10px] text-[var(--text-muted)] font-medium">
            Attention Intelligence
          </span>
        </div>
      )}
    </div>
  );
}
