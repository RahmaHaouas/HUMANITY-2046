/**
 * Browser speech services.
 * - Text-to-speech: Web Speech API `speechSynthesis` (all modern browsers).
 * - Speech-to-text: `SpeechRecognition` (Chrome, Edge, Safari). Firefox has none: the UI says so.
 * The microphone is only ever opened by an explicit click on the microphone button.
 */

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type RecognitionCtor = new () => RecognitionLike;

export class Speech {
  readonly ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  private Recognition: RecognitionCtor | null =
    (window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }).SpeechRecognition ??
    (window as unknown as { webkitSpeechRecognition?: RecognitionCtor }).webkitSpeechRecognition ??
    null;
  private active: RecognitionLike | null = null;
  private utterance: SpeechSynthesisUtterance | null = null;

  get sttSupported(): boolean {
    return !!this.Recognition;
  }

  get listening(): boolean {
    return !!this.active;
  }

  private voiceFor(lang: 'en' | 'fr'): SpeechSynthesisVoice | undefined {
    const voices = speechSynthesis.getVoices();
    const prefix = lang === 'fr' ? 'fr' : 'en';
    return (
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix) && /natural|neural|online/i.test(v.name)) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(prefix))
    );
  }

  /** Speak `text`. Resolves when speech ends (or immediately if TTS is unavailable). */
  speak(text: string, lang: 'en' | 'fr', onBoundary?: () => void): Promise<void> {
    if (!this.ttsSupported) return Promise.resolve();
    this.cancel();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === 'fr' ? 'fr-FR' : 'en-GB';
      const v = this.voiceFor(lang);
      if (v) u.voice = v;
      u.rate = 1.02;
      u.pitch = 1.15;
      u.onend = u.onerror = () => {
        if (this.utterance === u) this.utterance = null;
        resolve();
      };
      if (onBoundary) u.onboundary = onBoundary;
      this.utterance = u;
      speechSynthesis.speak(u);
      // Some engines never fire onend for empty voices lists: resolve after a reading-time estimate.
      setTimeout(resolve, 1500 + text.length * 75);
    });
  }

  cancel(): void {
    if (this.ttsSupported) speechSynthesis.cancel();
    this.utterance = null;
  }

  /** Listen once. Resolves with the transcript ('' if nothing was understood). */
  listen(lang: 'en' | 'fr'): Promise<string> {
    if (!this.Recognition) return Promise.reject(new Error('unsupported'));
    this.stopListening();
    return new Promise((resolve, reject) => {
      const r = new this.Recognition!();
      r.lang = lang === 'fr' ? 'fr-FR' : 'en-US';
      r.interimResults = false;
      r.maxAlternatives = 1;
      r.continuous = false;
      let text = '';
      r.onresult = (e) => {
        text = Array.from(e.results)
          .map((res) => res[0].transcript)
          .join(' ')
          .trim();
      };
      r.onerror = (e) => {
        this.active = null;
        if (e.error === 'no-speech' || e.error === 'aborted') resolve('');
        else reject(new Error(e.error));
      };
      r.onend = () => {
        this.active = null;
        resolve(text);
      };
      this.active = r;
      r.start();
    });
  }

  stopListening(): void {
    this.active?.stop();
    this.active = null;
  }
}
