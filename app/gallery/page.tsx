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

// Two distinct synthetic PNG data URLs for PhotoSlot comparison & cover-crop verification (no external network, no inline hex)
// 160x120 landscape illustration of a grey cat portrait with pointed ears and a white chest patch
const OWNER_PHOTO_SRC =
  "data:image/png;base64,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";
// 120x160 portrait illustration of a grey cat with a white tail tip beside a park bench on grass
const SIGHTING_PHOTO_SRC =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAHgAAACgCAYAAADHCaiQAAAEbklEQVR4Ae3BMUtjeR+G4XsfTuVHSJ3exkqwSzHNBITBJk1YCEimGURsUqcRkTQRQRjSpJGA4LbpBCsbe2Gb9z3bbvVvd5lCEPfkzDHGnOxvn+v65X/5739hYQkLTVhowkITFpqw0ISFJiw0YaEJC01YaMJCExaasNCEhSYsNGGhCQtNWGjCQhMWmrDQhIUmLDRhoQkLTVhowkITFpqw0ISFJiw0YaEJC01YaMJCExaasNCEhSYsNGGhCQtNWGjCQhMWmrDQhIUmLDRhoQkLTVhowkITFpqw0ISFJiw0YaEJC01YaMJCExaasNCEhSYstOyPP/9PFXeXp0Szd3hCdMJCExZaRkV7hycUGRyfU2R4dkQdBsfnFBmeHfFfJCw0YaFlVHR3eUqRT00K3V2eUodPTQrdXZ7y2t7hCdEJC01YJePRjGWMRzPqJCw0YZWNRzPeYjyaUTdhoQn7qfFoxrPxaMZrN9f3vDYezXg2Hs2oS4a92Xg0o9Fo8NLN9T3P8jxnUwgLTVip8WhGkTzPKZLnOUXGoxl1ELa0PM95Kc9zNk1GRXuHJxQZHJ9TZHh2RB0Gx+cUGZ4dsQqNRoNFGo0GL+V5Tt0ybKHxaEaj0WBZjUaDl8ajGV+/fWGdMmyhr9++cHN9z0vDX3/j2eD7Z14b/vobzwbfP/PS129fWLeMiu4uTynyqUmhu8tT6vCpSaG7y1Ne2zs8ITphoWXYQjfX97w2+P6ZMoPvn1nk5vqe/YNd1knYQvsHu6zS/sEu6yYsNGGhCQtNWKn9g12qSClRZv9glzpk2FJSSryWUuKlra0t6pZR0d7hCUUGx+cUGZ4dUYfB8TlFhmdHLGv/YJeb63t+SClRVUqJHzrdFnURVsn+wS4pJZYxncypi7BKppM57zGdzKmDsJ+aTuaswnQyZ92EhSas1HQyZ5Wmkznvtd3cYbu5QxXCFppO5nyE6WTOsrabO7yFsH+N7eYOb5VhG2+7ucOyhBWaTuZ8pOlkThXbzR3eQ9jGurq45b2EbaSri1vKPD49UIWwjXN1cUuZx6cHqhK2Ua4ubinz+PTAWwjbGFcXt5R5fHrgrYT9w3QyZx2mkznPri5uKfP49MAyhP1Dp9tiHTrdFj9cXdyyyOPTA49PDywrw2pzdXFLmV6/zXtlvNPw7IhNMjw74t8gpUSZXr/NKghbu5QSZXr9NqsibK1SSpTp9duskrC1SSlRptdvs2rCCnW6LVYppUSZXr/NRxBWu16/zUcRVqtev81HyrCFOt0W08mcj9Drt1kHYaU63Rar1uu3WRdha9Xrt1knYT/V6bZ4r62tLXr9NusmrJJOt8V7dLot6iCssk63xTI63RZ1ybA36XRb/DCdzPmZTrdF3TJsKZ1ui5emkzmdbotNI2wlOt0Wm0hYaMJCExaasNCEhSYsNGGhCQtNWGjCQhMWmrDQhIUmLDRhoQkLTVhowkITFpqw0ISFJiw0YaEJC01YaMJCExaasNCEhSYsNGGhCQtNWGh/A6yu+8kqggfgAAAAAElFTkSuQmCC";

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
            src={OWNER_PHOTO_SRC}
            alt="Synthetic illustration of a grey cat with pointed ears and a white chest patch"
            caption="Paper Park"
          />
          <PhotoSlot
            label="Sighting photo"
            src={SIGHTING_PHOTO_SRC}
            alt="Synthetic illustration of a grey cat with a white tail tip sitting beside a park bench on grass"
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
            <MapPin number={1} status="confirmed" />
            <MapPin number={2} status="pending" />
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
