export interface AgentStepProps {
  time: string;
  tool: string;
  summary: string;
  sequence?: number;
  className?: string;
}

export function AgentStep({
  time,
  tool,
  summary,
  sequence,
  className,
}: AgentStepProps) {
  const classes = className ? `pt-agent-step ${className}` : "pt-agent-step";

  return (
    <div className={classes}>
      <time className="pt-agent-time">{time}</time>
      <div className="pt-agent-body">
        <span className="pt-agent-tool">
          {sequence !== undefined ? `${sequence}. ` : ""}
          {tool}
        </span>
        <p className="pt-agent-summary">{summary}</p>
      </div>
    </div>
  );
}
