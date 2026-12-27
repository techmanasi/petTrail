import type { ButtonHTMLAttributes, ReactNode } from "react";

export interface ChoiceChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  label?: string;
  children?: ReactNode;
  selected?: boolean;
}

export function ChoiceChip({
  label,
  children,
  selected = false,
  type = "button",
  className,
  ...rest
}: ChoiceChipProps) {
  const classes = ["pt-chip", className ?? ""].filter(Boolean).join(" ");

  return (
    <button type={type} aria-pressed={selected} className={classes} {...rest}>
      {label ?? children}
    </button>
  );
}
