import { APPEARANCE_GROUPS, OTHER, toggleChoice, type Appearance } from "@/app/lost/appearance";
import { ChoiceChip, TextField } from "@/ui";

export function AppearancePicker({ value, onChange }: { value: Appearance; onChange: (next: Appearance) => void }) {
  return (
    <>
      {APPEARANCE_GROUPS.map(({ key, label, multiple, options }) => (
        <div key={key} className="pt-stack" style={{ gap: "6px" }}>
          <span id={`appearance-${key}`} style={{ fontWeight: 600 }}>{label}</span>
          <div className="pt-row" role="group" aria-labelledby={`appearance-${key}`} style={{ flexWrap: "wrap" }}>
            {[...options, OTHER].map(option => (
              <ChoiceChip key={option} label={option} selected={value[key].picked.includes(option)}
                onClick={() => onChange({ ...value, [key]: toggleChoice(value[key], option, multiple) })} />
            ))}
          </div>
          {value[key].picked.includes(OTHER) && (
            <TextField label={`Other ${label.toLowerCase()}`} name={`other-${key}`} value={value[key].other} maxLength={80}
              onChange={event => onChange({ ...value, [key]: { ...value[key], other: event.currentTarget.value } })} />
          )}
        </div>
      ))}
    </>
  );
}
