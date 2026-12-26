import {
  AgentStep,
  ChoiceChip,
  DiaryEntry,
  FlyerHeader,
  MapPin,
  MessageBubble,
  PhotoSlot,
  PrimaryButton,
  Screen,
  SearchRing,
  SecondaryButton,
  TextField,
  Trail,
} from "@/ui";

const TOKEN_SWATCHES = [
  { name: "--ink", cssVar: "var(--ink)" },
  { name: "--paper", cssVar: "var(--paper)" },
  { name: "--flyer", cssVar: "var(--flyer)" },
  { name: "--trail", cssVar: "var(--trail)" },
  { name: "--muted", cssVar: "var(--muted)" },
  { name: "--rule", cssVar: "var(--rule)" },
  { name: "--slot", cssVar: "var(--slot)" },
  { name: "--field", cssVar: "var(--field)" },
  { name: "--map-ground", cssVar: "var(--map-ground)" },
  { name: "--map-park", cssVar: "var(--map-park)" },
] as const;

// Synthetic 1x1 grey PNG data URL for PhotoSlot preview (no external network, no inline hex)
const SAMPLE_PHOTO_SRC =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

export default function GalleryPage() {
  return (
    <Screen
      header={
        <FlyerHeader
          title="Lost"
          size="masthead"
          status="U0 Component Gallery · 390 px frame · Test data only"
        />
      }
      action={<PrimaryButton fullWidth>Save and continue</PrimaryButton>}
    >
      <section className="pt-stack" aria-labelledby="gallery-tokens">
        <h2 id="gallery-tokens" className="pt-heading">
          Tokens
        </h2>
        <div className="pt-grid-2">
          {TOKEN_SWATCHES.map((swatch) => (
            <div
              key={swatch.name}
              style={{
                border: "2px solid var(--ink)",
                backgroundColor: "var(--field)",
                padding: "8px",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: "24px",
                  height: "24px",
                  border: "1px solid var(--ink)",
                  backgroundColor: swatch.cssVar,
                  flexShrink: 0,
                }}
              />
              <span className="pt-data" style={{ color: "var(--ink)" }}>
                {swatch.name}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="pt-stack" aria-labelledby="gallery-headers">
        <h2 id="gallery-headers" className="pt-heading">
          Flyer headers
        </h2>
        <FlyerHeader
          as="div"
          title="Miso"
          status="Lost cat · Paper Park · 26 Dec"
          tone="flyer"
        />
        <FlyerHeader
          as="div"
          title="Possible match"
          status="Possible match, not certain · Owner check required"
          tone="ink"
        />
      </section>

      <section className="pt-stack" aria-labelledby="gallery-buttons">
        <h2 id="gallery-buttons" className="pt-heading">
          Buttons and chips
        </h2>
        <PrimaryButton fullWidth>Yes, that is Miso</PrimaryButton>
        <SecondaryButton fullWidth>Not my cat</SecondaryButton>
        <div className="pt-row">
          <ChoiceChip label="Cat" selected />
          <ChoiceChip label="Dog" />
          <ChoiceChip label="Indoors" selected />
          <ChoiceChip label="Outdoors" />
        </div>
      </section>

      <section className="pt-stack" aria-labelledby="gallery-fields">
        <h2 id="gallery-fields" className="pt-heading">
          Text fields
        </h2>
        <TextField
          label="Pet name"
          placeholder="Miso"
          hint="Use test names only."
        />
        <TextField
          label="What did you see?"
          multiline
          placeholder="Grey cat with a white tail tip near the north bench."
        />
        <TextField
          label="General area"
          defaultValue=""
          error="Enter a general area or landmark."
        />
      </section>

      <section className="pt-stack" aria-labelledby="gallery-photos">
        <h2 id="gallery-photos" className="pt-heading">
          Photo slots
        </h2>
        <div className="pt-grid-3">
          <PhotoSlot label="Face" caption="Optional" />
          <PhotoSlot label="Side" caption="Optional" />
          <PhotoSlot label="Mark" caption="Optional" />
        </div>
        <div className="pt-grid-2">
          <PhotoSlot
            label="Owner photo"
            src={SAMPLE_PHOTO_SRC}
            alt="Sample grey cat test placeholder"
            caption="Paper Park"
          />
          <PhotoSlot
            label="Sighting photo"
            src={SAMPLE_PHOTO_SRC}
            alt="Sample sighting test placeholder"
            caption="09:14"
          />
        </div>
      </section>

      <section className="pt-stack" aria-labelledby="gallery-map">
        <h2 id="gallery-map" className="pt-heading">
          Map pins, trail and search ring
        </h2>
        <div className="pt-map-box">
          <div className="pt-map-park">
            <MapPin number={1} status="confirmed" showStatus />
            <MapPin number={2} status="pending" showStatus />
          </div>
          <div className="pt-row">
            <Trail confirmed lengthPx={140} />
            <span className="pt-data">Confirmed trail</span>
          </div>
          <div className="pt-row">
            <Trail confirmed={false} lengthPx={140} />
            <span className="pt-data">Possible sighting trail</span>
          </div>
          <div className="pt-row">
            <SearchRing radiusMetres={400} />
          </div>
        </div>
      </section>

      <section className="pt-stack" aria-labelledby="gallery-diary">
        <h2 id="gallery-diary" className="pt-heading">
          Search diary
        </h2>
        <DiaryEntry
          time="08:00"
          number={1}
          description="Last seen near the south gate of Paper Park."
          status="confirmed"
          area="Paper Park"
        />
        <DiaryEntry
          time="09:14"
          number={2}
          description="Saw a grey cat near the sign by the bench."
          status="possible"
          area="Paper Park"
          action={<SecondaryButton>Check sighting</SecondaryButton>}
        />
        <DiaryEntry
          time="10:05"
          number={3}
          description="Tan dog reported near Lantern Square."
          status="rejected"
          area="Lantern Square"
        />
      </section>

      <section className="pt-stack" aria-labelledby="gallery-agent">
        <h2 id="gallery-agent" className="pt-heading">
          Agent steps
        </h2>
        <AgentStep
          time="09:14"
          sequence={1}
          tool="extract"
          summary="Extracted grey cat with a white tail tip from the sighting description."
        />
        <AgentStep
          time="09:14"
          sequence={2}
          tool="match"
          summary="Queued 1 possible match for owner review; no alert sent without confirmation."
        />
        <AgentStep
          time="09:15"
          sequence={3}
          tool="searchRadius"
          summary="Kept search ring centred at 400 m until the owner confirms."
        />
      </section>

      <section className="pt-stack" aria-labelledby="gallery-messages">
        <h2 id="gallery-messages" className="pt-heading">
          Messages
        </h2>
        <div className="pt-message-list">
          <MessageBubble
            sender="other"
            senderLabel="Owner"
            time="09:20"
            body="Did the cat have a white tip on the tail?"
          />
          <MessageBubble
            sender="own"
            senderLabel="You"
            time="09:22"
            body="Yes, a small white tip. Still near the north bench."
          />
        </div>
      </section>
    </Screen>
  );
}
