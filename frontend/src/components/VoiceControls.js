import React from 'react';
import { Mic, MicOff, Volume2, VolumeX, Square } from 'lucide-react';
import './VoiceControls.css';

/**
 * Botões de voz do compositor: microfone (falar a pergunta) e modo conversa
 * (as respostas são lidas em voz alta e o microfone volta a ouvir).
 * Se o navegador não tiver reconhecimento de fala, só aparece a leitura em voz alta.
 */
export default function VoiceControls({ voice, disabled = false }) {
  if (!voice.recognitionSupported && !voice.speechSupported) return null;

  return (
    <div className="voice-controls">
      {voice.recognitionSupported && (
        <button
          type="button"
          className={`voice-btn ${voice.listening ? 'voice-btn--on' : ''}`}
          onClick={voice.listening ? voice.stopListening : voice.startListening}
          disabled={disabled && !voice.listening}
          aria-pressed={voice.listening}
          aria-label={voice.listening ? 'Terminar e enviar' : 'Falar a pergunta'}
          title={voice.listening ? 'A ouvir. Faça uma pausa para enviar, ou toque aqui para enviar já' : 'Falar a pergunta'}
        >
          {voice.listening ? <MicOff size={16} /> : <Mic size={16} />}
          <span>{voice.listening ? 'A ouvir… (terminar)' : 'Falar'}</span>
        </button>
      )}
      {voice.speechSupported && (
        <button
          type="button"
          className={`voice-btn ${voice.conversationMode ? 'voice-btn--on' : ''}`}
          onClick={voice.toggleConversationMode}
          aria-pressed={voice.conversationMode}
          title={voice.recognitionSupported
            ? 'Conversa por voz: as respostas são lidas em voz alta e o microfone volta a ouvir'
            : 'Ler as respostas em voz alta'}
        >
          {voice.conversationMode ? <Volume2 size={16} /> : <VolumeX size={16} />}
          <span>{voice.recognitionSupported ? 'Conversa por voz' : 'Ler respostas'}</span>
        </button>
      )}
      {voice.speaking && (
        <button type="button" className="voice-btn" onClick={voice.stopSpeaking} title="Parar a leitura">
          <Square size={14} /> <span>Parar leitura</span>
        </button>
      )}
      {voice.voiceError && <span className="voice-error" role="status">{voice.voiceError}</span>}
    </div>
  );
}
