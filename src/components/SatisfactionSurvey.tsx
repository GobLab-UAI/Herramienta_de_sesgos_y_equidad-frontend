import React, { useState } from 'react';
import { MessageSquareHeart, CheckCircle2 } from 'lucide-react';
import { submitSatisfactionSurvey, type SurveyAnswers } from '../lib/analytics';

/**
 * Encuesta de satisfacción con el esquema común de las herramientas
 * (tabla `tool_survey`, escala 1 a 7), igual que la EIA y la FT. Así las
 * respuestas de MSE entran al panel de feedback y a los KPIs del proyecto.
 * No pide correo: solo se asocia si la persona dio su consentimiento en la portada.
 */
type ScaleId = 'p2' | 'p3' | 'p4' | 'p5' | 'p6' | 'p7';

const SCALE_ITEMS: { id: ScaleId; pregunta: string; min: string; max: string }[] = [
  {
    id: 'p2',
    pregunta: 'En general, ¿qué tan fácil le resultó usar la herramienta de medición de sesgos?',
    min: 'Muy difícil',
    max: 'Muy fácil',
  },
  {
    id: 'p3',
    pregunta: '¿En qué medida la herramienta le indicó claramente qué hacer en cada paso (carga de datos, selección de variables, análisis)?',
    min: 'Nunca supe qué hacer',
    max: 'Siempre tuve claro qué hacer',
  },
  {
    id: 'p4',
    pregunta: '¿En qué medida los resultados le permitieron discutir los sesgos del modelo con personas no técnicas de su equipo?',
    min: 'Nada',
    max: 'Totalmente',
  },
  {
    id: 'p5',
    pregunta: '¿Qué tan adecuadas son las métricas y el análisis exploratorio para evaluar la equidad de un modelo en su institución?',
    min: 'Muy inadecuadas',
    max: 'Muy adecuadas',
  },
  {
    id: 'p6',
    pregunta: '¿Qué tan claro y comprensible le resultó el lenguaje de la herramienta?',
    min: 'Muy confuso o técnico',
    max: 'Muy claro',
  },
  {
    id: 'p7',
    pregunta: '¿Qué tan claras le resultaron las conclusiones y la métrica recomendada en el informe?',
    min: 'Muy confusas',
    max: 'Muy claras',
  },
];

const Scale7: React.FC<{ value: number; onChange: (v: number) => void; label: string; min: string; max: string }> = ({
  value, onChange, label, min, max,
}) => (
  <fieldset className="py-3">
    <legend className="text-sm text-gray-800 mb-2">{label}</legend>
    <div className="flex gap-1.5" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5, 6, 7].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          onClick={() => onChange(n)}
          className={`h-9 w-9 rounded-md border text-sm font-medium transition-colors ${
            value === n
              ? 'bg-indigo-600 border-indigo-600 text-white'
              : 'bg-white border-rose-light text-gray-700 hover:border-indigo-400'
          }`}
        >
          {n}
        </button>
      ))}
    </div>
    <div className="flex justify-between text-xs text-ink-60 mt-1 max-w-[19rem]">
      <span>{min}</span>
      <span>{max}</span>
    </div>
  </fieldset>
);

interface SatisfactionSurveyProps {
  /** Se llama tras enviar la encuesta con éxito (p. ej. para descargar el PDF). */
  onSubmitted?: () => void;
  /** Acción para omitir la encuesta (p. ej. solo descargar). Si se define, se muestra el botón. */
  onSkip?: () => void;
  submitLabel?: string;
  skipLabel?: string;
}

export const SatisfactionSurvey: React.FC<SatisfactionSurveyProps> = ({
  onSubmitted,
  onSkip,
  submitLabel = 'Enviar respuesta',
  skipLabel = 'Omitir',
}) => {
  const [scores, setScores] = useState<Record<ScaleId, number>>({ p2: 0, p3: 0, p4: 0, p5: 0, p6: 0, p7: 0 });
  const [recomendaria, setRecomendaria] = useState<'Sí' | 'No' | ''>('');
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);

  const canSend = Object.values(scores).every((v) => v > 0) && recomendaria !== '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    setSending(true);
    const answers: SurveyAnswers = {
      ...scores,
      p8: recomendaria as 'Sí' | 'No',
      p10: comment.trim(),
    };
    await submitSatisfactionSurvey(answers);
    setSending(false);
    setSent(true);
    onSubmitted?.();
  };

  if (sent) {
    return (
      <div className="bg-white rounded-xl shadow-sm border border-rose-light p-6 flex items-center gap-3">
        <CheckCircle2 className="h-6 w-6 text-emerald-600" />
        <p className="text-gray-800 font-medium">¡Gracias por tu retroalimentación! Nos ayuda a mejorar la herramienta.</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl shadow-sm border border-rose-light p-6">
      <div className="flex items-center gap-2 mb-1">
        <MessageSquareHeart className="h-5 w-5 text-indigo-600" />
        <h3 className="text-lg font-semibold text-gray-900">Encuesta de satisfacción</h3>
      </div>
      <p className="text-sm text-gray-600 mb-2">Escala de 1 a 7. Tu opinión nos ayuda a mejorar la herramienta.</p>
      <form onSubmit={handleSubmit}>
        <div className="divide-y divide-gray-100">
          {SCALE_ITEMS.map((it) => (
            <Scale7
              key={it.id}
              label={it.pregunta}
              min={it.min}
              max={it.max}
              value={scores[it.id]}
              onChange={(v) => setScores((s) => ({ ...s, [it.id]: v }))}
            />
          ))}
          <fieldset className="py-3">
            <legend className="text-sm text-gray-800 mb-2">
              ¿Recomendaría esta herramienta a otros equipos de servicios públicos?
            </legend>
            <div className="flex gap-2" role="radiogroup">
              {(['Sí', 'No'] as const).map((op) => (
                <button
                  key={op}
                  type="button"
                  role="radio"
                  aria-checked={recomendaria === op}
                  onClick={() => setRecomendaria(op)}
                  className={`px-5 py-1.5 rounded-md border text-sm font-medium transition-colors ${
                    recomendaria === op
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-white border-rose-light text-gray-700 hover:border-indigo-400'
                  }`}
                >
                  {op}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Comentarios o sugerencias (opcional)"
          rows={3}
          className="mt-3 w-full border border-rose-light rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
        <p className="mt-2 text-[11.5px] text-ink-60 leading-normal">
          Usamos tus respuestas solo para medir la satisfacción y mejorar la herramienta.{' '}
          <a href="/privacidad" target="_blank" rel="noopener noreferrer" className="text-burgundy font-semibold hover:underline">
            Cómo tratamos tus datos
          </a>
        </p>
        <div className="flex items-center justify-between gap-3 mt-4">
          {onSkip ? (
            <button
              type="button"
              onClick={onSkip}
              className="text-sm text-ink-60 hover:text-burgundy underline underline-offset-2"
            >
              {skipLabel}
            </button>
          ) : <span />}
          <button
            type="submit"
            disabled={!canSend || sending}
            className="px-6 py-2 bg-indigo-600 text-white font-semibold rounded-md shadow-sm hover:bg-indigo-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
          >
            {sending ? 'Enviando…' : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
