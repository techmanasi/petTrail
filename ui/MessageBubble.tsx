export interface MessageBubbleProps {
  body: string;
  sender: "own" | "other";
  senderLabel?: string;
  time?: string;
  className?: string;
}

export function MessageBubble({
  body,
  sender,
  senderLabel,
  time,
  className,
}: MessageBubbleProps) {
  const classes = ["pt-message", `pt-message-${sender}`, className ?? ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes}>
      {senderLabel || time ? (
        <div className="pt-message-meta">
          <span>{senderLabel ?? ""}</span>
          {time ? <time>{time}</time> : null}
        </div>
      ) : null}
      <p className="pt-message-body">{body}</p>
    </div>
  );
}
