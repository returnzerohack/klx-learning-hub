import { LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";

export function Logo({ className = "size-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#008A98" />
      <path d="M9 22V10m0 6 7-6m-4.2 3.6L19 22" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <circle cx="23" cy="10.5" r="2.6" fill="#16B8C5" stroke="#fff" strokeWidth="1.4" />
    </svg>
  );
}

const POINTS = [
  { icon: ShieldCheck, text: "Each session holds one role. The API checks it on every request, including the assistant." },
  { icon: LockKeyhole, text: "Sessions expire after inactivity and can be ended from any device in Account & security." },
  { icon: Sparkles, text: "The assistant answers only from data your role may see, and acts only after you confirm." },
];

/** Two-column frame shared by the sign-in and password pages. */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-navy px-12 py-14 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="text-sm font-semibold">KLX Learning Hub</span>
        </div>
        <div className="my-12 max-w-md">
          <h1 className="text-4xl font-semibold leading-tight">See who must complete what, by when, before a deadline is missed.</h1>
          <ul className="mt-8 space-y-4">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex gap-3 text-sm leading-relaxed text-white/80">
                <Icon className="mt-0.5 size-4 shrink-0 text-teal-100" aria-hidden /> {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="max-w-md border-t border-white/15 pt-6 text-2xs leading-relaxed text-white/60">
          Pseudonymized hackathon data. Emails end in example.invalid and course links are fictional.
        </p>
        <svg className="pointer-events-none absolute -right-24 -top-24 size-96 opacity-[0.07]" viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r="98" stroke="#16B8C5" strokeWidth="1" fill="none" />
          <circle cx="100" cy="100" r="70" stroke="#16B8C5" strokeWidth="1" fill="none" />
          <circle cx="100" cy="100" r="42" stroke="#16B8C5" strokeWidth="1" fill="none" />
        </svg>
      </section>
      <section className="flex flex-col px-5 py-8 sm:px-10 lg:px-16">
        <div className="flex items-center gap-2 lg:hidden">
          <Logo className="size-7" />
          <span className="text-sm font-semibold text-ink">KLX Learning Hub</span>
        </div>
        <div className="flex flex-1 items-center">
          <div className="mx-auto w-full max-w-md py-10">{children}</div>
        </div>
      </section>
    </main>
  );
}
