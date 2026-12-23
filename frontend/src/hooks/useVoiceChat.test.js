import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import useVoiceChat, { textForSpeech, normalizeSpoken, silenceDelay, bestAlternative, SILENCE_MS, SILENCE_INCOMPLETE_MS } from './useVoiceChat';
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
    expect(onFinal).toHaveBeenCalledWith('Qual é o meu horário');
    expect(screen.getByRole('button', { name: /Conversa por voz/ })).toBeInTheDocument();
  });
});

describe('compreensão do que foi dito', () => {
  test('números por extenso passam à forma do sistema', () => {
    expect(normalizeSpoken('resumo da sétima classe')).toBe('Resumo da 7.ª classe');
    expect(normalizeSpoken('notas da décima primeira classe')).toBe('Notas da 11.ª classe');
    expect(normalizeSpoken('set MC classe')).toBe('7.ª classe');
    expect(normalizeSpoken('alunos da sete classe no segundo trimestre')).toBe('Alunos da 7.ª classe no 2.º trimestre');
    expect(normalizeSpoken('faltas da turma sétima a')).toBe('Faltas da turma 7.ª A');
    expect(normalizeSpoken('qual é o meu horário')).toBe('Qual é o meu horário');
    expect(normalizeSpoken('quais são os professores com notas para dançar')).toBe('Quais são os professores com notas por lançar');
  });

  test('frase a meio espera mais tempo de silêncio', () => {
    expect(silenceDelay('quais são as notas da')).toBe(SILENCE_INCOMPLETE_MS);
    expect(silenceDelay('quais são as notas da 7.ª classe')).toBe(SILENCE_MS);
  });

  test('prefere a alternativa com vocabulário da escola', () => {
    const result = [{ transcript: 'resumo das sete macros' }, { transcript: 'resumo da sétima classe' }];
    expect(bestAlternative(result)).toBe('resumo da sétima classe');
  });
});

describe('fim da frase por silêncio', () => {
  afterEach(() => {
    jest.useRealTimers();
    delete window.webkitSpeechRecognition;
    delete window.speechSynthesis;
    delete window.SpeechSynthesisUtterance;
  });

  test('uma pausa curta não envia; o silêncio prolongado envia', () => {
    jest.useFakeTimers();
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
    expect(instance.continuous).toBe(true);

    const final = (t) => Object.assign([{ transcript: t }], { isFinal: true });
    act(() => { instance.onresult({ resultIndex: 0, results: [final('quais são as notas da')] }); });
    act(() => { jest.advanceTimersByTime(SILENCE_MS + 100); });
    expect(onFinal).not.toHaveBeenCalled();

    act(() => { instance.onresult({ resultIndex: 1, results: [final('quais são as notas da'), final('sétima classe')] }); });
    act(() => { jest.advanceTimersByTime(SILENCE_MS - 100); });
    expect(onFinal).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(200); });
    expect(onFinal).toHaveBeenCalledWith('Quais são as notas da 7.ª classe');
  });
});
