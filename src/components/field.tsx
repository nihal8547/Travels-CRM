import type { ReactNode } from "react";

type Opt = { value: string | number; label: string };

export function Field({
  label, name, id, type = "text", required, defaultValue, placeholder, options, step, min, className = "", rows,
}: {
  label: string; name: string; id?: string; type?: string; required?: boolean; defaultValue?: string | number | null;
  placeholder?: string; options?: Opt[]; step?: string; min?: string | number; className?: string; rows?: number;
}) {
  const fid = id ?? name;
  let control: ReactNode;
  const dv = defaultValue ?? undefined;
  if (options) {
    control = (
      <select id={fid} name={name} required={required} defaultValue={dv ?? ""} className="input">
        {!required && <option value="">-</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  } else if (type === "textarea") {
    control = <textarea id={fid} name={name} required={required} defaultValue={dv} placeholder={placeholder} rows={rows ?? 3} className="input" maxLength={500} />;
  } else {
    control = <input id={fid} name={name} type={type} required={required} defaultValue={dv} placeholder={placeholder} step={step} min={min} className="input" maxLength={type === "text" ? 200 : undefined} />;
  }
  return (
    <div className={className}>
      <label htmlFor={fid} className="lbl">{label}{required && " *"}</label>
      {control}
    </div>
  );
}
