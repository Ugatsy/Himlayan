export interface ApartmentStackDraft {
  plotId: string;
  count: number;
  names: string[][];
  caps: number[];
  spaceNumbers: string[];
}

interface Props {
  plotNumber: string;
  startingSection: string;
  value: ApartmentStackDraft;
  onChange: (value: ApartmentStackDraft) => void;
}

export default function ApartmentStackEditor({ plotNumber, startingSection, value, onChange }: Props) {
  const baseNumber = plotNumber.toUpperCase().endsWith(startingSection.toUpperCase())
    ? plotNumber.slice(0, -startingSection.length) : plotNumber;
  const handleCountChange = (count: number) => {
    if (!Number.isInteger(count) || count < 1 || count > 8) return;
    onChange({ ...value, count });
  };

  return (
    <div className="md:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-3">
      <label className="flex items-center gap-3 font-bold">
        Apartment stacks
        <input type="number" min={1} max={8} value={value.count}
          onChange={(event) => handleCountChange(Number(event.target.value))}
          className="w-20 rounded border border-border bg-card px-2 py-1" />
      </label>
      <p className="text-muted-fg">Stacks run from bottom to top: A, B, C, D by default. Rename each section or adjust its capacity below. Deceased records remain read-only.</p>
      <div className="space-y-2">
        {Array.from({ length: value.count }, (_, index) => {
          const names = (value.names[index] ?? []).filter((name) => name.trim() !== '');
          return (
            <div key={index} className="rounded-lg border border-border bg-card p-2 space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-bold">{index === 0 ? 'Bottom' : `Level ${index + 1}`}</span>
                <span className="font-mono">{baseNumber}{value.spaceNumbers[index] ?? String.fromCharCode(65 + index)}</span>
                <label className="flex items-center gap-1">Section
                  <input aria-label={`Stack ${index + 1} section`} type="text" maxLength={16}
                    value={value.spaceNumbers[index] ?? String.fromCharCode(65 + index)}
                    onChange={(event) => {
                      const spaceNumbers = [...value.spaceNumbers];
                      spaceNumbers[index] = event.target.value.toUpperCase();
                      onChange({ ...value, spaceNumbers });
                    }} className="w-24 rounded border border-border px-2 py-1" />
                </label>
                <label className="flex items-center gap-1">Capacity
                  <input aria-label={`Stack ${index + 1} capacity`} type="number" min={Math.max(1, names.length)} max={8}
                    value={value.caps[index] ?? 8}
                    onChange={(event) => {
                      const capacity = Number(event.target.value);
                      if (!Number.isInteger(capacity) || capacity < 1 || capacity > 8) return;
                      const caps = [...value.caps];
                      caps[index] = capacity;
                      onChange({ ...value, caps });
                    }} className="w-20 rounded border border-border px-2 py-1" />
                </label>
              </div>
              <p className="text-muted-fg">{names.length ? names.join(', ') : 'No deceased assigned'}</p>
            </div>
          );
        })}
      </div>
      <p>Total capacity: <b>{Array.from({ length: value.count }, (_, index) => value.caps[index] ?? 8).reduce((sum, capacity) => sum + capacity, 0)}</b></p>
    </div>
  );
}
