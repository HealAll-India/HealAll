"use client";

import { type FormEvent, useState } from "react";

interface Props {
  wrong: boolean;
  /** Set for Aadhaar, whose PDFs all follow one password rule. */
  isAadhaar: boolean;
  busy: boolean;
  onSubmit: (password: string) => void;
}

/** Asks for a PDF's password. It opens the file here and is not sent or saved. */
export function PdfPassword({ wrong, isAadhaar, busy, onSubmit }: Props) {
  const [password, setPassword] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    if (password) onSubmit(password);
  }

  return (
    <form className="idv-password" onSubmit={submit}>
      <label>
        This PDF has a password
        <input
          type="password"
          autoComplete="off"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={wrong}
        />
      </label>
      <p className="idv-hint" role={wrong ? "alert" : undefined}>
        {wrong ? "That password didn't open it. " : ""}
        {isAadhaar
          ? "It's the first 4 letters of your name in capitals, then your birth year, like ASHA1990. "
          : ""}
        It stays on this device.
      </p>
      <button type="submit" disabled={busy || !password}>
        {busy ? "Opening…" : "Open the PDF"}
      </button>
    </form>
  );
}
