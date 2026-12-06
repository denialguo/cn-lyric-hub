import { useEffect, useState } from 'react';

const tag = voice => String(voice.lang || '').replace('_', '-').toLowerCase();
const PREFERENCES = {
  // Mandarin: mainland first, then Taiwan. zh-HK voices speak Cantonese, so never for pinyin.
  mandarin: [l => l === 'zh-cn' || l.startsWith('cmn'), l => l === 'zh-tw', l => l === 'zh' || l === 'zh-hans' || l === 'zh-hant'],
  cantonese: [l => l === 'zh-hk' || l.startsWith('yue'), l => l === 'zh-mo'],
};

/** Best installed voice for the language, local voices first (they work offline and start faster). */
export function pickVoice(voices, language) {
  for (const matches of PREFERENCES[language] || []) {
    const found = voices.filter(voice => matches(tag(voice)));
    if (found.length) return found.find(voice => voice.localService) || found[0];
  }
  return null;
}

/** Every installed voice for the language, best first (several voices give listeners varied input). */
export function pickVoices(voices, language) {
  return (PREFERENCES[language] || []).flatMap(matches => {
    const found = voices.filter(voice => matches(tag(voice)));
    return [...found.filter(voice => voice.localService), ...found.filter(voice => !voice.localService)];
  });
}

const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);

/** Installed voices for the language, best first; empty while none. Voices load asynchronously in Chrome. */
export function useSpeechVoices(language) {
  const [voices, setVoices] = useState(() => pickVoices(synth()?.getVoices() || [], language));
  useEffect(() => {
    const speech = synth();
    if (!speech) return;
    const update = () => setVoices(pickVoices(speech.getVoices(), language));
    update();
    speech.addEventListener?.('voiceschanged', update);
    return () => speech.removeEventListener?.('voiceschanged', update);
  }, [language]);
  return voices;
}

/** The voice to use, or null while none is installed. */
export const useSpeechVoice = language => useSpeechVoices(language)[0] || null;

/** Speak text with a chosen voice at a learner-friendly rate; a new request replaces the current one. */
export function speak(text, voice, { rate = 0.85 } = {}) {
  const speech = synth();
  if (!speech || !voice || !String(text).trim()) return false;
  speech.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  utterance.rate = rate;
  speech.speak(utterance);
  return true;
}
