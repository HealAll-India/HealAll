"use client";

import { useState } from "react";
import { CircleAlert } from "lucide-react";

import { ConsentBox } from "@/components/identity/consent-box";
import { CoverEditor } from "@/components/identity/cover-editor";
import { FileButton } from "@/components/identity/file-button";
import { PdfPassword } from "@/components/identity/pdf-password";
import { ApiError } from "@/lib/api/client";
import { ID_LABEL, type IdentityCheck, type OtherIdType, submitOtherId } from "@/lib/api/identity";
import { findAadhaarQr } from "@/lib/identity/aadhaar-qr";
import { OTHER_ID_CONSENT } from "@/lib/identity/consent";
import { type Box, coveredJpeg, turnBox, turnPicture } from "@/lib/identity/cover";
import { FileProblem, PasswordNeeded, fileToCanvases } from "@/lib/identity/read-file";

/** What each ID should show, and what to cover on it. */
const GUIDE: Record<OtherIdType, string> = {
  driving_licence: "Cover the licence number and any barcode or QR code. Leave your name, photo and date of birth.",
  voter_id: "Cover the EPIC number and any barcode or QR code. Leave your name, photo and date of birth or age.",
  passport:
    "Use the page with your photo. Cover the passport number and the two lines of letters and arrows at the bottom. Leave your name, photo and date of birth.",
  pan: "Cover the 10-character PAN, your signature and the QR code. Leave your name, photo and date of birth.",
};
/** Only a guard here, so it doesn't hold up a member with a different ID for long. */
const AADHAAR_LOOK_MS = 3000;
const TYPES = Object.keys(GUIDE) as OtherIdType[];

interface Props {
  token: string;
  onDone: (check: IdentityCheck) => void;
}

export function OtherIdForm({ token, onDone }: Props) {
  const [idType, setIdType] = useState<OtherIdType>("driving_licence");
  const [agreed, setAgreed] = useState(false);
  const [covered, setCovered] = useState(false);
  const [pages, setPages] = useState<HTMLCanvasElement[]>([]);
  const [page, setPage] = useState(0);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState<{ file: File; wrong: boolean } | null>(null);
  const picture = pages[page];

  function fresh() {
    setBoxes([]);
    setCovered(false);
  }

  async function open(file: File, password?: string) {
    setError(null);
    setBusy(true);
    try {
      const canvases = await fileToCanvases(file, password);
      setLocked(null);
      if ((await findAadhaarQr(canvases, AADHAAR_LOOK_MS)).kind !== "none") {
        setPages([]);
        setError("That's an Aadhaar. Please don't send it here. Use the Aadhaar option, or pick a different ID.");
        return;
      }
      setPages(canvases);
      setPage(0);
      fresh();
    } catch (err) {
      if (err instanceof PasswordNeeded) setLocked({ file, wrong: err.wrong });
      else setError(err instanceof FileProblem ? err.message : "We couldn't open that file. Please try another.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!picture) return;
    setError(null);
    setBusy(true);
    try {
      onDone(await submitOtherId(token, idType, coveredJpeg(picture, boxes)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't send the picture. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card idv-step" aria-labelledby="idv-other-title" aria-busy={busy}>
      <h2 id="idv-other-title" className="section-title">
        Send another ID
      </h2>
      <label>
        Which ID?
        <select
          value={idType}
          onChange={(e) => {
            setIdType(e.target.value as OtherIdType);
            setCovered(false);
          }}
        >
          {TYPES.map((type) => (
            <option key={type} value={type}>
              {ID_LABEL[type]}
            </option>
          ))}
        </select>
      </label>
      <p className="idv-hint">{GUIDE[idType]}</p>

      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}
      {locked ? (
        <PdfPassword
          key={locked.file.name}
          isAadhaar={false}
          wrong={locked.wrong}
          busy={busy}
          onSubmit={(password) => void open(locked.file, password)}
        />
      ) : null}
      <FileButton
        label={busy && !picture ? "Opening on this device…" : picture ? "Choose a different file" : "Choose photo or file"}
        disabled={busy}
        onPick={(file) => {
          setLocked(null);
          void open(file);
        }}
      />

      {picture ? (
        <>
          {pages.length > 1 ? (
            <label>
              Page to send
              <select
                value={page}
                onChange={(e) => {
                  setPage(Number(e.target.value));
                  fresh();
                }}
              >
                {pages.map((_, i) => (
                  <option key={i} value={i}>
                    Page {i + 1}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <CoverEditor
            picture={picture}
            boxes={boxes}
            onChange={(next) => {
              setBoxes(next);
              setCovered(false);
            }}
            onTurn={() => {
              setPages(pages.map((p, i) => (i === page ? turnPicture(p) : p)));
              setBoxes(boxes.map(turnBox));
              setCovered(false);
            }}
          />
          <label className="idv-check">
            <input type="checkbox" checked={covered} onChange={(e) => setCovered(e.target.checked)} />
            <span>The ID number is covered and can&apos;t be read.</span>
          </label>
          <ConsentBox
            points={OTHER_ID_CONSENT}
            label="I agree to a HealAll admin checking this picture this way."
            checked={agreed}
            onChange={setAgreed}
          />
          <button type="button" disabled={busy || !covered || !agreed} onClick={() => void send()}>
            {busy ? "Sending…" : "Send for checking"}
          </button>
        </>
      ) : null}
    </section>
  );
}
