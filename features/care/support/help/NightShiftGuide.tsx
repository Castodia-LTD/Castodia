import Link from "next/link";
import { ClipboardList, FileWarning, KeyRound, LogIn, Pill, WifiOff } from "lucide-react";
import { CastodiaPageShell } from "@/components/castodia";

const questions = [
  {
    title: "How do I sign in?",
    icon: LogIn,
    answer: "Open Castodia and enter your work email and Castodia password. Select Sign in. If your account still won’t open, ask your organisation administrator to check your access.",
    href: "/login",
    linkText: "Open sign-in page",
  },
  {
    title: "I forgot my password or PIN",
    icon: KeyRound,
    answer: "On the sign-in page, enter your work email and select Forgotten your password? Check your inbox and junk folder, then open the reset link in the same browser. For a work device PIN, ask your organisation’s device administrator.",
  },
  {
    title: "How do I log an incident?",
    icon: FileWarning,
    answer: "In Timelines, select the person, then + → Incident. Choose the incident type, check the time, complete the form and save. Follow your organisation’s incident escalation procedure.",
    href: "/care/support/timelines",
    linkText: "Open Timelines",
  },
  {
    title: "How do I complete a handover?",
    icon: ClipboardList,
    answer: "Open Handovers → New Handover. Add a title, select the people and enter what the next shift needs to know. Review any automatically generated summary before selecting Create Handover.",
    href: "/care/support/handovers",
    linkText: "Open Handovers",
  },
  {
    title: "How do I check eMAR?",
    icon: Pill,
    answer: "In Timelines, select the person, then + → Health → eMAR. Check the person and medication round before viewing what’s scheduled. If eMAR is unavailable, follow your organisation’s medication downtime procedure.",
    href: "/care/support/timelines",
    linkText: "Find the person’s timeline",
  },
];

export default function NightShiftGuide() {
  return (
    <CastodiaPageShell title="Night Shift Quick-Start Guide">
      <section aria-label="Frequently asked questions" className="grid gap-4 md:grid-cols-2">
        {questions.map(({ title, icon: Icon, answer, href, linkText }) => (
          <article key={title} className="flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800">
              <Icon size={20} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-semibold text-slate-950">{title}</h2>
              <p className="mt-1 text-sm leading-6 text-slate-700">{answer}</p>
              {href && <Link href={href} className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-teal-800 underline">{linkText}</Link>}
            </div>
          </article>
        ))}
        <aside className="flex items-start gap-4 rounded-2xl border border-teal-200 bg-teal-50 p-5">
          <WifiOff size={22} className="mt-1 shrink-0 text-teal-800" aria-hidden="true" />
          <div>
            <h2 className="font-semibold text-slate-950">Wi-Fi dropped while writing a Daily Note?</h2>
            <p className="mt-1 text-sm leading-6 text-slate-800">
              Keep the tab open. Your draft stays in that tab while you reconnect.
              Go back to the same person’s timeline and select + → Daily Note to resume.
              Select Save entry and check the note appears in the timeline for the date shown on the form.
            </p>
          </div>
        </aside>
      </section>
    </CastodiaPageShell>
  );
}
