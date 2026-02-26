import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Sidebar } from "../components/Sidebar";

type Status = "idle" | "connecting" | "live";

interface TranscriptLine {
  id: number;
  speaker: string;
  text: string;
  type: "user" | "intern" | "system" | "screenshot";
  imageBase64?: string;
}
const STATUS_KEYS: Record<Status, string> = { idle: "meeting.statusIdle", connecting: "meeting.statusConnecting", live: "meeting.statusLive" };
const WAVEFORM_BARS = 40;
const VIDEO_FRAME_INTERVAL_MS = 500; // 2 fps
let lineId = 0;

function float32ToPCM16(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    output[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return output;
}

function arrayBufToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function playReadyChime() {
  const ctx = new AudioContext();
  const notes = [523.25, 659.25, 783.99];
  let t = ctx.currentTime;
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t + i * 0.18);
    gain.gain.linearRampToValueAtTime(0.28, t + i * 0.18 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.5);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t + i * 0.18);
    osc.stop(t + i * 0.18 + 0.55);
  });
  setTimeout(() => ctx.close(), 1500);
}

export function MeetingPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();

  const [status, setStatus] = useState<Status>("idle");
  const [timerText, setTimerText] = useState("00:00");
  const [isMuted, setIsMuted] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [memoryText, setMemoryText] = useState("");
  const [internSpeech, setInternSpeech] = useState("");
  const [internVisible, setInternVisible] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [showLoading, setShowLoading] = useState(false);
  const [progressMessage, setProgressMessage] = useState("");
  const [summary, setSummary] = useState<string | null>(null);
  const [isVideoMode, setIsVideoMode] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const internOverlayRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const waveformRef = useRef<HTMLDivElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const isMutedRef = useRef(false);
  const isConnectedRef = useRef(false);
  const animFrameRef = useRef<number | null>(null);
  const videoFrameIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => { isMutedRef.current = isMuted; }, [isMuted]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript]);

  useEffect(() => {
    return () => { cleanupMedia(); };
  }, []);

  function addTranscript(speaker: string, text: string, type: TranscriptLine["type"], imageBase64?: string) {
    setTranscript((prev) => [...prev, { id: ++lineId, speaker, text, type, imageBase64 }]);
  }

  // ── Timer ──
  function startTimer() {
    let secs = 0;
    timerRef.current = setInterval(() => {
      secs++;
      const m = String(Math.floor(secs / 60)).padStart(2, "0");
      const s = String(secs % 60).padStart(2, "0");
      setTimerText(`${m}:${s}`);
    }, 1000);
  }

  function stopTimer() {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    setTimerText("00:00");
  }

  // ── WebSocket ──
  function connectWebSocket() {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${location.host}/ws/meeting`);
    wsRef.current = ws;

    ws.onopen = () => setStatus("connecting");

    ws.onmessage = (event) => {
      try { handleServerMessage(JSON.parse(event.data)); }
      catch { /* ignore parse errors */ }
    };

    ws.onerror = () => {
      setStatus("idle");
      addTranscript(t("meeting.speakerError"), t("meeting.system.connectionError"), "system");
    };

    ws.onclose = () => {
      if (isConnectedRef.current) setStatus("idle");
    };
  }

  function handleServerMessage(data: Record<string, unknown>) {
    switch (data.type) {
      case "meeting_started":
        isConnectedRef.current = true;
        setStatus("live");
        startTimer();
        playReadyChime();
        addTranscript(t("meeting.speakerSystem"), t("meeting.system.started"), "system");
        if (mediaStreamRef.current) {
          setIsVideoMode(true);
          startVideoFrameLoop();
        }
        break;

      case "reconnecting":
        addTranscript(t("meeting.speakerSystem"), t("meeting.system.reconnecting"), "system");
        break;

      case "reconnected":
        addTranscript(t("meeting.speakerSystem"), t("meeting.system.reconnected"), "system");
        break;

      case "audio":
        if (data.data) queueAudio(data.data as string);
        break;

      case "intern_text":
        if (data.text) {
          showInternSpeechBubble(data.text as string);
          addTranscript("Intern", data.text as string, "intern");
        }
        break;

      case "memory_update":
        if (data.summary) updateMemory(data.summary as string);
        break;

      case "interrupted":
        stopCurrentAudio();
        break;

      case "meeting_ended":
        handleMeetingEnded(data.summary as string | null, data.memoryWritten === true);
        break;

      case "memory_progress":
        if (typeof data.message === "string") setProgressMessage(data.message);
        break;

      case "screenshot_capture":
        captureAndSendScreenshot();
        break;

      case "screenshot_saved":
        addTranscript(t("meeting.speakerSystem"), t("meeting.system.screenshotSaved", { filename: data.filename }), "system");
        break;

      case "error":
        addTranscript(t("meeting.speakerError"), (data.message as string) || t("meeting.system.error"), "system");
        break;
    }
  }

  // ── Audio capture ──
  async function startMicCapture() {
    const micStream = await navigator.mediaDevices.getUserMedia({
      audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    micStreamRef.current = micStream;

    const ctx = new AudioContext({ sampleRate: 16000 });
    audioContextRef.current = ctx;
    const source = ctx.createMediaStreamSource(micStream);

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    analyserRef.current = analyser;

    const processor = ctx.createScriptProcessor(4096, 1, 1);
    source.connect(processor);
    processor.connect(ctx.destination);
    scriptProcessorRef.current = processor;

    processor.onaudioprocess = (e) => {
      if (isMutedRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
      const pcm = float32ToPCM16(e.inputBuffer.getChannelData(0));
      const b64 = arrayBufToBase64(pcm.buffer as ArrayBuffer);
      wsRef.current.send(JSON.stringify({ type: "audio", data: b64, mimeType: "audio/pcm;rate=16000" }));
    };

    animateWaveform();
  }

  function animateWaveform() {
    const analyser = analyserRef.current;
    const container = waveformRef.current;
    if (!analyser || !container) return;
    const bars = container.querySelectorAll<HTMLDivElement>(".waveform-bar");
    const dataArr = new Uint8Array(analyser.frequencyBinCount);
    function draw() {
      animFrameRef.current = requestAnimationFrame(draw);
      analyser!.getByteFrequencyData(dataArr);
      bars.forEach((bar, i) => {
        const val = dataArr[Math.floor(i * dataArr.length / bars.length)] / 255;
        bar.style.height = `${isMutedRef.current ? 4 : Math.max(4, val * 36)}px`;
        bar.style.opacity = isMutedRef.current ? "0.2" : `${0.4 + val * 0.6}`;
      });
    }
    draw();
  }

  // ── Video frame capture (real-time stream to Live API) ──
  function startVideoFrameLoop() {
    if (videoFrameIntervalRef.current) return;
    const captureAndSendFrame = () => {
      const video = videoRef.current;
      const ws = wsRef.current;
      if (!video || !ws || ws.readyState !== WebSocket.OPEN || !mediaStreamRef.current) return;
      if (video.videoWidth === 0 || video.videoHeight === 0) return;

      let canvas = canvasRef.current;
      if (!canvas) {
        canvas = document.createElement("canvas");
        canvasRef.current = canvas;
      }
      canvas.width = Math.min(video.videoWidth, 1280);
      canvas.height = Math.min(video.videoHeight, 720);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.6);
      const base64 = dataUrl.split(",")[1];
      if (base64) {
        ws.send(JSON.stringify({ type: "video", data: base64, mimeType: "image/jpeg" }));
      }
    };
    videoFrameIntervalRef.current = setInterval(captureAndSendFrame, VIDEO_FRAME_INTERVAL_MS);
  }

  function stopVideoFrameLoop() {
    if (videoFrameIntervalRef.current) {
      clearInterval(videoFrameIntervalRef.current);
      videoFrameIntervalRef.current = null;
    }
    setIsVideoMode(false);
  }

  // ── Audio playback ──
  function queueAudio(base64Data: string) {
    try {
      if (!playbackCtxRef.current || playbackCtxRef.current.state === "closed") {
        playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });
        nextStartTimeRef.current = 0;
      }
      const ctx = playbackCtxRef.current;
      const binary = atob(base64Data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const samples = new Int16Array(bytes.buffer);
      const buf = ctx.createBuffer(1, samples.length, 24000);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < samples.length; i++) ch[i] = samples[i] / 32768;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = 1.0;
      src.connect(gain);
      gain.connect(ctx.destination);
      const startAt = Math.max(ctx.currentTime + 0.01, nextStartTimeRef.current);
      src.start(startAt);
      nextStartTimeRef.current = startAt + buf.duration;
    } catch { /* ignore */ }
  }

  function stopCurrentAudio() {
    if (playbackCtxRef.current) { playbackCtxRef.current.close().catch(() => {}); playbackCtxRef.current = null; }
    nextStartTimeRef.current = 0;
  }

  // ── Screenshot: auto-capture on tool call (user already consented verbally) ──
  const captureAndSendScreenshot = useCallback(() => {
    const video = videoRef.current;
    if (!video || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        const base64 = dataUrl.split(",")[1];
        wsRef.current!.send(JSON.stringify({ type: "screenshot", data: base64, mimeType: "image/jpeg" }));
        addTranscript(t("meeting.speakerSystem"), t("meeting.system.screenshotSent"), "screenshot", base64);
      };
      reader.readAsDataURL(blob);
    }, "image/jpeg", 0.85);
  }, [t]);

  // ── UI helpers ──
  function showInternSpeechBubble(text: string) {
    setInternSpeech(text);
    setInternVisible(true);
    if (speechTimeoutRef.current) clearTimeout(speechTimeoutRef.current);
    speechTimeoutRef.current = setTimeout(() => setInternVisible(false), 8000);
  }

  function updateMemory(text: string) {
    if (text) setMemoryText(text);
  }

  function handleMeetingEnded(s: string | null, memoryWritten?: boolean) {
    stopTimer();
    stopVideoFrameLoop();
    setStatus("idle");
    isConnectedRef.current = false;
    stopCurrentAudio();
    setShowLoading(false);
    setProgressMessage("");
    if (memoryWritten) {
      addTranscript(t("meeting.speakerSystem"), t("meeting.system.memorySaved"), "system");
      setMemoryText((prev) => (prev ? `${prev}\n\n${t("meeting.system.memorySavedShort")}` : t("meeting.system.memorySavedShort")));
    }
    if (s) { updateMemory(s); setSummary(s); setShowModal(true); }
  }

  // ── Media cleanup ──
  function cleanupMedia() {
    if (animFrameRef.current) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null; }
    stopVideoFrameLoop();
    scriptProcessorRef.current?.disconnect();
    scriptProcessorRef.current = null;
    audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
    analyserRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  // ── Controls ──
  const handleStart = useCallback(async () => {
    setStatus("connecting");
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      mediaStreamRef.current = screen;
      if (videoRef.current) videoRef.current.srcObject = screen;

      screen.getVideoTracks()[0].onended = () => { if (isConnectedRef.current) handleEnd(); };

      connectWebSocket();
      await startMicCapture();
      addTranscript(t("meeting.speakerSystem"), t("meeting.system.connecting"), "system");
    } catch (err: unknown) {
      setStatus("idle");
      const msg = err instanceof Error ? err.message : t("meeting.error.unknown");
      addTranscript(t("meeting.speakerError"), t("meeting.error.startFailed", { message: msg }), "system");
    }
  }, [t]);

  const handleEnd = useCallback(async () => {
    stopCurrentAudio();
    stopTimer();
    stopVideoFrameLoop();
    setStatus("idle");
    isConnectedRef.current = false;
    setInternVisible(false);
    setShowLoading(true);
    setProgressMessage(t("meeting.savingSub"));

    if (scriptProcessorRef.current) { scriptProcessorRef.current.disconnect(); scriptProcessorRef.current = null; }
    await audioContextRef.current?.close().catch(() => {}); audioContextRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop()); micStreamRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop()); mediaStreamRef.current = null;

    if (animFrameRef.current) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null; }
    if (videoRef.current) videoRef.current.srcObject = null;

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "end_meeting" }));
    }
  }, [t]);

  const isActive = status !== "idle";

  return (
    <>
      <Sidebar />
      <div className="main">
        {/* TopNav */}
        <nav className="topnav">
          <div className="topnav-left">
            <button className="back-btn" onClick={() => navigate("/")} title={t("meeting.back")}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6"/>
              </svg>
            </button>
            <div className="meeting-title">{t("meeting.title")}</div>
          </div>
          <div className={`status-badge ${status}`}>
            <div className="dot" />
            <span>{t(STATUS_KEYS[status])}</span>
          </div>
          <div className="timer">{timerText}</div>
        </nav>

        {isVideoMode && (
          <div className="video-mode-notice" role="status">
            {t("meeting.videoModeNotice")}
          </div>
        )}

        <div className="meeting-content">
          {/* Left: screen + audio + controls */}
          <div className="meeting-main">
            <div className="screen-preview">
              <video ref={videoRef} autoPlay muted playsInline />
              {!isActive && (
                <div className="screen-placeholder">
                  <div style={{ fontSize: 40, opacity: 0.5 }}>🖥</div>
                  <p>{t("meeting.screenPlaceholder")}</p>
                </div>
              )}
              <div ref={internOverlayRef} className={`intern-overlay${internVisible ? " visible" : ""}`}>
                <div className="intern-av" />
                <div>
                  <div className="intern-name-tag">INTERN</div>
                  <div className="intern-speech">{internSpeech}</div>
                </div>
              </div>

            </div>

            <div className="audio-bar">
              <span style={{ fontSize: 16, color: "var(--text-2)" }}>{isMuted ? "🔇" : "🎙"}</span>
              <div className="waveform" ref={waveformRef}>
                {Array.from({ length: WAVEFORM_BARS }, (_, i) => (
                  <div key={i} className="waveform-bar" />
                ))}
              </div>
              <button className={`mic-btn${isMuted ? " muted" : ""}`} onClick={() => setIsMuted((v) => !v)} title={t("meeting.mute")}>
                {isMuted ? "🔇" : "🎙"}
              </button>
            </div>

            <div className="controls">
              <button className="btn btn-primary" onClick={handleStart} disabled={isActive}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <polygon points="23,7 16,12 23,17 23,7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
                </svg>
                {t("meeting.start")}
              </button>
              <button className="btn btn-danger" onClick={handleEnd} disabled={!isActive}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                </svg>
                {t("meeting.end")}
              </button>
            </div>
          </div>

          {/* Right: memory panel */}
          <div className="memory-panel">
            <div className="panel-header">
              <div className="panel-title">{t("meeting.realtimeMemory")}</div>
            </div>
            <div className="panel-content">
              {!memoryText ? (
                <div className="memory-empty">{t("meeting.memoryEmpty")}</div>
              ) : (
                <div className="memory-summary">{memoryText}</div>
              )}
            </div>
            <div className="transcript-area">
              <div className="transcript-title">{t("meeting.transcript")}</div>
              {transcript.map((line) => (
                <div key={line.id} className="transcript-line">
                  <span className={`speaker ${line.type}`}>{line.speaker}：</span>
                  {line.type === "screenshot" && line.imageBase64 ? (
                    <div className="screenshot-thumb-wrap">
                      <span>{line.text}</span>
                      <img
                        className="screenshot-thumb"
                        src={`data:image/jpeg;base64,${line.imageBase64}`}
                        alt={t("meeting.screenshotAlt")}
                      />
                    </div>
                  ) : (
                    line.text
                  )}
                </div>
              ))}
              <div ref={transcriptEndRef} />
            </div>
          </div>
        </div>
      </div>

      {/* Loading modal */}
      {showLoading && (
        <div className="modal-overlay visible">
          <div className="modal modal-loading">
            <div className="loading-spinner" />
            <div className="loading-title">{t("meeting.savingTitle")}</div>
            <div className="loading-sub">{t("meeting.savingSub")}</div>
            {progressMessage && (
              <div className="loading-progress" role="status">{progressMessage}</div>
            )}
          </div>
        </div>
      )}

      {/* Summary modal */}
      {showModal && summary && (
        <div className="modal-overlay visible">
          <div className="modal">
            <h2>{t("meeting.endedTitle")}</h2>
            <div className="subtitle">{t("meeting.endedSub")}</div>
            <div className="summary-section">{summary}</div>
            <div className="modal-actions">
              <button className="btn-outline" onClick={() => setShowModal(false)}>{t("meeting.close")}</button>
              <button className="btn btn-primary" onClick={() => navigate("/chat")}>{t("meeting.goToChat")}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
