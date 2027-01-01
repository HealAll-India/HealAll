"use client";

import { useState } from "react";
import { CircleAlert, ScanQrCode } from "lucide-react";

import { ConsentBox } from "@/components/identity/consent-box";
import { FileButton } from "@/components/identity/file-button";
import { PdfPassword } from "@/components/identity/pdf-password";
import { ApiError } from "@/lib/api/client";
import { type IdentityCheck, verifyAadhaarQr } from "@/lib/api/identity";
import { readAadhaarFile } from "@/lib/identity/aadhaar-qr";
import { AADHAAR_CONSENT } from "@/lib/identity/consent";
import { FileProblem, PasswordNeeded } from "@/lib/identity/read-file";

const PROBLEM = {
  none: "We couldn't find the large QR code. Hold the phone flat above it and take a sharp, close photo in good light, or use the e-Aadhaar PDF.",
  old: "This is an older Aadhaar QR code that can't be checked safely. Nothing was sent. Download a new e-Aadhaar from UIDAI, or choose another ID.",
} as const;

interface Props {
  token: string;
  onDone: (check: IdentityCheck) => void;
}

export function AadhaarForm({ token, onDone }: Props) {
  const [agreed, setAgreed] = useState(false);
  const [working, setWorking] = useState<"reading" | "checking" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState<{ file: File; wrong: boolean } | null>(null);

  async function check(file: File, password?: string) {
    setError(null);
    setWorking("reading");
    try {
      const qr = await readAadhaarFile(file, password);
      setLocked(null);
      if (qr.kind !== "secure") {
        setError(PROBLEM[qr.kind]);
        return;
      }
      setWorking("checking");
      onDone(await verifyAadhaarQr(token, qr.digits));
    } catch (err) {
      if (err instanceof PasswordNeeded) setLocked({ file, wrong: err.wrong });
      else if (err instanceof FileProblem || err instanceof ApiError) setError(err.message);
      else setError("Something went wrong while reading the file. Please try again.");
    } finally {
      setWorking(null);
    }
  }

  return (
    <section className="card idv-step" aria-labelledby="idv-aadhaar-title" aria-busy={working !== null}>
      <h2 id="idv-aadhaar-title" className="section-title">
        Check with Aadhaar
      </h2>
      <p className="idv-lead">
        <ScanQrCode size={20} aria-hidden="true" />
        Pick a photo, PDF or Word file that shows the large QR code. It is read on this device and not uploaded.
      </p>
      <ConsentBox
        points={AADHAAR_CONSENT}
        label="I agree to HealAll checking my Aadhaar QR code this way."
        checked={agreed}
        onChange={setAgreed}
      />
      {error ? (
        <div className="notice notice--error" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}
      {locked ? (
        <PdfPassword
          key={locked.file.name}
          isAadhaar
          wrong={locked.wrong}
          busy={working !== null}
          onSubmit={(password) => void check(locked.file, password)}
        />
      ) : null}
      <FileButton
        label={working === "reading" ? "Reading on this device…" : working === "checking" ? "Checking…" : "Choose photo or file"}
        disabled={!agreed || working !== null}
        onPick={(file) => {
          setLocked(null);
          void check(file);
        }}
      />
      {!agreed ? <p className="idv-hint">Tick the box above first.</p> : null}
    </section>
  );
}
