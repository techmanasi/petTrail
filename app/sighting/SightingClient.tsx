"use client";

import { OwnerPhotos } from "./OwnerPhotos";
import { TermsNote } from "@/app/_components/TermsNote";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LocationPicker } from "@/app/_components/LocationPicker";
import {
  ChoiceChip,
  FlyerHeader,
  MessageBubble,
  PhotoSlot,
  PrimaryButton,
  Screen,
  SecondaryButton,
  TextField,
} from "@/ui";
import { showFirstError } from "@/app/_components/showFirstError";
import {
  buildPrivateLinkUrl,
  buildSightingFormData,
  extractRelayToken,
  formatMessageTime,
  getClientDefaultDateTime,
  readApiError,
  subscribeNoop,
  toLocalDateTimeValue,
  uuidSchema,
  validateSightingForm,
} from "./helpers";
import type {
  GuestBalance,
  PublicPet,
  RelayMessage,
  RelayThread,
  ReportSightingResponse,
  SightingFormErrors,
  SightingFormValues,
} from "./helpers";

const INITIAL_VALUES: SightingFormValues = {
  description: "",
  generalArea: "",
  seenAtLocal: "",
  latText: "",
  lonText: "",
  consentSightingReport: false,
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

export function SightingClient() {
  const searchParams = useSearchParams();
  const rawPetId = searchParams.get("petId");
  const queryPetId = rawPetId && uuidSchema.safeParse(rawPetId).success ? rawPetId : null;
  const queryToken = searchParams.get("token");
  const rawThreadId = searchParams.get("threadId");
  const queryThreadId =
    rawThreadId && uuidSchema.safeParse(rawThreadId).success ? rawThreadId : null;

  const defaultDateTime = useSyncExternalStore(
    subscribeNoop,
    getClientDefaultDateTime,
    () => "",
  );
  const [hasEditedSeenAt, setHasEditedSeenAt] = useState(false);

  const [reportId, setReportId] = useState<string>(() => crypto.randomUUID());
  const [targetPet, setTargetPet] = useState<PublicPet | null>(null);
  const [targetPetError, setTargetPetError] = useState<string | null>(null);

  const [values, setValues] = useState<SightingFormValues>(INITIAL_VALUES);
  const effectiveSeenAt = hasEditedSeenAt ? values.seenAtLocal : defaultDateTime;
  const [fieldErrors, setFieldErrors] = useState<SightingFormErrors>({});
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Sent + relay state
  const [sentResult, setSentResult] = useState<ReportSightingResponse | null>(null);
  const [threadId, setThreadId] = useState<string | null>(queryThreadId);
  const [messages, setMessages] = useState<RelayMessage[]>([]);
  const [balance, setBalance] = useState<GuestBalance>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [loadingThread, setLoadingThread] = useState(Boolean(queryToken || queryThreadId));
  const [threadError, setThreadError] = useState<string | null>(null);
  const [draftMessage, setDraftMessage] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Inline sign-up / log-in prompt at zero remaining messages
  const [authMode, setAuthMode] = useState<"signup" | "login">("signup");
  const [authLogin, setAuthLogin] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const loadPublicPet = useCallback(async (petId: string) => {
    setTargetPetError(null);
    try {
      const res = await fetch(`/api/matches/share/${encodeURIComponent(petId)}`);
      if (!res.ok) {
        setTargetPetError(await readApiError(res, "Could not load flyer pet summary"));
        return;
      }
      const pet = (await res.json()) as PublicPet;
      setTargetPet(pet);
    } catch {
      setTargetPetError("Could not reach the server to load flyer pet summary.");
    }
  }, []);

  // Optional flyer pet context when ?petId=... is provided
  useEffect(() => {
    if (!queryPetId) return;
    let cancelled = false;
    async function initPublicPet(petId: string) {
      try {
        const res = await fetch(`/api/matches/share/${encodeURIComponent(petId)}`);
        if (cancelled) return;
        if (!res.ok) {
          setTargetPetError(await readApiError(res, "Could not load flyer pet summary"));
          return;
        }
        const pet = (await res.json()) as PublicPet;
        if (!cancelled) {
          setTargetPet(pet);
          setTargetPetError(null);
        }
      } catch {
        if (!cancelled) {
          setTargetPetError("Could not reach the server to load flyer pet summary.");
        }
      }
    }
    void initPublicPet(queryPetId);
    return () => {
      cancelled = true;
    };
  }, [queryPetId]);

  const displayedTargetPet =
    queryPetId && targetPet && targetPet.id === queryPetId ? targetPet : null;

  const fetchThread = useCallback(async (id: string, fallbackToken?: string | null) => {
    setLoadingThread(true);
    setThreadError(null);
    try {
      let res = await fetch(`/api/relay/threads/${encodeURIComponent(id)}`, {
        credentials: "same-origin",
      });
      if ((res.status === 401 || res.status === 403) && fallbackToken) {
        const accessRes = await fetch("/api/relay/access", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ token: extractRelayToken(fallbackToken) }),
        });
        if (!accessRes.ok) {
          setThreadError(await readApiError(accessRes, "Could not open private link"));
          return;
        }
        res = await fetch(`/api/relay/threads/${encodeURIComponent(id)}`, {
          credentials: "same-origin",
        });
      }
      if (!res.ok) {
        setThreadError(await readApiError(res, "Could not load messages"));
        return;
      }
      const data = (await res.json()) as RelayThread;
      setThreadId(data.id);
      setMessages(data.messages);
      setBalance(data.balance);
      setBalanceError(null);
    } catch {
      setThreadError("Could not reach the server to load messages.");
    } finally {
      setLoadingThread(false);
    }
  }, []);

  const refreshBalance = useCallback(async () => {
    setBalanceError(null);
    try {
      const res = await fetch("/api/relay/balance", { credentials: "same-origin" });
      if (!res.ok) {
        setBalanceError(await readApiError(res, "Could not load message allowance"));
        return;
      }
      setBalance((await res.json()) as GuestBalance);
    } catch {
      setBalanceError("Could not reach the server to check message allowance.");
    }
  }, []);

  const openTokenThread = useCallback(async (tokenValue: string) => {
    setLoadingThread(true);
    setThreadError(null);
    try {
      const accessRes = await fetch("/api/relay/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ token: extractRelayToken(tokenValue) }),
      });
      if (!accessRes.ok) {
        setThreadError(await readApiError(accessRes, "Could not open private link"));
        setLoadingThread(false);
        return;
      }
      const opened = (await accessRes.json()) as { threadId: string };
      await fetchThread(opened.threadId, tokenValue);
    } catch {
      setThreadError("Could not reach the server to open this thread.");
      setLoadingThread(false);
    }
  }, [fetchThread]);

  // Open existing relay thread when arriving via ?token= or ?threadId=
  useEffect(() => {
    if (!queryToken && !queryThreadId) return;
    let cancelled = false;

    async function openExistingThread() {
      try {
        let resolvedId = queryThreadId;
        if (queryToken) {
          const accessRes = await fetch("/api/relay/access", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ token: extractRelayToken(queryToken) }),
          });
          if (!accessRes.ok) {
            if (!cancelled) {
              setThreadError(await readApiError(accessRes, "Could not open private link"));
              setLoadingThread(false);
            }
            return;
          }
          const opened = (await accessRes.json()) as { threadId: string };
          resolvedId = opened.threadId;
        }
        if (resolvedId && !cancelled) {
          const res = await fetch(`/api/relay/threads/${encodeURIComponent(resolvedId)}`, {
            credentials: "same-origin",
          });
          if (cancelled) return;
          if (!res.ok) {
            setThreadError(await readApiError(res, "Could not load messages"));
            setLoadingThread(false);
            return;
          }
          const data = (await res.json()) as RelayThread;
          setThreadId(data.id);
          setMessages(data.messages);
          setBalance(data.balance);
          setLoadingThread(false);
        }
      } catch {
        if (!cancelled) {
          setThreadError("Could not reach the server to open this thread.");
          setLoadingThread(false);
        }
      }
    }

    void openExistingThread();
    return () => {
      cancelled = true;
    };
  }, [fetchThread, queryThreadId, queryToken]);

  function handlePhotoSelect(file: File | null) {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(file);
    setPhotoPreviewUrl(file ? URL.createObjectURL(file) : null);
    if (file) {
      setFieldErrors((prev) => ({ ...prev, description: undefined }));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setSubmitError(null);

    const currentValues: SightingFormValues = {
      ...values,
      seenAtLocal: effectiveSeenAt,
    };
    const errors = validateSightingForm(currentValues, Boolean(photoFile));
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setSubmitError("Check the highlighted fields before sending.");
      showFirstError(form);
      return;
    }

    setSubmitting(true);
    try {
      const formData = buildSightingFormData({
        reportId,
        reportedPetId: queryPetId,
        values: currentValues,
        file: photoFile,
      });
      const res = await fetch("/api/intake/sightings", {
        method: "POST",
        credentials: "same-origin",
        body: formData,
      });
      if (!res.ok) {
        setSubmitError(await readApiError(res, "Could not send sighting"));
        return;
      }

      const result = (await res.json()) as ReportSightingResponse;
      setSentResult(result);
      setThreadId(result.threadId);
      setBalance(result.balance);
      setBalanceError(null);
      setMessages([]);
      setThreadError(null);
      setMessageError(null);
      setAuthSuccess(null);

      if (result.threadId) {
        await fetchThread(result.threadId, result.privateLink);
      }
    } catch {
      setSubmitError("Network error while sending sighting. You can retry safely.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendMessage(rawBody: string) {
    const body = rawBody.trim();
    if (!threadId || !body) return;

    setSendingMessage(true);
    setMessageError(null);
    try {
      const res = await fetch(`/api/relay/threads/${encodeURIComponent(threadId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ body }),
      });
      if (!res.ok) {
        const message = await readApiError(res, "Could not send message");
        setMessageError(message);
        if (res.status === 403) {
          await refreshBalance();
        }
        return;
      }
      const updated = (await res.json()) as RelayThread;
      setMessages(updated.messages);
      setBalance(updated.balance);
      if (rawBody === draftMessage) {
        setDraftMessage("");
      }
    } catch {
      setMessageError("Network error while sending message.");
    } finally {
      setSendingMessage(false);
    }
  }

  async function handleSignUpToContinue() {
    if (!authLogin.trim() || !authPassword) {
      setAuthError("Enter a test username and password.");
      return;
    }
    setAuthBusy(true);
    setAuthError(null);
    setAuthSuccess(null);
    try {
      const endpoint =
        authMode === "signup" ? "/api/intake/auth/signup" : "/api/intake/auth/login";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ login: authLogin.trim(), password: authPassword }),
      });
      if (!res.ok) {
        setAuthError(
          await readApiError(
            res,
            authMode === "signup" ? "Could not create account" : "Could not log in",
          ),
        );
        return;
      }
      setAuthPassword("");
      setAuthSuccess("Account active. You can continue messaging.");
      if (threadId) {
        await fetchThread(threadId, sentResult?.privateLink);
      } else {
        await refreshBalance();
      }
    } catch {
      setAuthError("Network error while creating account.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleCopyPrivateLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
    } catch {
      setCopiedLink(false);
    }
  }

  function handleReportAnother() {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setReportId(crypto.randomUUID());
    setValues({ ...INITIAL_VALUES, seenAtLocal: toLocalDateTimeValue() });
    setHasEditedSeenAt(true);
    setFieldErrors({});
    setSubmitError(null);
    setSentResult(null);
    setThreadId(null);
    setMessages([]);
    setBalanceError(null);
    setThreadError(null);
    setMessageError(null);
    setDraftMessage("");
    setCopiedLink(false);
    setAuthError(null);
    setAuthSuccess(null);
  }

  const isSentScreen = Boolean(sentResult || queryToken || queryThreadId);

  if (isSentScreen) {
    const privateUrl =
      sentResult?.privateLink && typeof window !== "undefined"
        ? buildPrivateLinkUrl(sentResult.privateLink, window.location.origin)
        : sentResult?.privateLink ?? null;
    const atZeroMessages = Boolean(threadId) && balance !== null && balance.remaining === 0;
    const canSend = balance === null || balance.remaining > 0;

    return (
      <Screen
        header={
          <FlyerHeader
            title="Sent. Thank you."
            status={
              threadId
                ? "Possible match, not certain · Message the owner"
                : "Sighting recorded · No account needed"
            }
          />
        }
        action={
          <>
            <SecondaryButton fullWidth onClick={handleReportAnother}>
              Report another sighting
            </SecondaryButton>
            <Link href="/" className="pt-btn pt-btn-secondary pt-btn-full">
              Back to home
            </Link>
          </>
        }
      >
        <section
          aria-live="polite"
          className="pt-stack"
          style={{
            border: "var(--border-width) solid var(--ink)",
            backgroundColor: "var(--flyer)",
            padding: "12px",
          }}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>
            {threadId
              ? "Your sighting was sent. You can message the owner below."
              : sentResult
                ? "Your sighting was saved. An owner can check it as a possible match."
                : "Opening your messages."}
          </p>
          {!threadId ? null : balance !== null ? (
            <p className="pt-data" style={{ margin: 0, color: "var(--ink)" }}>
              Messages left: <strong>{balance.remaining}</strong>
              {" · "}3 messages with your first report, plus 2 with each later report. Unused messages carry over.
            </p>
          ) : balanceError ? (
            <div role="alert" className="pt-stack">
              <span className="pt-field-error">{balanceError}</span>
              <SecondaryButton onClick={() => void refreshBalance()}>
                Retry
              </SecondaryButton>
            </div>
          ) : (
            <p className="pt-data" style={{ margin: 0, color: "var(--ink)" }}>
              Signed in — messaging is open.
            </p>
          )}
        </section>

        {!threadId && loadingThread ? (
          <p role="status" className="pt-data">
            Loading messages...
          </p>
        ) : null}

        {!threadId && threadError ? (
          <div
            role="alert"
            className="pt-stack"
            style={{
              border: "var(--border-width) solid var(--ink)",
              backgroundColor: "var(--field)",
              padding: "12px",
            }}
          >
            <span>{threadError}</span>
            {queryToken ? (
              <SecondaryButton onClick={() => void openTokenThread(queryToken)}>
                Retry
              </SecondaryButton>
            ) : null}
          </div>
        ) : null}

        {privateUrl ? (
          <section
            aria-labelledby="private-link-heading"
            className="pt-stack"
            style={{
              border: "var(--border-width) solid var(--ink)",
              backgroundColor: "var(--field)",
              padding: "12px",
            }}
          >
            <h2 id="private-link-heading" className="pt-heading">
              Private reply link
            </h2>
            <p className="pt-data" style={{ margin: 0 }}>
              Save this link to check owner replies without creating an account.
            </p>
            <p
              className="pt-data"
              style={{
                margin: 0,
                color: "var(--ink)",
                overflowWrap: "anywhere",
              }}
            >
              {privateUrl}
            </p>
            <SecondaryButton
              fullWidth
              onClick={() => void handleCopyPrivateLink(privateUrl)}
            >
              {copiedLink ? "Private link copied" : "Copy private link"}
            </SecondaryButton>
          </section>
        ) : null}

        {threadId ? (
          <section className="pt-stack" aria-labelledby="messages-heading">
            <div className="pt-row" style={{ justifyContent: "space-between" }}>
              <h2 id="messages-heading" className="pt-heading">
                Messages
              </h2>
              <SecondaryButton
                disabled={loadingThread}
                onClick={() => void fetchThread(threadId, sentResult?.privateLink)}
              >
                {loadingThread ? "Refreshing..." : "Check for replies"}
              </SecondaryButton>
            </div>

            {loadingThread && messages.length === 0 ? (
              <p role="status" className="pt-data">
                Loading messages...
              </p>
            ) : null}

            {threadError ? (
              <div
                role="alert"
                className="pt-stack"
                style={{
                  border: "var(--border-width) solid var(--ink)",
                  backgroundColor: "var(--field)",
                  padding: "12px",
                }}
              >
                <span>{threadError}</span>
                <SecondaryButton
                  onClick={() => void fetchThread(threadId, sentResult?.privateLink)}
                >
                  Retry
                </SecondaryButton>
              </div>
            ) : null}

            {!loadingThread && !threadError && messages.length === 0 ? (
              <p
                className="pt-data"
                style={{
                  margin: 0,
                  border: "1px solid var(--rule)",
                  padding: "12px",
                  backgroundColor: "var(--field)",
                }}
              >
                No messages yet. Reply Yes, No, or write a short note below.
              </p>
            ) : null}

            {messages.length > 0 ? (
              <div className="pt-message-list">
                {messages.map((msg) => (
                  <MessageBubble
                    key={msg.id}
                    sender={msg.sender === "reporter" ? "own" : "other"}
                    senderLabel={msg.sender === "reporter" ? "You" : "Owner"}
                    time={formatMessageTime(msg.createdAt)}
                    body={msg.body}
                  />
                ))}
              </div>
            ) : null}

            {canSend ? (
              <div className="pt-stack">
                <div className="pt-field" role="group" aria-labelledby="quick-reply-label">
                  <span id="quick-reply-label" className="pt-field-label">
                    Quick replies
                  </span>
                  <div className="pt-row">
                    <SecondaryButton
                      disabled={sendingMessage}
                      onClick={() => void handleSendMessage("Yes")}
                    >
                      Yes
                    </SecondaryButton>
                    <SecondaryButton
                      disabled={sendingMessage}
                      onClick={() => void handleSendMessage("No")}
                    >
                      No
                    </SecondaryButton>
                  </div>
                </div>

                <TextField
                  label="Message the owner"
                  name="relayMessage"
                  multiline
                  rows={2}
                  value={draftMessage}
                  onChange={(event) => {
                    setDraftMessage(event.currentTarget.value);
                    setMessageError(null);
                  }}
                  placeholder="Still near the north bench by the gate."
                  error={messageError ?? undefined}
                />

                <PrimaryButton
                  fullWidth
                  disabled={sendingMessage || !draftMessage.trim()}
                  onClick={() => void handleSendMessage(draftMessage)}
                >
                  {sendingMessage ? "Sending..." : "Send message"}
                </PrimaryButton>
              </div>
            ) : messageError ? (
              <span role="alert" className="pt-field-error">
                {messageError}
              </span>
            ) : null}
          </section>
        ) : null}

        {atZeroMessages ? (
          <section
            aria-labelledby="zero-balance-heading"
            className="pt-stack"
            style={{
              border: "var(--border-width) solid var(--ink)",
              backgroundColor: "var(--flyer)",
              padding: "12px",
            }}
          >
            <h2 id="zero-balance-heading" className="pt-heading">
              Sign up to keep messaging
            </h2>
            <p style={{ margin: 0 }}>
              You have 0 messages left as a guest. Create an account to continue messaging—your
              existing thread and sightings stay linked.
            </p>
            <div className="pt-row" role="group" aria-label="Account option">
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
              name="finderLogin"
              value={authLogin}
              onChange={(event) => setAuthLogin(event.currentTarget.value)}
              placeholder="finder-1"
              autoComplete="username"
              hint="Test username only, no real email or phone."
            />
            <TextField
              label="Password"
              name="finderPassword"
              type="password"
              value={authPassword}
              onChange={(event) => setAuthPassword(event.currentTarget.value)}
              autoComplete={authMode === "signup" ? "new-password" : "current-password"}
            />
            {authError ? (
              <span role="alert" className="pt-field-error">
                {authError}
              </span>
            ) : null}
            {authSuccess ? (
              <span role="status" className="pt-data" style={{ color: "var(--ink)" }}>
                {authSuccess}
              </span>
            ) : null}
            <PrimaryButton
              fullWidth
              disabled={authBusy}
              onClick={() => void handleSignUpToContinue()}
            >
              {authBusy
                ? authMode === "signup"
                  ? "Creating account..."
                  : "Logging in..."
                : authMode === "signup"
                  ? "Create account to continue"
                  : "Log in to continue"}
            </PrimaryButton>
          </section>
        ) : null}
      </Screen>
    );
  }

  return (
    <Screen
      header={
        <FlyerHeader
          title="Saw an animal?"
          status="No account needed · Test data only"
        />
      }
      action={
        <PrimaryButton type="submit" fullWidth disabled={submitting}>
          {submitting ? "Sending sighting..." : "Send sighting"}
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
          Test data only. Do not include people or vehicle number plates in photos or notes.
        </p>
      </div>

      {displayedTargetPet ? (
        <section
          aria-label="Flyer pet summary"
          className="pt-stack"
          style={{
            border: "var(--border-width) solid var(--ink)",
            backgroundColor: "var(--field)",
            padding: "12px",
          }}
        >
          <p style={{ margin: 0, fontWeight: 600 }}>
            Reporting a possible sighting for {displayedTargetPet.name}
          </p>
          <p className="pt-data" style={{ margin: 0, color: "var(--ink)" }}>
            {displayedTargetPet.publicDescription} · {displayedTargetPet.generalArea}
          </p>
          <OwnerPhotos petName={displayedTargetPet.name} photoIds={displayedTargetPet.photoIds} />
          <Link className="pt-btn pt-btn-secondary" href={`/share/${displayedTargetPet.id}`}>Back to the lost pet report</Link>
        </section>
      ) : targetPetError && queryPetId ? (
        <div
          role="alert"
          className="pt-stack"
          style={{
            border: "var(--border-width) solid var(--ink)",
            backgroundColor: "var(--field)",
            padding: "12px",
          }}
        >
          <span>{targetPetError} You can still send your sighting below.</span>
          <SecondaryButton onClick={() => void loadPublicPet(queryPetId)}>
            Retry loading pet details
          </SecondaryButton>
        </div>
      ) : null}

      <section className="pt-stack" aria-labelledby="sighting-photo-heading">
        <h2 id="sighting-photo-heading" className="pt-heading">
          Photo (optional)
        </h2>
        <PhotoSlot
          label="Animal photo"
          caption={photoFile ? "Selected" : "Optional"}
          aspect="landscape"
          src={photoPreviewUrl}
          alt="Selected animal sighting preview"
          upload
          disabled={submitting}
          onFileSelect={handlePhotoSelect}
        />
        {photoFile ? (
          <SecondaryButton onClick={() => handlePhotoSelect(null)}>
            Remove photo
          </SecondaryButton>
        ) : null}
      </section>

      <section className="pt-stack" aria-labelledby="sighting-what-heading">
        <h2 id="sighting-what-heading" className="pt-heading">
          What
        </h2>
        <TextField
          label="What did you see?"
          name="description"
          multiline
          rows={3}
          value={values.description}
          onChange={(event) => {
            const description = event.currentTarget.value;
            setValues((prev) => ({ ...prev, description }));
            setFieldErrors((prev) => ({ ...prev, description: undefined }));
          }}
          placeholder="Grey cat with a white tail tip near the north bench."
          hint={
            photoFile
              ? "Optional when a photo is attached."
              : "Describe species, colour, size and markings. Required without a photo."
          }
          error={fieldErrors.description}
        />
      </section>

      <section className="pt-stack" aria-labelledby="sighting-where-heading">
        <h2 id="sighting-where-heading" className="pt-heading">
          Where
        </h2>
        <TextField
          label="General area or landmark"
          name="generalArea"
          value={values.generalArea}
          onChange={(event) => {
            const generalArea = event.currentTarget.value;
            setValues((prev) => ({ ...prev, generalArea }));
            setFieldErrors((prev) => ({ ...prev, generalArea: undefined }));
          }}
          placeholder="Paper Park, north bench"
          hint="Area or landmark only. No exact home addresses."
          error={fieldErrors.generalArea}
          required
        />

        <LocationPicker
          label="Exact location"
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
      </section>

      <section className="pt-stack" aria-labelledby="sighting-when-heading">
        <h2 id="sighting-when-heading" className="pt-heading">
          When
        </h2>
        <TextField
          label="When did you see them?"
          name="seenAt"
          type="datetime-local"
          value={effectiveSeenAt}
          onChange={(event) => {
            const seenAtLocal = event.currentTarget.value;
            setHasEditedSeenAt(true);
            setValues((prev) => ({ ...prev, seenAtLocal }));
            setFieldErrors((prev) => ({ ...prev, seenAtLocal: undefined }));
          }}
          error={fieldErrors.seenAtLocal}
          required
        />
      </section>

      <section className="pt-stack" aria-labelledby="sighting-consent-heading">
        <h2 id="sighting-consent-heading" className="pt-heading">
          Consent
        </h2>
        <ConsentCheckbox
          id="consent-sighting-report"
          checked={values.consentSightingReport}
          label="I agree to submit this sighting report and accept the terms (notice v2)."
          detail="Required. Sets a first-party guest cookie to track message allowance and replies. Test data only."
          error={fieldErrors.consentSightingReport}
          onChange={(next) => {
            setValues((prev) => ({ ...prev, consentSightingReport: next }));
            setFieldErrors((prev) => ({ ...prev, consentSightingReport: undefined }));
          }}
        />
        <TermsNote />
        <ConsentCheckbox
          id="consent-sighting-model"
          checked={values.consentModelProcessing}
          label="I agree to automated photo and text extraction (notice v2)."
          detail="Optional. Helps match possible lost pets by appearance. Test data only."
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
