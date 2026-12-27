import type { ButtonHTMLAttributes } from "react";

export interface PrimaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  fullWidth?: boolean;
}

export function PrimaryButton({
  fullWidth = false,
  type = "button",
  className,
  children,
  ...rest
}: PrimaryButtonProps) {
  const classes = ["pt-btn", "pt-btn-primary", fullWidth ? "pt-btn-full" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");

  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}
