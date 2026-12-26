import { MAX_AUDIO_BYTES, validateAudioInput } from "./transcription";

export const MAX_RECORDING_SECONDS = 60;

// Prefer compressed audio that Android Chrome records natively. Never pretend
// the bytes are a different format: the actual recorder MIME is sent to Gemini.
export function chooseRecordingMimeType(
  supports: (mimeType: string) => boolean,
): string | undefined {
  return [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ].find(supports);
}

export function releaseMicrophone(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

export function recordingErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access was denied. Allow access in your browser or enter the details manually.";
  if (name === "NotFoundError")
    return "No microphone was found. You can enter the details manually.";
  if (name === "NotReadableError")
    return "The microphone is unavailable. Close other apps using it and try again.";
  return "Could not record audio. Please try again or enter the details manually.";
}

type RecordingCallbacks = {
  onFinished: (audio: Blob) => void;
  onError: (message: string) => void;
  onTick: (seconds: number) => void;
};

// Owns the microphone and its timers until exactly one terminal outcome.
// The caller handles getUserMedia permissions and decides whether to upload.
export function startVoiceRecording(
  stream: MediaStream,
  callbacks: RecordingCallbacks,
  createRecorder: (stream: MediaStream) => MediaRecorder = (input) => {
    const mimeType = chooseRecordingMimeType((type) =>
      MediaRecorder.isTypeSupported(type),
    );
    return new MediaRecorder(input, {
      ...(mimeType ? { mimeType } : {}),
      audioBitsPerSecond: 64_000,
    });
  },
) {
  let recorder: MediaRecorder;
  try {
    recorder = createRecorder(stream);
  } catch (error) {
    releaseMicrophone(stream);
    throw error;
  }

  const chunks: Blob[] = [];
  let bytes = 0;
  let done = false;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let ticker: ReturnType<typeof setInterval> | undefined;
  const startedAt = Date.now();

  function cleanup() {
    clearTimeout(deadline);
    clearInterval(ticker);
    recorder.ondataavailable = null;
    recorder.onstop = null;
    recorder.onerror = null;
    stream.removeEventListener("inactive", failDisconnected);
    releaseMicrophone(stream);
  }

  function terminate(error?: string) {
    if (done) return;
    done = true;
    cleanup();
    if (recorder.state !== "inactive") {
      try { recorder.stop(); } catch { /* Nothing left to stop. */ }
    }
    chunks.length = 0;
    if (error) callbacks.onError(error);
  }

  function failDisconnected() {
    terminate("The microphone disconnected. Record again or enter the details manually.");
  }

  function stop() {
    if (done || recorder.state === "inactive") return;
    clearTimeout(deadline);
    clearInterval(ticker);
    try {
      recorder.stop();
    } catch {
      terminate("Could not finish the recording. Please try again.");
    }
  }

  recorder.ondataavailable = (event) => {
    if (done || !event.data.size) return;
    bytes += event.data.size;
    if (bytes > MAX_AUDIO_BYTES) {
      terminate("Recording exceeds 2 MB. Please record a shorter note.");
      return;
    }
    chunks.push(event.data);
  };

  recorder.onerror = () => terminate("Recording was interrupted. Please try again.");
  recorder.onstop = () => {
    if (done) return;
    done = true;
    // Use the recorder's actual MIME type (or the recorded chunk's type).
    const audio = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || "" });
    chunks.length = 0;
    cleanup();
    const validated = validateAudioInput(audio);
    if (!validated.ok) callbacks.onError(validated.error);
    else callbacks.onFinished(audio);
  };

  stream.addEventListener("inactive", failDisconnected);
  try {
    // Timeslices enable the size check while recording, not just at the end.
    recorder.start(250);
    deadline = setTimeout(stop, MAX_RECORDING_SECONDS * 1000);
    ticker = setInterval(() => {
      callbacks.onTick(Math.min(MAX_RECORDING_SECONDS, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
  } catch (error) {
    terminate();
    throw error;
  }

  return { stop, cancel: () => terminate() };
}
