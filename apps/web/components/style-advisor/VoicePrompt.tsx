"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./style-advisor.module.css";

type Recognition = {
  lang: string;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

export function VoicePrompt({ disabled, onText }: { disabled: boolean; onText: (text: string) => void }) {
  const active = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => () => {
    const recognition = active.current;
    if (recognition) {
      recognition.onend = recognition.onresult = recognition.onerror = null;
      recognition.abort();
    }
  }, []);

  function toggle() {
    if (active.current) {
      active.current.stop();
      return;
    }
    const browser = window as SpeechWindow;
    const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Speech) {
      setMessage("Voice input is unavailable in this browser. You can type your look below.");
      return;
    }
    const recognition = new Speech();
    recognition.lang = navigator.language || "en-IN";
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript.trim();
      if (transcript) onText(transcript);
    };
    recognition.onerror = () => setMessage("Couldn’t capture your voice. Check microphone access or type your look.");
    recognition.onend = () => {
      active.current = null;
      setListening(false);
    };
    try {
      setMessage("");
      recognition.start();
      active.current = recognition;
      setListening(true);
    } catch {
      setMessage("Couldn’t start the microphone. You can type your look below.");
    }
  }

  return (
    <div className={styles.voiceControl}>
      <button className={styles.voiceButton} type="button" onClick={toggle} disabled={disabled} aria-pressed={listening}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="9" y="3" width="6" height="12" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6" />
        </svg>
        {listening ? "Stop listening" : "Speak your look"}
      </button>
      {(listening || message) && <p className={styles.hint} role="status">{listening ? "Listening…" : message}</p>}
    </div>
  );
}
