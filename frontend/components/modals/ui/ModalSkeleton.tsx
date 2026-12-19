import React from 'react';

/**
 * Modal-shaped skeleton shown while a lazy modal chunk is loading.
 * Matches the standard onboarding/modal shell geometry so the panel appears
 * in place instead of flashing a full-screen spinner.
 */
export const ModalSkeleton: React.FC<{ maxWidthClassName?: string; label?: string }> = ({
  maxWidthClassName = 'max-w-xl',
  label = 'Loading dialog',
}) => (
  <div
    className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm overflow-y-auto overscroll-contain"
    aria-busy="true"
    aria-label={label}
  >
    <div className="min-h-full w-full px-3 sm:px-6 py-8 flex items-center justify-center">
      <div className={`w-full ${maxWidthClassName} mx-auto`}>
        <div className="relative bg-black/60 border border-slate-700/50 rounded-2xl p-5 sm:p-6 overflow-hidden flex flex-col min-h-[500px] max-h-[min(720px,calc(100vh-5rem))]">
          <div className="animate-pulse flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-slate-700/60" />
              <div className="h-5 w-40 rounded bg-slate-700/60" />
            </div>
            <div className="h-4 w-3/4 rounded bg-slate-800/60" />
            <div className="mt-2 space-y-3">
              <div className="h-20 rounded-xl bg-slate-800/50" />
              <div className="h-20 rounded-xl bg-slate-800/50" />
              <div className="h-20 rounded-xl bg-slate-800/50" />
              <div className="h-10 rounded-lg bg-slate-800/50" />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
);
