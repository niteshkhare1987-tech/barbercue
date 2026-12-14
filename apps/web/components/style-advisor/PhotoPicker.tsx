"use client";

import { useEffect, useMemo, useRef } from "react";
import { photoProblem } from "../../lib/style-advisor-api";
import styles from "./style-advisor.module.css";

/** One photo of the customer, kept in the browser only until a look is made. */
export function PhotoPicker({ id, file, onFile, onError, disabled }: { id: string; file: File | null; onFile: (f: File | null) => void; onError: (m: string | null) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return (
    <div className={styles.photoPicker}>
      <input
        ref={input}
        id={id}
        type="file"
        disabled={disabled}
        accept="image/jpeg,image/png,image/webp"
        className={styles.fileInputWrap}
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          const problem = f ? photoProblem(f) : null;
          onError(problem);
          onFile(problem ? null : f);
          if (problem && input.current) input.current.value = "";
        }}
      />
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
        <img src={url} alt="Your photo" className={styles.previewImg} />
      ) : (
        <p className={styles.hint}>A clear, front-facing photo works best. JPEG, PNG or WebP, up to 5 MB.</p>
      )}
      <label htmlFor={id} className={styles.chooseButton}>{file ? "Change photo" : "+ Choose your photo"}</label>
    </div>
  );
}
