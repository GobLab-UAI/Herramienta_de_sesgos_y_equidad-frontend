declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}

const TOOL_NAME = "herramienta de sesgos";
// La tabla `tool_feedback` exige `email` NOT NULL; usamos este correo genérico
// cuando la persona no deja el suyo (mismo criterio que la EIA).
const ANON_EMAIL = "anonimo@goblab.cl";
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
const GA_MEASUREMENT_ID = import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined;

// Correo de la persona SOLO si marcó la casilla de novedades en la portada.
// Sin consentimiento, el feedback y la encuesta se guardan como anónimos.
let consentedEmail: string | undefined;

// Inicializa Google Analytics 4 desde el código (no desde el HTML), porque
// import.meta.env sí toma las variables de entorno de Vercel en el build,
// a diferencia de la sustitución %VITE_*% en index.html.
export function initGA(): void {
  if (typeof window === "undefined") return;
  if (!GA_MEASUREMENT_ID) return;
  if (window.gtag) return; // ya inicializado

  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
  document.head.appendChild(s);

  window.dataLayer = window.dataLayer || [];
  // gtag.js solo procesa objetos `arguments`: si se empuja un array (rest
  // params), ignora los comandos y no se envía ningún dato a GA4.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  function gtagFn(..._args: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  }
  window.gtag = gtagFn as typeof window.gtag;
  gtagFn("js", new Date());
  gtagFn("config", GA_MEASUREMENT_ID, { send_page_view: true });
}

function gtag(...args: unknown[]) {
  if (typeof window !== "undefined" && typeof window.gtag === "function") {
    window.gtag(...args);
  }
}

export function trackToolStart() {
  gtag("event", "tool_start", {
    tool_name: TOOL_NAME,
  });
}

export function trackStepComplete(stepName: string, stepIndex: number, totalSteps: number) {
  gtag("event", "section_complete", {
    tool_name: TOOL_NAME,
    section_name: stepName,
    section_index: stepIndex,
    progress_pct: Math.round(((stepIndex + 1) / totalSteps) * 100),
  });
}

export function trackToolComplete() {
  gtag("event", "tool_complete", {
    tool_name: TOOL_NAME,
  });
}

export function trackToolExport(format: string = "csv") {
  gtag("event", "tool_export", {
    tool_name: TOOL_NAME,
    format,
  });
}

/**
 * Registra la participación en la tabla `tool_users` de Supabase.
 * `origin` (opcional) combina "de dónde viene · tipo de usuario" — la tabla solo
 * tiene la columna `origin`, así que ambos datos van ahí. Si no hay correo se usa
 * el genérico. Falla en silencio para no bloquear el ingreso a la herramienta.
 */
export async function registerToolUser(email: string, origin?: string) {
  consentedEmail = email || undefined;
  gtag("event", "tool_register", { tool_name: TOOL_NAME });
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return;
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/tool_users`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
        "Prefer": "return=minimal",
      },
      body: JSON.stringify({
        email: email || ANON_EMAIL,
        tool_name: TOOL_NAME,
        ...(origin ? { origin } : {}),
      }),
    });
  } catch {
    // No bloquear el flujo si el registro falla
  }
}

export interface FeedbackPayload {
  type: string;        // "Comentario general" | "Reporte de error"
  message: string;     // texto del comentario
  pantalla?: string;   // pantalla desde donde se envía
}

/**
 * Registra feedback libre del usuario (botón flotante) en Supabase, usando la
 * tabla compartida `tool_feedback`. Distinto de la encuesta de satisfacción:
 * aquí el usuario escribe un comentario o reporta un error en cualquier momento.
 * Falla en silencio para no interrumpir el flujo.
 */
export async function submitFeedback(payload: FeedbackPayload): Promise<boolean> {
  gtag("event", "feedback_submit", {
    tool_name: TOOL_NAME,
    feedback_type: payload.type,
  });
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/tool_feedback`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
        "Prefer": "return=minimal",
      },
      body: JSON.stringify({
        tool: TOOL_NAME,
        feedback_type: payload.type,
        description: payload.message.trim(),
        email: consentedEmail || ANON_EMAIL,
        pantalla: payload.pantalla || "flotante",
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Respuestas de la encuesta común (escala 1 a 7, como EIA y FT). */
export interface SurveyAnswers {
  p2: number; // facilidad de uso
  p3: number; // orientación paso a paso
  p4: number; // facilita la discusión con perfiles no técnicos
  p5: number; // adecuación de métricas y EDA
  p6: number; // claridad del lenguaje
  p7: number; // claridad de conclusiones / métrica recomendada
  p8: "Sí" | "No"; // recomendaría
  p10?: string; // comentario opcional
}

const n7 = (v: number) => (Number.isInteger(v) && v >= 1 && v <= 7 ? v : null);

/**
 * Registra la encuesta en la tabla compartida `tool_survey` (una columna por
 * pregunta, mismo esquema que EIA y FT), para que MSE entre al panel de
 * feedback y a los KPIs. El correo solo se guarda si la persona dio su
 * consentimiento en la portada. Si la inserción falla, cae a `tool_feedback`
 * como texto para no perder la respuesta. Falla en silencio para no bloquear
 * la descarga del PDF.
 */
export async function submitSatisfactionSurvey(a: SurveyAnswers): Promise<boolean> {
  gtag("event", "satisfaction_survey", {
    tool_name: TOOL_NAME,
    facilidad_uso: a.p2,
    recomendaria: a.p8,
  });
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;

  const headers = {
    "Content-Type": "application/json",
    "apikey": SUPABASE_ANON_KEY,
    "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
    "Prefer": "return=minimal",
  };

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/tool_survey`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        tool: TOOL_NAME,
        email: consentedEmail || null,
        progreso: 100,
        p2_facilidad_uso: n7(a.p2),
        p3_orientacion: n7(a.p3),
        p4_participacion: n7(a.p4),
        p5_adecuacion: n7(a.p5),
        p6_lenguaje: n7(a.p6),
        p7_recomendaciones: n7(a.p7),
        p8_recomendaria: a.p8,
        p10_comentario: a.p10?.trim() || null,
      }),
    });
    if (res.status === 201) return true;
  } catch {
    // sigue al respaldo
  }

  const description = [
    "ENCUESTA DE SATISFACCIÓN (escala 1-7)",
    `Facilidad de uso: ${a.p2}`,
    `Orientación: ${a.p3}`,
    `Discusión con perfiles no técnicos: ${a.p4}`,
    `Adecuación de métricas: ${a.p5}`,
    `Lenguaje: ${a.p6}`,
    `Claridad de conclusiones: ${a.p7}`,
    `Recomendaría: ${a.p8}`,
    `Comentario: ${a.p10?.trim() || "-"}`,
  ].join("\n");

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/tool_feedback`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        tool: TOOL_NAME,
        feedback_type: "Comentario general",
        description,
        email: consentedEmail || ANON_EMAIL,
        pantalla: "encuesta",
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
