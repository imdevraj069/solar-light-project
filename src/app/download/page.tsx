import Link from 'next/link';
import { Download, Smartphone, Truck, ShieldCheck, ArrowLeft } from 'lucide-react';

export const dynamic = 'force-static';

export default function DownloadPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-12">
      <div className="mx-auto max-w-4xl space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-amber-400">
              SuryaSangam Mobile Apps
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
              Android APK Downloads
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Install the app assigned to your role. Both the existing suite APK and the new dedicated Driver APK are available below.
            </p>
          </div>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Login
          </Link>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {/* Existing Published App (Unchanged) */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/30">
                  <Smartphone className="h-5 w-5" />
                </div>
                <span className="rounded-full bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
                  Current · v4.3.0
                </span>
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">Solar Field Survey</h2>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                  Existing all-in-one Android app for Survey Agents, Traders, Vendors, Installers, and Drivers. Kept unchanged as usual.
                </p>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-300">
                <li>• Package: <code className="text-sky-300">com.suryasangam.solar_field_app</code></li>
                <li>• Manifest: <code className="text-slate-400">/app-version.json</code></li>
                <li>• Status: Existing production release</li>
              </ul>
            </div>

            <a
              href="/solar-field-survey.apk"
              download="solar-field-survey.apk"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-700 transition"
            >
              <Download className="h-4 w-4" />
              Download Solar Field Survey (v4.3.0)
            </a>
          </div>

          {/* New Dedicated Driver v1.0.0 APK */}
          <div className="flex flex-col justify-between rounded-2xl border border-emerald-500/40 bg-gradient-to-b from-emerald-950/50 to-slate-900 p-6 shadow-xl">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                  <Truck className="h-5 w-5" />
                </div>
                <span className="rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
                  NEW · v1.0.0
                </span>
              </div>
              <div>
                <h2 className="text-lg font-bold text-white">SuryaSangam Driver v1</h2>
                <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                  Dedicated Driver APK with high-frequency <strong className="text-emerald-300">3-second live GPS tracking</strong>, WakeLock resilience, auto session refresh, guided permission &amp; battery setup, Help/SOS, and Google Maps launch.
                </p>
              </div>
              <ul className="space-y-1.5 text-xs text-slate-300">
                <li>• Package: <code className="text-emerald-300">com.suryasangam.driver</code></li>
                <li>• Tracking interval: <strong className="text-white">3 seconds</strong> + offline SQLite queue</li>
                <li>• File: <code className="text-slate-400">suryasangam-driver-v1.apk</code></li>
              </ul>
            </div>

            <a
              href="/suryasangam-driver-v1.apk"
              download="suryasangam-driver-v1.apk"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400 transition"
            >
              <Download className="h-4 w-4" />
              Download Driver App (v1.0.0)
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>Both apps can be installed side-by-side because they use separate Android package IDs.</span>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="text-slate-300 hover:text-white underline">Privacy Policy</Link>
            <Link href="/tnc" className="text-slate-300 hover:text-white underline">Terms &amp; Conditions</Link>
          </div>
        </div>
      </div>
    </main>
  );
}
