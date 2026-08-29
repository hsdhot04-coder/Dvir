import { branding } from '../config/branding';

/**
 * Attribution footer shown at the bottom of every screen.
 * Text and link come from the white-label branding config.
 */
export function Footer({ className = '' }: { className?: string }) {
  const { poweredBy, version } = branding;
  return (
    <footer className={`pt-8 pb-2 text-center ${className}`}>
      <p className="text-xs text-slate-400">
        Powered by{' '}
        <a
          href={poweredBy.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-slate-500 underline-offset-2 hover:text-slate-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]"
        >
          {poweredBy.label}
        </a>
      </p>
      <p className="mt-0.5 text-[11px] text-slate-300">
        {branding.appName} v{version} · {branding.demoLabel}
      </p>
    </footer>
  );
}
