import type { ButtonHTMLAttributes } from "react";

export interface SecondaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  fullWidth?: boolean;
}

export function SecondaryButton({
  fullWidth = false,
  type = "button",
  className,
  children,
  ...rest
}: SecondaryButtonProps) {
  const classes = ["pt-btn", "pt-btn-secondary", fullWidth ? "pt-btn-full" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");

  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  );
}
