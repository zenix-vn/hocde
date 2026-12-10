"use client";

import { useSyncExternalStore } from "react";
import { audioId, type Lang, type Segment } from "./narration";
import { rankVoices } from "./voices";

const LOCALE: Record<Lang, string> = { vi: "vi-VN", en: "en-US" };
const RATE = 0.75; // đọc chậm cho bé mới học chữ
const PITCH = 1.05; // hơi cao một chút cho giọng thân thiện

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function synth(): SpeechSynthesis | null {
  try {
    return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
  } catch {
    return null;
  }
}

// ----- Giọng đọc: phụ huynh chọn được; mặc định tự chọn giọng nữ/tự nhiên tốt nhất của thiết bị -----
const voiceKey = (lang: Lang) => `hd_voice_${lang}`;

function savedVoice(lang: Lang): string | null {
  try {
    return window.localStorage.getItem(voiceKey(lang));
  } catch {
    return null;
  }
}

function pickVoice(s: SpeechSynthesis, lang: Lang): SpeechSynthesisVoice | undefined {
  const ranked = rankVoices(s.getVoices(), lang);
  const saved = savedVoice(lang);
  return ranked.find((v) => v.voiceURI === saved) ?? ranked[0];
}

// ----- Audio tạo sẵn (VieNeu-TTS, xem scripts/tts): /audio/manifest.json liệt kê các câu đã có file -----
type Manifest = { version: number; vi: Set<string> };
let manifest: Manifest | null = null;
let manifestLoad: Promise<void> | null = null;

function loadManifest(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  manifestLoad ??= fetch("/audio/manifest.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((m: { version?: number; vi?: string[] } | null) => {
      if (m && Array.isArray(m.vi)) manifest = { version: m.version ?? 0, vi: new Set(m.vi) };
      notify();
    })
    .catch(() => {
      /* không có audio tạo sẵn: dùng giọng của trình duyệt */
    });
  return manifestLoad;
}
if (typeof window !== "undefined") void loadManifest(); // nạp sớm để lần chạm đầu tiên phát được ngay

function recordedUrl(seg: Segment): string | null {
  if (!manifest || seg.lang !== "vi") return null;
  const id = audioId(seg.text.trim(), "vi");
  return manifest.vi.has(id) ? `/audio/vi/${id}.mp3?v=${manifest.version}` : null;
}

let player: HTMLAudioElement | null = null; // dùng lại một phần tử: iOS chỉ "mở khoá" phần tử đã phát trong lần chạm
let playId = 0; // mỗi lần speak() tăng lên; lượt cũ thấy khác số thì dừng

function playUrl(url: string, id: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (id !== playId) return resolve(true);
    player ??= new Audio();
    const a = player;
    const done = (ok: boolean) => {
      a.onended = a.onerror = null;
      resolve(ok);
    };
    a.onended = () => done(true);
    a.onerror = () => done(false);
    a.src = url;
    a.play().catch(() => done(false));
  });
}

function speakSynth(seg: Segment, id: number): Promise<void> {
  return new Promise((resolve) => {
    const s = synth();
    if (!s || id !== playId) return resolve();
    const u = new SpeechSynthesisUtterance(seg.text);
    u.lang = LOCALE[seg.lang];
    u.rate = RATE;
    u.pitch = PITCH;
    const v = pickVoice(s, seg.lang);
    if (v) u.voice = v;
    u.onend = u.onerror = () => resolve();
    s.speak(u);
  });
}

/** Đọc lần lượt các đoạn (mỗi đoạn có ngôn ngữ riêng). Câu có audio tạo sẵn thì phát file, còn lại dùng giọng trình duyệt. Gọi lại sẽ ngắt lời đang đọc. */
export function speak(segments: Segment[]): void {
  stopSpeaking();
  const id = playId;
  const list = segments.filter((seg) => seg.text.trim());
  if (list.length === 0) return;
  void (async () => {
    try {
      if (!manifest) await Promise.race([loadManifest(), new Promise((r) => setTimeout(r, 1500))]);
      for (const seg of list) {
        if (id !== playId) return;
        const url = recordedUrl(seg);
        if (url && (await playUrl(url, id))) continue;
        await speakSynth(seg, id); // không có file hoặc phát lỗi: dùng giọng trình duyệt
      }
    } catch {
      /* trình duyệt không cho phát: bỏ qua, bé vẫn học được qua chữ */
    }
  })();
}

export function stopSpeaking(): void {
  playId++;
  try {
    if (player) {
      player.onended = player.onerror = null;
      player.pause();
    }
    synth()?.cancel();
  } catch {
    /* bỏ qua */
  }
}

/** Có audio tiếng Việt tạo sẵn (khi đó không cần giọng đọc của thiết bị). */
export function useHasRecorded(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => (manifest?.vi.size ?? 0) > 0,
    () => false,
  );
}

function subscribeVoices(cb: () => void) {
  const s = synth();
  s?.addEventListener?.("voiceschanged", cb);
  listeners.add(cb);
  return () => {
    s?.removeEventListener?.("voiceschanged", cb);
    listeners.delete(cb);
  };
}

/** Máy có giọng đọc cho ngôn ngữ này không? null = chưa biết (danh sách giọng nạp bất đồng bộ). */
export function useHasVoice(lang: Lang): boolean | null {
  const snap = useSyncExternalStore(
    subscribeVoices,
    () => {
      const s = synth();
      if (!s) return "none";
      if (s.getVoices().length === 0) return "unknown";
      return rankVoices(s.getVoices(), lang).length > 0 ? "yes" : "no";
    },
    () => "unknown",
  );
  return snap === "yes" ? true : snap === "unknown" ? null : false;
}

export type VoiceChoice = { uri: string; name: string };

/** Danh sách giọng của ngôn ngữ (tốt nhất đứng đầu) và giọng đang dùng. */
export function useVoiceChoices(lang: Lang): { voices: VoiceChoice[]; current: string } {
  const snap = useSyncExternalStore(
    subscribeVoices,
    () => {
      const s = synth();
      if (!s) return "";
      const ranked = rankVoices(s.getVoices(), lang);
      const current = pickVoice(s, lang)?.voiceURI ?? "";
      return JSON.stringify({ current, voices: ranked.map((v) => ({ uri: v.voiceURI, name: v.name })) });
    },
    () => "",
  );
  return snap ? JSON.parse(snap) : { voices: [], current: "" };
}

const SAMPLE: Record<Lang, string> = { vi: "Xin chào bé yêu!", en: "Hello!" };

export function chooseVoice(lang: Lang, uri: string): void {
  try {
    window.localStorage.setItem(voiceKey(lang), uri);
  } catch {
    /* chế độ riêng tư: chỉ áp dụng cho phiên này */
  }
  notify();
  speak([{ text: SAMPLE[lang], lang }]);
}

// ----- Tuỳ chọn "Tự động đọc" (lưu trên thiết bị, mặc định BẬT vì bé chưa đọc được chữ) -----
const KEY = "hd_autoread";

function readPref(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

export function useAutoRead(): [boolean, (v: boolean) => void] {
  const on = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    readPref,
    () => true,
  );
  const set = (v: boolean) => {
    try {
      window.localStorage.setItem(KEY, v ? "1" : "0");
    } catch {
      /* chế độ riêng tư: chỉ áp dụng cho phiên này */
    }
    if (!v) stopSpeaking();
    notify();
  };
  return [on, set];
}
