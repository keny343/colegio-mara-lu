import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import useVoiceChat, { textForSpeech } from './useVoiceChat';
import VoiceControls from '../components/VoiceControls';

describe('texto para ler em voz alta', () => {
  test('tira Markdown e tabelas e mantém datas', () => {
    const md = '**Neste momento** (até 22/12/2026):\n- 4 de 4 disciplinas\n| A | B |\n|---|---|\n| 1 | 2 |\n[Portal](/portal)';
    expect(textForSpeech(md)).toBe('Neste momento (até 22/12/2026):. 4 de 4 disciplinas. Portal'.replace(':.', ':'));
  });

  test('textos longos são cortados com aviso', () => {
    const long = Array.from({ length: 80 }, (_, i) => `Frase número ${i} com algum texto.`).join(' ');
    const out = textForSpeech(long);
    expect(out.length).toBeLessThan(760);
    expect(out).toMatch(/Os restantes detalhes estão no ecrã\.$/);
  });
});

function Harness({ onFinal }) {
  const voice = useVoiceChat({ onFinal, onInterim: () => {} });
  return <VoiceControls voice={voice} />;
}

describe('controlos de voz', () => {
  afterEach(() => {
    delete window.webkitSpeechRecognition;
    delete window.speechSynthesis;
    delete window.SpeechSynthesisUtterance;
  });

  test('sem suporte do navegador, não mostra nada', () => {
    const { container } = render(<Harness onFinal={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  test('a frase reconhecida é enviada no fim', () => {
    let instance;
    window.webkitSpeechRecognition = function Rec() {
      instance = this;
      this.start = jest.fn();
      this.stop = jest.fn(() => this.onend && this.onend());
      this.abort = jest.fn();
    };
    window.speechSynthesis = { cancel: jest.fn(), speak: jest.fn(), getVoices: () => [] };
    window.SpeechSynthesisUtterance = function U(t) { this.text = t; };
    const onFinal = jest.fn();
    render(<Harness onFinal={onFinal} />);

    fireEvent.click(screen.getByRole('button', { name: 'Falar a pergunta' }));
    expect(instance.start).toHaveBeenCalled();
    act(() => {
      instance.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'qual é o meu horário' }], { isFinal: true })] });
      instance.onend();
    });
    expect(onFinal).toHaveBeenCalledWith('qual é o meu horário');
    expect(screen.getByRole('button', { name: /Conversa por voz/ })).toBeInTheDocument();
  });
});
