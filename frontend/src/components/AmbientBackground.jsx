export default function AmbientBackground() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none bg-slate-50 dark:bg-slate-950 transition-colors duration-300"
    >
      {/* Subtle architectural dot-matrix grid with radial edge fade */}
      <div
        className="absolute inset-0 bg-dot-grid opacity-70 dark:opacity-60"
        style={{
          maskImage: 'radial-gradient(ellipse 85% 75% at 50% 35%, #000 35%, transparent 100%)',
          WebkitMaskImage: 'radial-gradient(ellipse 85% 75% at 50% 35%, #000 35%, transparent 100%)',
        }}
      />

      {/* Top-left ambient indigo glow */}
      <div className="absolute -top-40 -left-32 w-[560px] h-[560px] rounded-full bg-brand-400/15 dark:bg-brand-500/15 blur-[120px] animate-float-slow" />

      {/* Top-right soft cyan/sky glow */}
      <div className="absolute -top-24 right-[-10%] w-[480px] h-[480px] rounded-full bg-sky-400/15 dark:bg-sky-500/10 blur-[120px] animate-float-slower" />

      {/* Bottom-center muted violet/emerald balance */}
      <div className="absolute -bottom-44 left-1/3 w-[520px] h-[420px] rounded-full bg-violet-400/10 dark:bg-emerald-500/[0.07] blur-[130px] animate-float-slow" />

      {/* Crisp top horizon hairline */}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-500/30 to-transparent" />
    </div>
  );
}
