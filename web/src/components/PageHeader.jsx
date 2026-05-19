export default function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="px-6 py-5 border-b border-slate-200 bg-white flex items-center justify-between">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
      </div>
      <div className="flex items-center gap-2">{actions}</div>
    </div>
  );
}
