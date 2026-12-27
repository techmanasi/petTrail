import type { FormEventHandler, ReactNode } from "react";

export interface ScreenProps {
  children: ReactNode;
  header?: ReactNode;
  action?: ReactNode;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  className?: string;
}

export function Screen({ children, header, action, onSubmit, className }: ScreenProps) {
  const classes = className ? `pt-screen ${className}` : "pt-screen";

  return (
    <div className={classes}>
      {header ? <header className="pt-screen-header">{header}</header> : null}
      <main className="pt-screen-main">
        {onSubmit ? (
          <form className="pt-screen-form" onSubmit={onSubmit} noValidate>
            <div className="pt-screen-body">{children}</div>
            {action ? <div className="pt-screen-action">{action}</div> : null}
          </form>
        ) : (
          <>
            <div className="pt-screen-body">{children}</div>
            {action ? <div className="pt-screen-action">{action}</div> : null}
          </>
        )}
      </main>
    </div>
  );
}
