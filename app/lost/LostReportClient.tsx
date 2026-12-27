"use client";

import { LOCATION_WARNING } from "@/app/_components/locationWarning";
import { AppearancePicker } from "@/app/_components/AppearancePicker";
import { EMPTY_APPEARANCE } from "./appearance";
import { TermsNote } from "@/app/_components/TermsNote";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Pet } from "@/contracts/domain";
import { LocationPicker } from "@/app/_components/LocationPicker";
import {
  ChoiceChip,
  FlyerHeader,
  PhotoSlot,
  PrimaryButton,
  Screen,
  SecondaryButton,
  TextField,
} from "@/ui";
import { showFirstError } from "@/app/_components/showFirstError";
import {
  buildCreatePetPayload,
  buildPetPhotoFormData,
  getClientDefaultDateTime,
  PHOTO_SLOTS,
  readApiError,
  subscribeNoop,
  toLocalDateTimeValue,
  uuidSchema,
  validateLostForm,
} from "./helpers";
import type {
  ConsentRecord,
  LostFormErrors,
  LostFormValues,
  OutdoorAccess,
  Owner,
  PetSpecies,
  PhotoSlotKey,
} from "./helpers";

const SPECIES_OPTIONS: ReadonlyArray<{ value: PetSpecies; label: string }> = [
  { value: "cat", label: "Cat" },
  { value: "dog", label: "Dog" },
  { value: "bird", label: "Bird" },
  { value: "other", label: "Other" },
  { value: "unknown", label: "Not sure" },
];

const OUTDOOR_OPTIONS: ReadonlyArray<{ value: OutdoorAccess; label: string }> = [
  { value: "indoor", label: "Indoors" },
  { value: "outdoor", label: "Outdoors" },
  { value: "unknown", label: "Not sure" },
];

interface SelectedSlotPhoto {
  file: File | null;
  previewUrl: string | null;
  uploadedPhotoId: string | null;
}

type SlotState = Record<PhotoSlotKey, SelectedSlotPhoto>;

const EMPTY_SLOTS: SlotState = {
  face: { file: null, previewUrl: null, uploadedPhotoId: null },
  side: { file: null, previewUrl: null, uploadedPhotoId: null },
  mark: { file: null, previewUrl: null, uploadedPhotoId: null },
};

const INITIAL_VALUES: LostFormValues = {
  name: "",
  species: "cat",
  outdoorAccess: "indoor",
  appearance: EMPTY_APPEARANCE,
  description: "",
  generalArea: "",
  lastSeenAtLocal: "",
  latText: "",
  lonText: "",
  ownershipQuestion: "",
  ownershipAnswer: "",
  consentLostReport: false,
  consentModelProcessing: false,
};

