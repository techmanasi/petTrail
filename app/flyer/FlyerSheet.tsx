import { PhotoSlot } from "@/ui";
import type { PublicPetView } from "./flyer-utils";
import { speciesWord } from "./flyer-utils";

export function ScissorsMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <line x1="8.2" y1="8.2" x2="21" y2="21" />
      <line x1="8.2" y1="15.8" x2="21" y2="3" />
    </svg>
  );
}

export type FlyerQrState = "loading" | "ready" | "error";

export interface FlyerSheetProps {
  pet: PublicPetView;
  photoSrc: string | null;
  qrSrc: string | null;
  qrState: FlyerQrState;
}

function FlyerCard({ pet, photoSrc, qrSrc, qrState, number }: FlyerSheetProps & { number: number }) {
  const species = speciesWord(pet.species);

  return (
    <article
      className="pt-flyer"
      aria-label={`Flyer ${number}: Lost ${species}, ${pet.name}`}
    >
      <div className="pt-flyer-top">
        <p className="pt-flyer-kicker">Lost {species}</p>
        <h2 className="pt-flyer-name">{pet.name}</h2>
      </div>

      {photoSrc ? (
        <div className="pt-flyer-media">
          <PhotoSlot
            className="pt-flyer-photo"
            label="Photo"
            src={photoSrc}
            alt={`${pet.name}, ${pet.publicDescription}`}
            aspect="landscape"
          />
          <p className="pt-flyer-desc">{pet.publicDescription}</p>
        </div>
      ) : (
        <p className="pt-flyer-desc-large">{pet.publicDescription}</p>
      )}

      {pet.approvedFlyerText ? (
        <p className="pt-flyer-approved">{pet.approvedFlyerText}</p>
      ) : null}

      <div className="pt-flyer-footer">
        <div className="pt-flyer-area-block">
          <span className="pt-flyer-label">General area</span>
          <p className="pt-flyer-area">{pet.generalArea}</p>
          {pet.exactLocation ? (
            <span className="pt-flyer-label">{pet.exactLocation.lat.toFixed(5)}, {pet.exactLocation.lon.toFixed(5)}</span>
          ) : null}
        </div>
        <div className="pt-flyer-qr">
          {qrState === "ready" && qrSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="pt-flyer-qr-img"
              src={qrSrc}
              alt={`QR code to report a sighting of ${pet.name}`}
              width={240}
              height={240}
            />
          ) : qrState === "error" ? (
            <p className="pt-flyer-qr-msg pt-flyer-qr-error" role="alert">
              QR code unavailable.
            </p>
          ) : (
            <p className="pt-flyer-qr-msg" role="status">
              Preparing QR code…
            </p>
          )}
          <span className="pt-flyer-qr-caption">Scan to report a sighting</span>
        </div>
      </div>
    </article>
  );
}

export function FlyerSheet({ pet, photoSrc, qrSrc, qrState }: FlyerSheetProps) {
  return (
    <div className="pt-flyer-preview" tabIndex={0} role="group" aria-label="Flyer preview">
      <div className="pt-flyer-sheet" data-testid="flyer-sheet">
        {[1, 2, 3, 4].map((number) => (
          <FlyerCard
            key={number}
            number={number}
            pet={pet}
            photoSrc={photoSrc}
            qrSrc={qrSrc}
            qrState={qrState}
          />
        ))}
        <span className="pt-cut pt-cut-vertical" aria-hidden="true" />
        <span className="pt-cut pt-cut-horizontal" aria-hidden="true" />
        <span className="pt-scissors pt-scissors-top" aria-hidden="true">
          <ScissorsMark />
        </span>
        <span className="pt-scissors pt-scissors-left" aria-hidden="true">
          <ScissorsMark />
        </span>
      </div>
    </div>
  );
}
