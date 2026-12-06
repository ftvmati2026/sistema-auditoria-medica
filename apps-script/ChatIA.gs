// Chat IA del Sistema de Auditoría Médica — Google Apps Script (gratis).
// La llave se guarda en Configuración del proyecto > Propiedades del script > GEMINI_API_KEY.
// Implementar como Aplicación web: Ejecutar como "Yo", Acceso "Cualquier usuario".

const MODELOS = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];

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

function responder_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return responder_({ ok: true, servicio: 'chat-ia-auditoria' });
}

function doPost(e) {
  try {
    const key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
    if (!key) return responder_({ error: 'Falta configurar GEMINI_API_KEY' });
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const pregunta = String(body.pregunta || '').slice(0, 800).trim();
    if (!pregunta) return responder_({ error: 'Falta la pregunta' });
    const registros = Array.isArray(body.registros) ? body.registros.slice(0, 60) : [];
    const contexto = JSON.stringify({ resumen: body.resumen || null, registros: registros }).slice(0, 24000);
    const payload = JSON.stringify({
      systemInstruction: { parts: [{ text: INSTRUCCIONES }] },
      contents: [{ role: 'user', parts: [{ text: 'Registros del sistema (JSON):\n' + contexto + '\n\nPregunta de la jefa: ' + pregunta }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 2048 }
    });
    let ultimoError = 'Error de la IA';
    for (let i = 0; i < MODELOS.length; i++) {
      const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + MODELOS[i] + ':generateContent', {
        method: 'post', contentType: 'application/json', payload: payload,
        headers: { 'x-goog-api-key': key }, muteHttpExceptions: true
      });
      const code = r.getResponseCode();
      const data = JSON.parse(r.getContentText() || '{}');
      if (code === 200) {
        const partes = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
        return responder_({ respuesta: partes.map(function (p) { return p.text || ''; }).join('').trim() });
      }
      ultimoError = (data.error && data.error.message) || ultimoError;
      if (code !== 503 && code !== 429 && code !== 404) break;
    }
    return responder_({ error: ultimoError });
  } catch (err) {
    return responder_({ error: 'No se pudo procesar la consulta' });
  }
}
