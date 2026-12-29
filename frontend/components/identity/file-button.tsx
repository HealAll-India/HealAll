"use client";

import { useId } from "react";
import { Upload } from "lucide-react";

import { ACCEPTED_FILES } from "@/lib/identity/read-file";

interface Props {
  label: string;
  disabled: boolean;
  onPick: (file: File) => void;
}

/** A full-width file picker that looks like the app's buttons and works from the keyboard. */
export function FileButton({ label, disabled, onPick }: Props) {
  const id = useId();
  return (
    <div className="idv-file" data-disabled={disabled}>
      <input
        id={id}
        type="file"
        className="sr-only"
        accept={ACCEPTED_FILES}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // so the same file can be picked again
          if (file) onPick(file);
        }}
      />
      <label htmlFor={id}>
        <Upload size={18} aria-hidden="true" />
        {label}
      </label>
    </div>
  );
}
