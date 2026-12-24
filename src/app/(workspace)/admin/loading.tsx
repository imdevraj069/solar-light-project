export default function AdminRouteLoading() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-8 w-56 rounded-lg bg-slate-200" />
      <div className="h-4 w-80 rounded-lg bg-slate-100" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 pt-2">
        <div className="h-24 rounded-xl bg-slate-200/80" />
        <div className="h-24 rounded-xl bg-slate-200/80" />
        <div className="h-24 rounded-xl bg-slate-200/80" />
      </div>
      <div className="h-64 rounded-xl bg-slate-200/70" />
    </div>
  );
}
