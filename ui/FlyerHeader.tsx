export interface FlyerHeaderProps {
  title: string;
  status?: string;
  tone?: "flyer" | "ink";
  size?: "title" | "masthead";
  as?: "h1" | "h2" | "div";
  className?: string;
}

export function FlyerHeader({
  title,
  status,
  tone = "flyer",
  size = "title",
  as: Tag = "h1",
  className,
}: FlyerHeaderProps) {
  const blockClasses = ["pt-flyer-header", `pt-flyer-header-${tone}`, className ?? ""]
    .filter(Boolean)
    .join(" ");
  const titleClasses = `pt-flyer-title pt-flyer-title-${size}`;

  return (
    <div className={blockClasses}>
      <Tag className={titleClasses}>{title}</Tag>
      {status ? <p className="pt-flyer-status">{status}</p> : null}
    </div>
  );
}
