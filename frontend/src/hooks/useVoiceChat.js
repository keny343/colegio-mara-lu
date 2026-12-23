import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Conversa por voz com os assistentes, só com as APIs do navegador
 * (reconhecimento de fala e síntese de voz). Não envia áudio ao nosso
 * servidor: o texto reconhecido segue pelo mesmo caminho que o escrito.
 *
 * - Microfone: o que a pessoa diz aparece na caixa de texto e é enviado
 *   depois de um silêncio (2 s; quase 4 s se a frase ficou a meio). Tocar no
 *   botão «Terminar» envia logo.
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


// ---------------------------------------------------------------------------
// Fim da frase: espera-se um silêncio antes de enviar. Se a frase acaba numa
// palavra que pede continuação ("das", "e", "que"…), espera-se mais.
export const SILENCE_MS = 2000;
export const SILENCE_INCOMPLETE_MS = 3800;
const CONTINUATION = /\b(e|ou|de|da|do|das|dos|na|no|nas|nos|em|a|o|as|os|que|com|para|por|pela|pelo|mas|porque|qual|quais|quantos|quantas|como|um|uma|sobre|entre|tem|ter)$/i;

export function silenceDelay(text) {
  return CONTINUATION.test(String(text || '').trim()) ? SILENCE_INCOMPLETE_MS : SILENCE_MS;
}

// Entre as alternativas do reconhecimento, prefere a que tem palavras do
// vocabulário da escola (o motor confunde "sétima classe" com "set MC classe").
const VOCABULARY = ['classe', 'turma', 'nota', 'notas', 'média', 'trimestre', 'aluno', 'alunos',
  'professor', 'professores', 'faltas', 'disciplina', 'disciplinas', 'recurso', 'horário', 'resumo',
  'negativas', 'positivas', 'inscrições', 'matrícula', 'painel', 'exame', 'prova', 'provas',
  'matemática', 'português', 'física', 'química', 'biologia', 'inglês'];

function vocabularyScore(text) {
  const words = String(text || '').toLowerCase().split(/\s+/);
  return words.filter((w) => VOCABULARY.includes(w)).length + (/\d/.test(text) ? 0.5 : 0);
}

export function bestAlternative(result) {
  const options = Array.from({ length: result.length || 0 }, (_, i) => result[i]).filter(Boolean);
  if (!options.length) return '';
  let best = options[0];
  let bestScore = vocabularyScore(normalizeSpoken(best.transcript));
  for (const option of options.slice(1)) {
    const score = vocabularyScore(normalizeSpoken(option.transcript));
    if (score > bestScore) { best = option; bestScore = score; }
  }
  return best.transcript || '';
}

// Números ditos por extenso → forma escrita usada no sistema.
const ORDINAIS = {
  primeira: 1, segunda: 2, terceira: 3, quarta: 4, quinta: 5, sexta: 6, 'sétima': 7, setima: 7,
  oitava: 8, nona: 9, 'décima': 10, decima: 10,
  'décima primeira': 11, 'decima primeira': 11, 'décima segunda': 12, 'decima segunda': 12,
  'décima terceira': 13, 'decima terceira': 13,
};
const CARDINAIS = {
  um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, set: 7,
  oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13,
};
const ORD_MASC = { primeiro: 1, segundo: 2, terceiro: 3 };

export function normalizeSpoken(text) {
  let out = String(text || '').replace(/\s+/g, ' ').trim();
  if (!out) return '';
  const ordKeys = Object.keys(ORDINAIS).sort((a, b) => b.length - a.length).join('|');
  const cardKeys = Object.keys(CARDINAIS).join('|');
  // "sétima classe", "décima primeira classe"
  out = out.replace(new RegExp(`\\b(${ordKeys})\\s+classe\\b`, 'gi'),
    (_, w) => `${ORDINAIS[w.toLowerCase()]}.ª classe`);
  // "sete classe", "7 classe", e erros curtos do motor ("set MC classe")
  out = out.replace(new RegExp(`\\b(${cardKeys}|\\d{1,2})(?:\\s+[a-z]{1,3})?\\s+classe\\b`, 'gi'), (m, w) => {
    const n = /\d/.test(w) ? Number(w) : CARDINAIS[w.toLowerCase()];
    return n >= 1 && n <= 13 ? `${n}.ª classe` : m;
  });
  // Erro frequente do ditado: "notas para dançar" em vez de "notas por lançar".
  out = out.replace(/\b(notas|provas) (?:para|por|a) (?:dançar|dancar|lacar|alançar)\b/gi, '$1 por lançar');
  // "primeiro trimestre" → "1.º trimestre"
  out = out.replace(/\b(primeiro|segundo|terceiro)\s+trimestre\b/gi, (_, w) => `${ORD_MASC[w.toLowerCase()]}.º trimestre`);
  // "décima A" / "sétima A" depois de "turma"
  out = out.replace(new RegExp(`\\bturma\\s+(?:da\\s+)?(${ordKeys})\\s+([a-e])\\b`, 'gi'),
    (_, w, l) => `turma ${ORDINAIS[w.toLowerCase()]}.ª ${l.toUpperCase()}`);
  return out.charAt(0).toUpperCase() + out.slice(1);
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

  const silenceTimerRef = useRef(null);
  const clearSilenceTimer = () => {
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    silenceTimerRef.current = null;
  };

  const startListening = useCallback(() => {
    if (!Recognition || disabledRef.current) return;
    cancelSpeech();
    setVoiceError('');
    const recognition = new Recognition();
    recognition.lang = 'pt-PT';
    recognition.interimResults = true;
    // Contínuo: uma pausa curta não termina a frase; quem decide o fim é o
    // tempo de silêncio abaixo (mais longo se a frase ficou a meio).
    recognition.continuous = true;
    recognition.maxAlternatives = 3;
    let finalText = '';
    let lastInterim = '';
    const scheduleEnd = (text) => {
      clearSilenceTimer();
      silenceTimerRef.current = setTimeout(() => {
        try { recognition.stop(); } catch (_) { /* já parado */ }
      }, silenceDelay(text));
    };
    recognition.onresult = (event) => {
      let finals = '';
      let interim = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) finals += ` ${bestAlternative(result)}`;
        else interim += ` ${result[0]?.transcript || ''}`;
      }
      finalText = finals.trim();
      lastInterim = interim.trim();
      const shown = normalizeSpoken(`${finalText} ${lastInterim}`.trim());
      callbacksRef.current.onInterim?.(shown);
      scheduleEnd(shown);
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
      clearSilenceTimer();
      setListening(false);
      const text = normalizeSpoken(finalText || lastInterim);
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
    clearSilenceTimer();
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
