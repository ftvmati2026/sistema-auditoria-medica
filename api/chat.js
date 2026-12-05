// Función serverless (Vercel) que conecta el chat del sistema con la IA de Google Gemini (plan gratis).
// La llave GEMINI_API_KEY vive solo en las variables de entorno de Vercel, nunca en el navegador.

const ORIGENES_PERMITIDOS = [
  'https://ftvmati2026.github.io',
];

// Si el modelo principal está saturado, prueba con el siguiente (todos del plan gratis).
const MODELOS = (process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []).concat(['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite']);

const INSTRUCCIONES = `Sos el asistente de Auditoría Médica de la Red de Servicios Avera (sedes: San Juan y Salta = Avera; Mendoza = Protección Emerald).
El equipo llama a cada afiliado, le hace la declaración de salud y registra el resultado: ACEPTADA, CUOTA (aceptada con cuota diferencial, con su motivo en observaciones) o RECHAZADA (con su motivo), además de DEVUELTA o PENDIENTE.
Te escribe la jefa del área. Respondé en español rioplatense, con tono profesional, cálido y claro, como si le contaras el caso en una charla.
Reglas:
- Usá SOLO los registros que te paso. Nunca inventes nombres, diagnósticos, fechas ni números.
- No copies la observación tal cual: explicala con tus palabras en una o dos oraciones (por ejemplo, "Mariano Martínez, de Salta, fue rechazado porque declaró miopía y astigmatismo").
- Si hay varios afiliados con el mismo nombre, nombralos a todos y aclará la sede y el mes de cada uno.
- Si la pregunta es de conteos o tendencias, calculá sobre los registros y el resumen que te paso, y decí sobre qué base calculaste.
- Si no encontrás el dato, decilo con honestidad y sugerí cómo buscarlo (por apellido, sede o mes).
- Respuestas breves: entre 2 y 6 oraciones, salvo que pidan un detalle o listado.`;

function cors(req, res) {
  const origin = req.headers.origin || '';
  const permitido = ORIGENES_PERMITIDOS.includes(origin) || origin.endsWith('.vercel.app');
  if (permitido) res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  return permitido || !origin;
}

module.exports = async function handler(req, res) {
  const permitido = cors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
  if (!permitido) return res.status(403).json({ error: 'Origen no permitido' });
  if (!process.env.GEMINI_API_KEY) return res.status(500).json({ error: 'Falta configurar GEMINI_API_KEY' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const pregunta = String((body && body.pregunta) || '').slice(0, 800).trim();
  const registros = Array.isArray(body && body.registros) ? body.registros.slice(0, 60) : [];
  const resumen = body && body.resumen ? body.resumen : null;
  if (!pregunta) return res.status(400).json({ error: 'Falta la pregunta' });

  const contexto = JSON.stringify({ resumen, registros }).slice(0, 24000);

  try {
    const cuerpo = JSON.stringify({
      systemInstruction: { parts: [{ text: INSTRUCCIONES }] },
      contents: [{ role: 'user', parts: [{ text: `Registros del sistema (JSON):\n${contexto}\n\nPregunta de la jefa: ${pregunta}` }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 2048 },
    });
    let r;
    for (const modelo of MODELOS) {
      r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: cuerpo,
      });
      if (r.ok || (r.status !== 503 && r.status !== 429 && r.status !== 404)) break;
    }
    const data = await r.json();
    if (!r.ok) return res.status(502).json({ error: (data && data.error && data.error.message) || 'Error de la IA' });
    const partes = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const respuesta = partes.map(p => p.text || '').join('');
    return res.status(200).json({ respuesta: respuesta.trim() });
  } catch (e) {
    return res.status(502).json({ error: 'No se pudo conectar con la IA' });
  }
};
