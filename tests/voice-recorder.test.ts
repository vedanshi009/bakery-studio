import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chooseRecordingMimeType,
  MAX_RECORDING_SECONDS,
  startVoiceRecording,
} from "../src/lib/voice-recorder";
import { MAX_AUDIO_BYTES } from "../src/lib/transcription";

function fixture() {
  const track = { stop: vi.fn() };
  const stream = Object.assign(new EventTarget(), { getTracks: () => [track] });
  const recorder = {
    mimeType: "audio/webm;codecs=opus",
    state: "inactive",
    ondataavailable: null as ((event: { data: Blob }) => void) | null,
    onstop: null as (() => void) | null,
    onerror: null as (() => void) | null,
    start: vi.fn(() => { recorder.state = "recording"; }),
    stop: vi.fn(() => { recorder.state = "inactive"; }),
  };
  const callbacks = { onFinished: vi.fn(), onError: vi.fn(), onTick: vi.fn() };
  const capture = startVoiceRecording(
    stream as unknown as MediaStream,
    callbacks,
    () => recorder as unknown as MediaRecorder,
  );
  return { track, stream, recorder, callbacks, capture };
}

afterEach(() => vi.useRealTimers());

describe("browser recording lifecycle", () => {
  it("chooses an available compressed format without assuming browser support", () => {
    expect(chooseRecordingMimeType((type) => type === "audio/webm;codecs=opus")).toBe("audio/webm;codecs=opus");
    expect(chooseRecordingMimeType((type) => type === "audio/mp4")).toBe("audio/mp4");
    expect(chooseRecordingMimeType(() => false)).toBeUndefined();
  });

  it("stops recording, gathers the last chunk, and releases the microphone once", () => {
    const { recorder, track, callbacks, capture } = fixture();
    recorder.ondataavailable?.({ data: new Blob(["first"]) });
    capture.stop();
    recorder.ondataavailable?.({ data: new Blob(["last"]) });
    const onstop = recorder.onstop;
    onstop?.();
    onstop?.();
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(callbacks.onFinished).toHaveBeenCalledTimes(1);
    const audio = callbacks.onFinished.mock.calls[0][0] as Blob;
    expect(audio.size).toBe(9);
    expect(audio.type).toBe("audio/webm;codecs=opus");
  });

  it("automatically stops at the 60-second recording limit", () => {
    vi.useFakeTimers();
    const { recorder, callbacks } = fixture();
    vi.advanceTimersByTime(MAX_RECORDING_SECONDS * 1000);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    recorder.onstop?.();
    expect(callbacks.onError).toHaveBeenCalledWith("Audio recording is empty.");
  });

  it("cancels without uploading even when a previously queued callback fires", () => {
    const { recorder, track, callbacks, capture } = fixture();
    const oldStop = recorder.onstop;
    capture.cancel();
    oldStop?.();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(callbacks.onFinished).not.toHaveBeenCalled();
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it("rejects oversized recordings before completion and releases the mic", () => {
    const { recorder, track, callbacks } = fixture();
    recorder.ondataavailable?.({ data: new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)]) });
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).toHaveBeenCalledWith("Recording exceeds 2 MB. Please record a shorter note.");
    expect(callbacks.onFinished).not.toHaveBeenCalled();
  });

  it("releases the microphone if the recorder disconnects", () => {
    const { stream, track, callbacks } = fixture();
    stream.dispatchEvent(new Event("inactive"));
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).toHaveBeenCalledOnce();
    expect(callbacks.onFinished).not.toHaveBeenCalled();
  });
});
