"use client";

import { useEffect, useRef, useState } from "react";
import { extractVoiceProposal } from "@/app/voice-actions";
import type { ExtractionProposal } from "@/lib/extraction";
import type { Customer } from "@/lib/domain";
import VoiceReview from "@/components/voice-review";
import { MAX_VOICE_ITEMS, TOO_MANY_VOICE_ITEMS } from "@/lib/voice-capture";
import { UNSUPPORTED_INTENT_ERROR } from "@/lib/extraction";
import {
  MAX_RECORDING_SECONDS,
  recordingErrorMessage,
  releaseMicrophone,
  startVoiceRecording,
} from "@/lib/voice-recorder";

type State =
  | { kind: "idle" }
  | { kind: "permission" }
  | { kind: "recording"; seconds: number }
  | { kind: "processing" }
  | { kind: "review"; id: number; transcript: string; items: ExtractionProposal[]; warnings: string[] }
  | { kind: "error"; message: string; audio?: Blob };

export default function VoiceCapture({ customers, ownerId, onActiveChange }: {
  customers: Customer[];
  ownerId: string;
  onActiveChange: (active: boolean) => void;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [remaining, setRemaining] = useState(0);
  const recording = useRef<ReturnType<typeof startVoiceRecording> | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);

  useEffect(() => {
    // Navigating away is not a request cancellation on the server, but stale
    // permission/upload responses must never change the new screen.
    return () => {
      generation.current += 1;
      recording.current?.cancel();
      recording.current = null;
      busy.current = false;
    };
  }, []);

  const active = state.kind === "permission" || state.kind === "recording" || state.kind === "processing" || (state.kind === "review" && remaining > 0);
  useEffect(() => { onActiveChange(active); }, [active, onActiveChange]);
  useEffect(() => {
    if (!active) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    function warnBeforeNavigation(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.download) return;
      if (link.origin === window.location.origin && link.pathname !== window.location.pathname &&
          !window.confirm("Leave voice capture? Unsaved recordings and review items will be lost.")) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    document.addEventListener("click", warnBeforeNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", warnBeforeLeaving);
      document.removeEventListener("click", warnBeforeNavigation, true);
    };
  }, [active]);

  function cancel() {
    generation.current += 1;
    recording.current?.cancel();
    recording.current = null;
    busy.current = false;
    setState({ kind: "idle" });
  }

  // Retain failed audio in memory only. Retry is user-initiated (one new API call).
  async function processAudio(audio: Blob, request: number) {
    const current = () => request === generation.current;
    if (!current()) return;
    recording.current = null;
    setState({ kind: "processing" });
    try {
      const formData = new FormData();
      formData.append("audio", audio, "voice-note");
      const result = await extractVoiceProposal(formData);
      if (!current()) return;
      busy.current = false;
      if (result.ok) {
        setRemaining(result.items.length);
        setState({ kind: "review", id: request, transcript: result.transcript, items: result.items, warnings: result.warnings });
      } else {
        const canRetry = result.error !== TOO_MANY_VOICE_ITEMS && result.error !== UNSUPPORTED_INTENT_ERROR;
        setState({ kind: "error", message: result.error, audio: canRetry ? audio : undefined });
      }
    } catch {
      if (!current()) return;
      busy.current = false;
      setState({ kind: "error", message: "Voice processing failed. Try this recording again or use manual entry.", audio });
    }
  }
  async function retry(audio: Blob) {
    if (busy.current) return;
    busy.current = true;
    await processAudio(audio, ++generation.current);
  }

  async function start() {
    if (busy.current || remaining > 0) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined") {
      setState({ kind: "error", message: "Voice capture needs a supported browser and HTTPS (or localhost). Manual entry is still available." });
      return;
    }
    busy.current = true;
    const request = ++generation.current;
    const current = () => request === generation.current;
    const fail = (message: string) => {
      if (!current()) return;
      recording.current = null;
      busy.current = false;
      setState({ kind: "error", message });
    };
    setState({ kind: "permission" });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!current()) {
        releaseMicrophone(stream);
        return;
      }
      if (document.visibilityState === "hidden") {
        releaseMicrophone(stream);
        fail("Recording stopped when you left the screen. Please try again.");
        return;
      }
      setState({ kind: "recording", seconds: 0 });
      recording.current = startVoiceRecording(stream, {
        onTick: (seconds) => {
          if (current()) setState({ kind: "recording", seconds });
        },
        onError: fail,
        onFinished: (audio) => { void processAudio(audio, request); },
      });
    } catch (error) {
      fail(recordingErrorMessage(error));
    }
  }

  // Cancel recording when the user switches apps/tabs. Mobile browsers can
  // throttle background timers, so do not let a hidden tab keep recording.
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === "hidden" && recording.current) {
        generation.current += 1;
        recording.current.cancel();
        recording.current = null;
        busy.current = false;
        setState({ kind: "error", message: "Recording stopped when you left the screen. Please try again." });
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  return (
    <section className="voice-preview voice-capture" aria-labelledby="voice-capture-heading">
      <div>
        <h2 id="voice-capture-heading">Speak your orders or tasks</h2>
        <p>Hindi, English or Hinglish · up to {MAX_RECORDING_SECONDS} seconds · up to {MAX_VOICE_ITEMS} orders or tasks. Audio is sent to Gemini for processing.</p>
      </div>
      {state.kind === "idle" && (
        <button type="button" className="primary" onClick={() => void start()}>
          <span aria-hidden="true">🎙 </span>Record voice note
        </button>
      )}
      {state.kind === "permission" && (
        <div className="row wrap">
          <p role="status">Waiting for microphone permission…</p>
          <button type="button" className="secondary" onClick={cancel}>Cancel</button>
        </div>
      )}
      {state.kind === "recording" && (
        <>
          <div className="row spread">
            <strong className="voice-recording-indicator">Recording</strong>
            <span aria-label="Elapsed recording time">{state.seconds}s / {MAX_RECORDING_SECONDS}s</span>
          </div>
          <progress aria-label="Recording duration" value={state.seconds} max={MAX_RECORDING_SECONDS} />
          <div className="row wrap">
            <button type="button" className="primary" onClick={() => recording.current?.stop()}>Stop &amp; process</button>
            <button type="button" className="secondary" onClick={cancel}>Cancel</button>
          </div>
        </>
      )}
      {state.kind === "processing" && <p role="status">Preparing your editable items…</p>}
      {state.kind === "error" && (
        <>
          <p role="alert">{state.message}</p>
          <div className="row wrap">
            {state.audio && <button type="button" className="primary" onClick={() => void retry(state.audio!)}>Retry same recording</button>}
            <button type="button" className="secondary" onClick={() => void start()}>Record again</button>
            <button type="button" className="text-button" onClick={cancel}>Clear</button>
          </div>
        </>
      )}
      {state.kind === "review" && (
        <>
          <div className="voice-transcript">
            <strong>What we heard</strong>
            <p dir="auto">{state.transcript}</p>
          </div>
          {state.warnings.length > 0 && (
            <div className="notice">
              <strong>Check these details</strong>
              <ul>{state.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>
            </div>
          )}
          <div className="row spread wrap">
            <h2>{state.items.length} {state.items.length === 1 ? "item" : "items"} found</h2>
            <span role="status">{remaining} left to review</span>
          </div>
          <p>Check the transcript against every item. Fill in missing details and correct mistakes before saving each item. Unsaved items are lost if you leave or reload.</p>
          <VoiceReview key={state.id} proposals={state.items} customers={customers} ownerId={ownerId}
            onResolved={() => setRemaining(value => Math.max(0, value - 1))} />
          {remaining > 0 ? <p>Finish or discard each item before starting another recording. Your manual order draft is kept separately.</p> : (
            <div className="row wrap">
              <button type="button" className="primary" onClick={() => void start()}>Record another note</button>
              <button type="button" className="text-button" onClick={cancel}>Close review</button>
            </div>
          )}
        </>
      )}
      {!active && <p>Prefer typing? Use the manual order form below.</p>}
    </section>
  );
}
