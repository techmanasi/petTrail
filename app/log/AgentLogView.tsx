"use client";

import { AgentStep, FlyerHeader, Screen, SecondaryButton, TextField } from "@/ui";
import type { Diary } from "./log-utils";
import { absoluteUrl, flyerPath, formatTime, sharePath, sightingPath } from "./log-utils";
import { QrPreview } from "./QrPreview";
import "./log.css";

export type AgentLogState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; diary: Diary };

export interface AgentLogViewProps {
  petId: string;
  state: AgentLogState;
  origin: string | null;
  copied?: boolean | null;
  onRetry?: () => void;
  onCopy?: () => void;
}

function DraftBlock({ title, text }: { title: string; text: string }) {
  return (
    <article className="pt-log-draft">
      <h3 className="pt-heading pt-log-draft-title">{title}</h3>
      <p className="pt-log-draft-text">{text}</p>
    </article>
  );
}

export function AgentLogView({ petId, state, origin, copied, onRetry, onCopy }: AgentLogViewProps) {
  const diary = state.status === "ready" ? state.diary : null;
  const shareUrl = origin ? `${origin}${sharePath(petId)}` : sharePath(petId);
  const sightingUrl = origin && diary ? absoluteUrl(origin, sightingPath(diary.pet.id)) : null;

  return (
    <Screen
      className="pt-log-screen"
      header={
        <FlyerHeader
          title="Agent log"
          status={diary ? `${diary.pet.name} · ${diary.pet.generalArea} · You confirm matches` : "Timed steps, drafts and QR share"}
        />
      }
      action={
        <>
          <a className="pt-btn pt-btn-primary pt-btn-full" href={flyerPath(petId)}>
            Print flyer with QR
          </a>
          <a className="pt-btn pt-btn-secondary pt-btn-full" href={`/pet/${petId}`}>
            Back to Owner HQ
          </a>
        </>
      }
    >
      {state.status === "loading" ? (
        <p className="pt-data" role="status" aria-busy="true">
          Loading agent log…
        </p>
      ) : null}

      {state.status === "error" ? (
        <div className="pt-error-block" role="alert">
          <p className="pt-field-error">{state.message}</p>
          {onRetry ? <SecondaryButton onClick={onRetry}>Try again</SecondaryButton> : null}
        </div>
      ) : null}

      {diary ? (
        <>
          <section className="pt-stack" aria-labelledby="log-steps-heading">
            <h2 id="log-steps-heading" className="pt-heading">
              Agent steps
            </h2>
            <p className="pt-data pt-log-note">
              All times UTC. The agent suggests. Only you confirm a match or move the search ring.
            </p>
            {diary.steps.length === 0 ? (
              <p className="pt-data pt-log-note">
                No agent steps yet. Each check is written here with its time and result.
              </p>
            ) : (
              <div>
                {diary.steps.map((step) => (
                  <AgentStep
                    key={step.id}
                    time={formatTime(step.createdAt)}
                    tool={step.tool}
                    summary={step.summary}
                    sequence={step.sequence}
                  />
                ))}
              </div>
            )}
          </section>

          <section className="pt-stack" aria-labelledby="log-drafts-heading">
            <h2 id="log-drafts-heading" className="pt-heading">
              Drafts
            </h2>
            <p className="pt-data pt-log-note">
              Possible match, not certain. Check the sighting before you confirm anything.
            </p>
            {!diary.latestDrafts ? (
              <p className="pt-data pt-log-note">
                No drafts yet. The agent writes a search plan, alert and flyer text after it reviews a sighting.
              </p>
            ) : (
              <div className="pt-log-drafts">
                <DraftBlock title="Search plan" text={diary.latestDrafts.searchPlan} />
                <DraftBlock title="Alert" text={diary.latestDrafts.alert} />
                <DraftBlock title="Flyer text" text={diary.latestDrafts.flyer} />
              </div>
            )}
          </section>

          <section className="pt-stack" aria-labelledby="log-share-heading">
            <h2 id="log-share-heading" className="pt-heading">
              Share and QR
            </h2>
            <QrPreview
              value={sightingUrl}
              alt={`QR code to report a sighting of ${diary.pet.name}`}
            />
            <p className="pt-data pt-log-note">
              Shares the general area only. No phone number or exact location is shown.
            </p>
            <TextField
              id="share-link"
              label="Share link"
              value={shareUrl}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
            />
            <div className="pt-row">
              <SecondaryButton onClick={onCopy}>Copy link</SecondaryButton>
              <a className="pt-text-link" href={sharePath(petId)}>
                Open share page
              </a>
            </div>
            {copied === true ? (
              <p className="pt-data pt-log-note" role="status">
                Link copied.
              </p>
            ) : null}
            {copied === false ? (
              <p className="pt-field-error" role="alert">
                Could not copy. Select the link above and copy it.
              </p>
            ) : null}
          </section>
        </>
      ) : null}
    </Screen>
  );
}
