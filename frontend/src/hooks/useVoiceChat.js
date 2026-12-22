import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Conversa por voz com os assistentes, só com as APIs do navegador
 * (reconhecimento de fala e síntese de voz). Não envia áudio ao nosso
 * servidor: o texto reconhecido segue pelo mesmo caminho que o escrito.
 *
 * - Microfone: o que a pessoa diz aparece na caixa de texto e, no fim da
 *   frase, é enviado.
 * - Modo conversa: as respostas são lidas em voz alta e, quando a leitura
 *   termina, o microfone volta a ouvir.
 */

const MAX_SPOKEN_CHARS = 700;

function getRecognitionClass() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

/** Texto em Markdown → texto para ler em voz alta (sem tabelas nem símbolos). */
export function textForSpeech(markdown) {
  const lines = String(markdown || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^\|/.test(line) && !/^[-:| ]+$/.test(line))
    .map((line) => line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*•]\s+/, '')
      .replace(/^\d+\.\s+/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\*\*|__|`/g, ''));
  let text = lines.join('. ').replace(/\.\s*\./g, '.').replace(/:\./g, ':').replace(/\s+/g, ' ').trim();
  if (text.length > MAX_SPOKEN_CHARS) {
    const cut = text.slice(0, MAX_SPOKEN_CHARS);
    text = cut.slice(0, Math.max(cut.lastIndexOf('. '), 200) + 1) + ' Os restantes detalhes estão no ecrã.';
  }
  return text;
}

function cancelSpeech() {
  try { if (typeof window !== 'undefined' && window.speechSynthesis) window.speechSynthesis.cancel(); } catch (_) { /* nada */ }
}

function pickVoice() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  return voices.find((v) => /^pt[-_]AO/i.test(v.lang))
    || voices.find((v) => /^pt[-_]PT/i.test(v.lang))
    || voices.find((v) => /^pt/i.test(v.lang))
    || null;
}

export default function useVoiceChat({ onInterim, onFinal, disabled = false } = {}) {
  const Recognition = getRecognitionClass();
  const recognitionSupported = Boolean(Recognition);
  const speechSupported = typeof window !== 'undefined' && Boolean(window.speechSynthesis);

  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [conversationMode, setConversationMode] = useState(false);
  const [voiceError, setVoiceError] = useState('');

  const recognitionRef = useRef(null);
  const callbacksRef = useRef({ onInterim, onFinal });
  callbacksRef.current = { onInterim, onFinal };
  const modeRef = useRef(false);
  modeRef.current = conversationMode;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const stopListening = useCallback(() => {
    try { recognitionRef.current?.stop(); } catch (_) { /* já parado */ }
    setListening(false);
  }, []);

  const startListening = useCallback(() => {
    if (!Recognition || disabledRef.current) return;
    cancelSpeech();
    setVoiceError('');
    const recognition = new Recognition();
    recognition.lang = 'pt-PT';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    let finalText = '';
    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const piece = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) finalText += piece;
        else interim += piece;
      }
      callbacksRef.current.onInterim?.((finalText + interim).trim());
    };
    recognition.onerror = (event) => {
      const code = event?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        setVoiceError('O navegador não deu acesso ao microfone. Autorize o microfone para este site e tente de novo.');
        setConversationMode(false);
      } else if (code === 'no-speech') {
        setVoiceError('Não ouvi nada. Carregue no microfone e fale de novo.');
      } else if (code !== 'aborted') {
        setVoiceError('Não foi possível reconhecer a voz agora. Pode escrever a pergunta.');
      }
    };
    recognition.onend = () => {
      setListening(false);
      const text = finalText.trim();
      if (text) callbacksRef.current.onFinal?.(text);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch (_) {
      setListening(false);
    }
  }, [Recognition]);

  const stopSpeaking = useCallback(() => {
    cancelSpeech();
    setSpeaking(false);
  }, []);

  const speak = useCallback((markdown) => {
    if (!speechSupported) return;
    const text = textForSpeech(markdown);
    if (!text) return;
    cancelSpeech();
    const utterance = new window.SpeechSynthesisUtterance(text);
    const voice = pickVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang || 'pt-PT';
    utterance.rate = 1;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => {
      setSpeaking(false);
      // Modo conversa: depois de responder, volta a ouvir.
      if (modeRef.current && recognitionSupported && !disabledRef.current) startListening();
    };
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }, [speechSupported, recognitionSupported, startListening]);

  /** Chamado quando chega uma resposta do assistente. */
  const onAssistantReply = useCallback((markdown) => {
    if (modeRef.current) speak(markdown);
  }, [speak]);

  const toggleConversationMode = useCallback(() => {
    setConversationMode((on) => {
      const next = !on;
      if (!next) {
        stopListening();
        stopSpeaking();
      }
      return next;
    });
  }, [stopListening, stopSpeaking]);

  useEffect(() => () => {
    try { recognitionRef.current?.abort(); } catch (_) { /* nada */ }
    cancelSpeech();
  }, [speechSupported]);

  return {
    recognitionSupported,
    speechSupported,
    listening,
    speaking,
    conversationMode,
    voiceError,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
    onAssistantReply,
    toggleConversationMode,
  };
}