function ConsentCheckbox({
  id,
  checked,
  label,
  detail,
  error,
  onChange,
}: {
  id: string;
  checked: boolean;
  label: string;
  detail: string;
  error?: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="pt-stack" style={{ gap: "6px" }}>
      <label
        htmlFor={id}
        className="pt-consent"
        style={{
          position: "relative",
          display: "flex",
          alignItems: "flex-start",
          gap: "12px",
          minHeight: "var(--touch-min)",
          padding: "10px 12px",
          border: "var(--border-width) solid var(--ink)",
          backgroundColor: checked ? "var(--flyer)" : "var(--field)",
          cursor: "pointer",
        }}
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.currentTarget.checked)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            margin: 0,
            opacity: 0,
            cursor: "pointer",
          }}
        />
        <span
          aria-hidden="true"
          style={{
            flexShrink: 0,
            width: "24px",
            height: "24px",
            marginTop: "2px",
            border: "var(--border-width) solid var(--ink)",
            backgroundColor: checked ? "var(--ink)" : "var(--field)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {checked ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M3 8.5L6.5 12L13 4.5"
                stroke="var(--flyer)"
                strokeWidth="2.5"
                strokeLinecap="square"
              />
            </svg>
          ) : null}
        </span>
        <span className="pt-stack" style={{ gap: "2px", minWidth: 0 }}>
          <span style={{ fontWeight: 600 }}>{label}</span>
          <span className="pt-data">{detail}</span>
        </span>
      </label>
      {error ? (
        <span role="alert" className="pt-field-error">
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function LostReportClient() {
  const searchParams = useSearchParams();
  const queryPetId = searchParams.get("petId");

  const [owner, setOwner] = useState<Owner | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [authMode, setAuthMode] = useState<"signup" | "login">("signup");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [existingPets, setExistingPets] = useState<Pet[]>([]);
  const [petsError, setPetsError] = useState<string | null>(null);
  const [consentsOpen, setConsentsOpen] = useState(false);
  const [consents, setConsents] = useState<ConsentRecord[] | null>(null);
  const [consentsBusy, setConsentsBusy] = useState(false);
  const [consentsError, setConsentsError] = useState<string | null>(null);

  const defaultDateTime = useSyncExternalStore(
    subscribeNoop,
    getClientDefaultDateTime,
    () => "",
  );
  const [hasEditedLastSeen, setHasEditedLastSeen] = useState(false);

  const [values, setValues] = useState<LostFormValues>(INITIAL_VALUES);
  const [fieldErrors, setFieldErrors] = useState<LostFormErrors>({});
  const [slots, setSlots] = useState<SlotState>(EMPTY_SLOTS);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [activePet, setActivePet] = useState<Pet | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const effectiveLastSeenAt = hasEditedLastSeen ? values.lastSeenAtLocal : defaultDateTime;

  // Revoke object URLs on unmount
  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const loadOwnerPets = useCallback(
    async (preferredPetId: string | null) => {
      setPetsError(null);
      try {
        const res = await fetch("/api/matches/pets", { credentials: "same-origin" });
        if (!res.ok) {
          setPetsError(await readApiError(res, "Could not load your saved pets"));
          return;
        }
        const pets = (await res.json()) as Pet[];
        setExistingPets(pets);
        if (preferredPetId && uuidSchema.safeParse(preferredPetId).success) {
          const foundPet = pets.find((p) => p.id === preferredPetId);
          if (foundPet) setActivePet(foundPet);
        }
      } catch {
        setPetsError("Could not reach the server to load your saved pets.");
      }
    },
    [],
  );

  const fetchSessionState = useCallback(async () => {
    try {
      const res = await fetch("/api/intake/auth/me", { credentials: "same-origin" });
      if (res.status === 401) {
        setOwner(null);
        setExistingPets([]);
        return;
      }
      if (!res.ok) {
        setSessionError(await readApiError(res, "Could not check account session"));
        return;
      }
      const data = (await res.json()) as Owner | null;
      setOwner(data);
      if (data) {
        await loadOwnerPets(queryPetId);
      } else {
        setExistingPets([]);
      }
    } catch {
      setSessionError("Could not reach the server to check your session.");
    } finally {
      setLoadingSession(false);
    }
  }, [loadOwnerPets, queryPetId]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const res = await fetch("/api/intake/auth/me", { credentials: "same-origin" });
        if (cancelled) return;
        if (res.status === 401) {
          setOwner(null);
          setExistingPets([]);
          return;
        }
        if (!res.ok) {
          setSessionError(await readApiError(res, "Could not check account session"));
          return;
        }
        const data = (await res.json()) as Owner | null;
        if (cancelled) return;
        setOwner(data);
        if (data) {
          await loadOwnerPets(queryPetId);
        } else {
          setExistingPets([]);
        }
      } catch {
        if (!cancelled) {
          setSessionError("Could not reach the server to check your session.");
        }
      } finally {
        if (!cancelled) {
          setLoadingSession(false);
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [loadOwnerPets, queryPetId]);

  async function retrySession() {
    setLoadingSession(true);
    setSessionError(null);
    await fetchSessionState();
  }

  async function authenticate(): Promise<Owner | null> {
    if (!login.trim() || !password) {
      setAuthError("Enter a test username and password.");
      return null;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const endpoint =
        authMode === "signup" ? "/api/intake/auth/signup" : "/api/intake/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ login: login.trim(), password }),
      });
      if (!res.ok) {
        setAuthError(
          await readApiError(
            res,
            authMode === "signup" ? "Could not create account" : "Could not log in",
          ),
        );
        return null;
      }
      const signedIn = (await res.json()) as Owner;
      setOwner(signedIn);
      setPassword("");
      await loadOwnerPets(queryPetId);
      return signedIn;
    } catch {
      setAuthError("Network error while signing in. Please try again.");
      return null;
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/intake/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      if (!res.ok) {
        setAuthError(await readApiError(res, "Could not log out"));
        return;
      }
      setOwner(null);
      setExistingPets([]);
      setPetsError(null);
      setActivePet(null);
      setConsents(null);
      setConsentsOpen(false);
    } catch {
      setAuthError("Could not log out. Please try again.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function loadConsents() {
    setConsentsBusy(true);
    setConsentsError(null);
    try {
      const res = await fetch("/api/intake/consents", { credentials: "same-origin" });
      if (!res.ok) {
        setConsentsError(await readApiError(res, "Could not load consents"));
        return;
      }
      setConsents((await res.json()) as ConsentRecord[]);
    } catch {
      setConsentsError("Could not reach the server to load consents.");
    } finally {
      setConsentsBusy(false);
    }
  }

  async function handleWithdrawConsent(consentId: string) {
    setConsentsBusy(true);
    setConsentsError(null);
    try {
      const res = await fetch(`/api/intake/consents/${encodeURIComponent(consentId)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok) {
        setConsentsError(await readApiError(res, "Could not withdraw consent"));
        return;
      }
      await loadConsents();
    } catch {
      setConsentsError("Could not reach the server to withdraw consent.");
    } finally {
      setConsentsBusy(false);
    }
  }

  function handleSlotSelect(key: PhotoSlotKey, file: File | null) {
    setPhotoError(null);
    setPhotoStatus(null);
    setSlots((prev) => {
      const previous = prev[key];
      if (previous.previewUrl) {
        URL.revokeObjectURL(previous.previewUrl);
        previewUrlsRef.current.delete(previous.previewUrl);
      }
      const nextUrl = file ? URL.createObjectURL(file) : null;
      if (nextUrl) {
        previewUrlsRef.current.add(nextUrl);
      }
      return {
        ...prev,
        [key]: {
          file,
          previewUrl: nextUrl,
          uploadedPhotoId: null,
        },
      };
    });
  }

  async function uploadSelectedPhotos(
    petId: string,
  ): Promise<{ uploaded: number; failed: number; lastError: string | null }> {
    let uploaded = 0;
    let failed = 0;
    let lastError: string | null = null;

    for (const { key } of PHOTO_SLOTS) {
      const slot = slots[key];
      if (!slot.file || slot.uploadedPhotoId) continue;

      try {
        const res = await fetch(`/api/intake/pets/${encodeURIComponent(petId)}/photos`, {
          method: "POST",
          credentials: "same-origin",
          body: buildPetPhotoFormData(slot.file),
        });
        if (!res.ok) {
          failed += 1;
          lastError = await readApiError(res, "Could not upload photo");
          continue;
        }
        const created = (await res.json()) as { id: string };
        uploaded += 1;
        setSlots((prev) => ({
          ...prev,
          [key]: { ...prev[key], uploadedPhotoId: created.id },
        }));
      } catch {
        failed += 1;
        lastError = "Network error while uploading photo.";
      }
    }

    return { uploaded, failed, lastError };
  }

  async function handleAddPhotosLater() {
    if (!activePet) return;
    setPhotoBusy(true);
    setPhotoError(null);
    setPhotoStatus(null);
    const { uploaded, failed, lastError } = await uploadSelectedPhotos(activePet.id);
    setPhotoBusy(false);

    if (failed > 0) {
      setPhotoError(
        `${failed} photo upload(s) failed${lastError ? `: ${lastError}` : "."} You can retry now or add photos later.`,
      );
    }
    if (uploaded > 0) {
      setPhotoStatus(`Added ${uploaded} photo(s) to ${activePet.name}.`);
    } else if (failed === 0) {
      setPhotoError("Choose at least one photo slot above first.");
    }
  }

  async function handleRemoveUploadedPhoto(key: PhotoSlotKey) {
    const slot = slots[key];
    if (!slot.uploadedPhotoId) {
      handleSlotSelect(key, null);
      return;
    }
    setPhotoBusy(true);
    setPhotoError(null);
    setPhotoStatus(null);
    try {
      const res = await fetch(`/api/intake/photos/${encodeURIComponent(slot.uploadedPhotoId)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok) {
        setPhotoError(await readApiError(res, "Could not remove photo"));
        return;
      }
      handleSlotSelect(key, null);
      setPhotoStatus("Photo removed.");
    } catch {
      setPhotoError("Network error while removing photo.");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSubmitError(null);
    setPhotoError(null);
    setPhotoStatus(null);

    const currentValues: LostFormValues = {
      ...values,
      lastSeenAtLocal: effectiveLastSeenAt,
    };
    const errors = validateLostForm(currentValues);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setSubmitError("Check the highlighted fields before saving.");
      showFirstError(form);
      return;
    }

    let current = owner;
    if (!current) {
      if (!login.trim() || !password) {
        setAuthError("Sign up or log in above before saving your lost pet report.");
        setSubmitError("Create an account or log in first.");
        return;
      }
      current = await authenticate();
      if (!current) {
        setSubmitError("Could not sign in. Check the account error above.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = buildCreatePetPayload(currentValues);
      const res = await fetch("/api/intake/pets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        setSubmitError(await readApiError(res, "Could not save lost pet report"));
        return;
      }
      const createdPet = (await res.json()) as Pet;
      setActivePet(createdPet);
      setExistingPets((prev) => [createdPet, ...prev.filter((p) => p.id !== createdPet.id)]);

      const { uploaded, failed, lastError } = await uploadSelectedPhotos(createdPet.id);
      if (failed > 0) {
        setPhotoError(
          `Report saved, but ${failed} photo(s) could not upload${lastError ? `: ${lastError}` : "."} You can retry below.`,
        );
      } else if (uploaded > 0) {
        setPhotoStatus(`Saved report with ${uploaded} photo(s).`);
      } else {
        setPhotoStatus("Saved report from your description. You can add photos below any time.");
      }
    } catch {
      setSubmitError("Network error while saving your lost pet report.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleStartNewReport() {
    for (const slot of Object.values(slots)) {
      if (slot.previewUrl) {
        URL.revokeObjectURL(slot.previewUrl);
        previewUrlsRef.current.delete(slot.previewUrl);
      }
    }
    setSlots(EMPTY_SLOTS);
    setActivePet(null);
    setValues({ ...INITIAL_VALUES, lastSeenAtLocal: toLocalDateTimeValue() });
    setHasEditedLastSeen(true);
    setFieldErrors({});
    setSubmitError(null);
    setPhotoError(null);
    setPhotoStatus(null);
  }

  if (activePet) {
    const hasPendingUpload = PHOTO_SLOTS.some(
      ({ key }) => Boolean(slots[key].file && !slots[key].uploadedPhotoId),
    );

    return (
      <Screen
        header={
          <FlyerHeader
            title={activePet.name}
            status={`Lost ${activePet.species} · ${activePet.generalArea} · Saved`}
          />
        }
        action={
          <>
            <Link
              href={`/pet/${encodeURIComponent(activePet.id)}`}
              className="pt-btn pt-btn-primary pt-btn-full"
            >
              Open Owner HQ
            </Link>
            <SecondaryButton fullWidth onClick={handleStartNewReport}>
              Report another lost pet
            </SecondaryButton>
          </>
        }
      >
        <section
          aria-live="polite"
          style={{
            border: "var(--border-width) solid var(--ink)",
            backgroundColor: "var(--flyer)",
            padding: "12px",
          }}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>
            {photoStatus ?? `${activePet.name}'s lost report is saved.`}
          </p>
        </section>

        {photoError ? (
          <div
            role="alert"
            style={{
              border: "var(--border-width) solid var(--ink)",
              backgroundColor: "var(--field)",
              padding: "12px",
            }}
          >
            {photoError}
          </div>
        ) : null}

        <section className="pt-stack" aria-labelledby="saved-summary-heading">
          <h2 id="saved-summary-heading" className="pt-heading">
            Saved details
          </h2>
          <p style={{ margin: 0 }}>{activePet.description}</p>
          <p className="pt-data" style={{ margin: 0 }}>
            Area: {activePet.generalArea} · Access: {activePet.outdoorAccess}
          </p>
        </section>

        <section className="pt-stack" aria-labelledby="add-photos-heading">
          <h2 id="add-photos-heading" className="pt-heading">
            Add photos now or later
          </h2>
          <p className="pt-data" style={{ margin: 0 }}>
            Adding photos later automatically re-checks earlier sightings.
          </p>
          <TermsNote />
          <div className="pt-grid-3">
            {PHOTO_SLOTS.map(({ key, label }) => {
              const slot = slots[key];
              const caption = slot.uploadedPhotoId
                ? "Uploaded"
                : slot.file
                  ? "Ready"
                  : "Optional";
              return (
                <PhotoSlot
                  key={key}
                  label={label}
                  caption={caption}
                  src={slot.previewUrl}
                  alt={`${activePet.name} ${label.toLowerCase()} preview`}
                  disabled={photoBusy}
                  upload
                  onFileSelect={(file) => handleSlotSelect(key, file)}
                />
              );
            })}
          </div>
          <div className="pt-row">
            {PHOTO_SLOTS.map(({ key, label }) =>
              slots[key].file || slots[key].uploadedPhotoId ? (
                <SecondaryButton
                  key={key}
                  disabled={photoBusy}
                  onClick={() => void handleRemoveUploadedPhoto(key)}
                >
                  Remove {label}
                </SecondaryButton>
              ) : null,
            )}
          </div>
          <SecondaryButton
            fullWidth
            disabled={photoBusy || !hasPendingUpload}
            onClick={() => void handleAddPhotosLater()}
          >
            {photoBusy ? "Uploading photos..." : "Upload selected photos"}
          </SecondaryButton>
        </section>

        <Link
          href="/"
          style={{
            display: "inline-flex",
            alignItems: "center",
            minHeight: "var(--touch-min)",
            fontWeight: 600,
          }}
        >
          Back to home
        </Link>
      </Screen>
    );
  }

  return (
    <Screen
      header={
        <FlyerHeader
          title="Lost"
          size="masthead"
          status="Report a lost pet · Test data only"
        />
      }
      action={
        <PrimaryButton type="submit" fullWidth disabled={submitting || authBusy}>
          {submitting ? "Saving report..." : "Save lost report"}
        </PrimaryButton>
      }
      onSubmit={handleSubmit}
    >
      <div
        style={{
          border: "var(--border-width) solid var(--ink)",
          backgroundColor: "var(--flyer)",
          padding: "10px 12px",
        }}
      >
        <p style={{ margin: 0, fontWeight: 600 }}>
          Test data only. A description alone works; photos can be added later.
        </p>
      </div>

      {loadingSession ? (
        <div role="status" className="pt-data">
          Checking account status...
        </div>
      ) : null}

      {sessionError ? (
        <div
          role="alert"
          className="pt-stack"
          style={{
            border: "var(--border-width) solid var(--ink)",
            backgroundColor: "var(--field)",
            padding: "12px",
          }}
        >
          <span>{sessionError}</span>
          <SecondaryButton onClick={() => void retrySession()}>Retry</SecondaryButton>
        </div>
      ) : null}

      <section
        aria-labelledby="lost-account-heading"
        className="pt-stack"
        style={{
          border: "var(--border-width) solid var(--ink)",
          backgroundColor: "var(--field)",
          padding: "12px",
        }}
      >
        <h2 id="lost-account-heading" className="pt-heading">
          Owner account
        </h2>

        {owner ? (
          <div className="pt-stack">
            <p style={{ margin: 0 }}>
              Signed in as <strong>{owner.login}</strong>
            </p>
            <div className="pt-row">
              <SecondaryButton disabled={authBusy} onClick={() => void handleLogout()}>
                Log out
              </SecondaryButton>
              <SecondaryButton
                onClick={() => {
                  const next = !consentsOpen;
                  setConsentsOpen(next);
                  if (next && consents === null) void loadConsents();
                }}
              >
                {consentsOpen ? "Hide consents" : "Manage consents"}
              </SecondaryButton>
            </div>
            {authError ? (
              <span role="alert" className="pt-field-error">
                {authError}
              </span>
            ) : null}
            {petsError ? (
              <div role="alert" className="pt-stack" style={{ borderTop: "1px solid var(--rule)", paddingTop: "10px" }}>
                <span className="pt-field-error">{petsError}</span>
                <SecondaryButton onClick={() => void loadOwnerPets(queryPetId)}>
                  Retry loading pets
                </SecondaryButton>
              </div>
            ) : null}
            {existingPets.length > 0 ? (
              <div className="pt-stack" style={{ borderTop: "1px solid var(--rule)", paddingTop: "10px" }}>
                <span className="pt-data">Add photos later to a saved pet:</span>
                <div className="pt-row">
                  {existingPets.map((pet) => (
                    <SecondaryButton key={pet.id} onClick={() => setActivePet(pet)}>
                      Add photos to {pet.name}
                    </SecondaryButton>
                  ))}
                </div>
              </div>
            ) : null}
            {consentsOpen ? (
              <div className="pt-stack" style={{ borderTop: "1px solid var(--rule)", paddingTop: "10px" }}>
                {consentsBusy ? <span className="pt-data">Loading consents...</span> : null}
                {consentsError ? (
                  <div role="alert" className="pt-stack">
                    <span className="pt-field-error">{consentsError}</span>
                    {consents === null ? (
                      <SecondaryButton disabled={consentsBusy} onClick={() => void loadConsents()}>
                        Retry loading consents
                      </SecondaryButton>
                    ) : null}
                  </div>
                ) : null}
                {consents && consents.length === 0 ? (
                  <span className="pt-data">No recorded consents yet.</span>
                ) : null}
                {consents?.map((grant) => (
                  <div
                    key={grant.id}
                    className="pt-row"
                    style={{ justifyContent: "space-between", borderBottom: "1px solid var(--rule)", paddingBottom: "8px" }}
                  >
                    <span className="pt-data" style={{ color: "var(--ink)" }}>
                      {grant.purpose} {grant.withdrawnAt ? "(withdrawn)" : "(active)"}
                    </span>
                    {!grant.withdrawnAt ? (
                      <SecondaryButton
                        disabled={consentsBusy}
                        onClick={() => void handleWithdrawConsent(grant.id)}
                      >
                        Withdraw
                      </SecondaryButton>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="pt-stack">
            <p className="pt-data" style={{ margin: 0 }}>
              An owner account is required to save a lost pet report and receive sightings.
            </p>
            <div className="pt-row" role="group" aria-label="Account action">
              <ChoiceChip
                label="Create account"
                selected={authMode === "signup"}
                onClick={() => {
                  setAuthMode("signup");
                  setAuthError(null);
                }}
              />
              <ChoiceChip
                label="Log in"
                selected={authMode === "login"}
                onClick={() => {
                  setAuthMode("login");
                  setAuthError(null);
                }}
              />
            </div>
            <TextField
              label="Username"
              name="ownerLogin"
              value={login}
              onChange={(event) => setLogin(event.currentTarget.value)}
              placeholder="miso-owner"
              autoComplete="username"
              hint="Test username only, no real email or phone."
            />
            <TextField
              label="Password"
              name="ownerPassword"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.currentTarget.value)}
              autoComplete={authMode === "signup" ? "new-password" : "current-password"}
            />
            {authError ? (
              <span role="alert" className="pt-field-error">
                {authError}
              </span>
            ) : null}
            <SecondaryButton
              fullWidth
              disabled={authBusy}
              onClick={() => void authenticate()}
            >
              {authBusy
                ? authMode === "signup"
                  ? "Creating account..."
                  : "Logging in..."
                : authMode === "signup"
                  ? "Create account"
                  : "Log in"}
            </SecondaryButton>
          </div>
        )}
      </section>

      <section className="pt-stack" aria-labelledby="lost-photos-heading">
        <h2 id="lost-photos-heading" className="pt-heading">
          Photos (optional)
        </h2>
        <p className="pt-data" style={{ margin: 0 }}>
          A description is enough. You can add photos later.
        </p>
        <div className="pt-grid-3">
          {PHOTO_SLOTS.map(({ key, label }) => (
            <PhotoSlot
              key={key}
              label={label}
              caption={slots[key].file ? "Selected" : "Optional"}
              src={slots[key].previewUrl}
              alt={`Selected ${label.toLowerCase()} photo`}
              upload
              disabled={submitting}
              onFileSelect={(file) => handleSlotSelect(key, file)}
            />
          ))}
        </div>
        {PHOTO_SLOTS.some(({ key }) => Boolean(slots[key].file)) ? (
          <div className="pt-row">
            {PHOTO_SLOTS.map(({ key, label }) =>
              slots[key].file ? (
                <SecondaryButton key={key} onClick={() => handleSlotSelect(key, null)}>
                  Remove {label}
                </SecondaryButton>
              ) : null,
            )}
          </div>
        ) : null}
      </section>

      <section className="pt-stack" aria-labelledby="lost-details-heading">
        <h2 id="lost-details-heading" className="pt-heading">
          Pet details
        </h2>
        <TextField
          label="Pet name"
          name="name"
          value={values.name}
          onChange={(event) => {
            const name = event.currentTarget.value;
            setValues((prev) => ({ ...prev, name }));
            setFieldErrors((prev) => ({ ...prev, name: undefined }));
          }}
          placeholder="Miso"
          error={fieldErrors.name}
          required
        />

        <div className="pt-field" role="group" aria-labelledby="species-group-label">
          <span id="species-group-label" className="pt-field-label">
            Species
          </span>
          <div className="pt-row">
            {SPECIES_OPTIONS.map((option) => (
              <ChoiceChip
                key={option.value}
                label={option.label}
                selected={values.species === option.value}
                onClick={() => setValues((prev) => ({ ...prev, species: option.value }))}
              />
            ))}
          </div>
        </div>

        <div className="pt-field" role="group" aria-labelledby="access-group-label">
          <span id="access-group-label" className="pt-field-label">
            Usually kept
          </span>
          <div className="pt-row">
            {OUTDOOR_OPTIONS.map((option) => (
              <ChoiceChip
                key={option.value}
                label={option.label}
                selected={values.outdoorAccess === option.value}
                onClick={() => setValues((prev) => ({ ...prev, outdoorAccess: option.value }))}
              />
            ))}
          </div>
        </div>

        <AppearancePicker
          value={values.appearance ?? EMPTY_APPEARANCE}
          onChange={(appearance) => {
            setValues((prev) => ({ ...prev, appearance }));
            setFieldErrors((prev) => ({ ...prev, description: undefined }));
          }}
        />

        <TextField
          label="Description"
          name="description"
          multiline
          rows={4}
          value={values.description}
          onChange={(event) => {
            const description = event.currentTarget.value;
            setValues((prev) => ({ ...prev, description }));
            setFieldErrors((prev) => ({ ...prev, description: undefined }));
          }}
          placeholder="Grey cat with a small white tail tip and green eyes."
          hint="Optional if you chose above. No personal details."
          error={fieldErrors.description}
        />
      </section>

      <section className="pt-stack" aria-labelledby="lost-where-heading">
        <h2 id="lost-where-heading" className="pt-heading">
          Last seen
        </h2>
        <TextField
          label="General area"
          name="generalArea"
          value={values.generalArea}
          onChange={(event) => {
            const generalArea = event.currentTarget.value;
            setValues((prev) => ({ ...prev, generalArea }));
            setFieldErrors((prev) => ({ ...prev, generalArea: undefined }));
          }}
          placeholder="Paper Park"
          hint="Park or neighbourhood only. No street address."
          error={fieldErrors.generalArea}
          required
        />

        <TextField
          label="When was your pet last seen?"
          name="lastSeenAt"
          type="datetime-local"
          value={effectiveLastSeenAt}
          onChange={(event) => {
            const lastSeenAtLocal = event.currentTarget.value;
            setHasEditedLastSeen(true);
            setValues((prev) => ({ ...prev, lastSeenAtLocal }));
            setFieldErrors((prev) => ({ ...prev, lastSeenAtLocal: undefined }));
          }}
          error={fieldErrors.lastSeenAtLocal}
          required
        />

        <LocationPicker
          label="Last-seen location"
          hint="Search, tap the map or use your location. Drag the pin to adjust it."
          latText={values.latText}
          lonText={values.lonText}
          onCoordsChange={({ latText, lonText }) => {
            setValues((prev) => ({ ...prev, latText, lonText }));
            setFieldErrors((prev) => ({
              ...prev,
              location: undefined,
              latText: undefined,
              lonText: undefined,
            }));
          }}
          locationError={fieldErrors.location}
          latError={fieldErrors.latText}
          lonError={fieldErrors.lonText}
          disabled={submitting}
          required
        />

        <ChoiceChip
          label="Show my exact location"
          selected={values.shareLocation ?? false}
          onClick={() => setValues((prev) => ({ ...prev, shareLocation: !prev.shareLocation }))}
        />
        {values.shareLocation ? (
          <p role="alert" style={{ margin: 0, fontWeight: 600, border: "var(--border-width) solid var(--ink)", backgroundColor: "var(--flyer)", padding: "12px" }}>
            {LOCATION_WARNING}.
          </p>
        ) : (
          <p className="pt-data" style={{ margin: 0 }}>Off: the announcement shows only the general area.</p>
        )}
      </section>

      <section className="pt-stack" aria-labelledby="lost-ownership-heading">
        <h2 id="lost-ownership-heading" className="pt-heading">
          Ownership check
        </h2>
        <TextField
          label="Ownership question"
          name="ownershipQuestion"
          value={values.ownershipQuestion}
          onChange={(event) => {
            const ownershipQuestion = event.currentTarget.value;
            setValues((prev) => ({ ...prev, ownershipQuestion }));
            setFieldErrors((prev) => ({ ...prev, ownershipQuestion: undefined }));
          }}
          placeholder="Which paw has a white mark?"
          hint="Shown to help confirm a possible sighting before contact."
          error={fieldErrors.ownershipQuestion}
          required
        />
        <TextField
          label="Private answer"
          name="ownershipAnswer"
          value={values.ownershipAnswer}
          onChange={(event) => {
            const ownershipAnswer = event.currentTarget.value;
            setValues((prev) => ({ ...prev, ownershipAnswer }));
            setFieldErrors((prev) => ({ ...prev, ownershipAnswer: undefined }));
          }}
          placeholder="Front left"
          hint="Only used for verification."
          error={fieldErrors.ownershipAnswer}
          required
        />
      </section>

      <section className="pt-stack" aria-labelledby="lost-consent-heading">
        <h2 id="lost-consent-heading" className="pt-heading">
          Consent
        </h2>
        <ConsentCheckbox
          id="consent-lost-report"
          checked={values.consentLostReport}
          label="I agree to publish this lost pet report and accept the terms (notice v2)."
          detail="Required. Shared with PetTrail community for matching. Test data only."
          error={fieldErrors.consentLostReport}
          onChange={(next) => {
            setValues((prev) => ({ ...prev, consentLostReport: next }));
            setFieldErrors((prev) => ({ ...prev, consentLostReport: undefined }));
          }}
        />
        <TermsNote />
        <ConsentCheckbox
          id="consent-lost-model"
          checked={values.consentModelProcessing}
          label="I agree to automated photo and text extraction (notice v2)."
          detail="Optional. Helps match possible sightings by appearance. Test data only."
          onChange={(next) =>
            setValues((prev) => ({ ...prev, consentModelProcessing: next }))
          }
        />
      </section>

      {submitError ? (
        <div
          role="alert"
          style={{
            border: "var(--border-width) solid var(--ink)",
            backgroundColor: "var(--flyer)",
            padding: "12px",
            fontWeight: 600,
          }}
        >
          {submitError}
        </div>
      ) : null}

      <Link
        href="/"
        style={{
          display: "inline-flex",
          alignItems: "center",
          minHeight: "var(--touch-min)",
          fontWeight: 600,
        }}
      >
        Back to home
      </Link>
    </Screen>
  );
}
