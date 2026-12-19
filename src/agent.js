// Bucle de agente con herramientas para dos familias de motores:
//  - Anthropic (API de mensajes con tool use)
//  - Compatibles con OpenAI (OpenAI, LM Studio, Ollama, vLLM, servidores locales): function calling
//    y, para modelos locales sin soporte de herramientas, un protocolo por JSON en texto.

const MAX_RESULT = 12000;
const clip = (s) => (s.length > MAX_RESULT ? s.slice(0, MAX_RESULT) + `\n…[recortado: ${s.length - MAX_RESULT} caracteres más]` : s);

export async function runAgent({ cfg, system, task, tools, onEvent = () => { }, maxSteps = 20, signal = {} }) {
  const byName = Object.fromEntries(tools.map(t => [t.name, t]));
  async function exec(name, args) {
    const t = byName[name];
    if (!t) return { error: `Herramienta desconocida: ${name}` };
    onEvent({ type: 'tool', name, args });
    try { const r = await t.run(args || {}); onEvent({ type: 'result', name, result: r }); return r; }
    catch (e) { onEvent({ type: 'error', name, message: e.message }); return { error: e.message }; }
  }
  if (cfg.kind === 'anthropic') return anthropicLoop();
  if (cfg.noTools) return jsonLoop();
  return openaiLoop();

  async function anthropicLoop() {
    const messages = [{ role: 'user', content: task }];
    const spec = tools.map(t => ({ name: t.name, description: t.description, input_schema: t.schema }));
    for (let step = 0; step < maxSteps && !signal.stop; step++) {
      const res = await window.api.ai.call(cfg, { max_tokens: 4096, system, messages, tools: spec });
      const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
      if (text) onEvent({ type: 'text', text });
      messages.push({ role: 'assistant', content: res.content });
      const uses = (res.content || []).filter(b => b.type === 'tool_use');
      if (res.stop_reason !== 'tool_use' || !uses.length) return text;
      const results = [];
      for (const u of uses) { const r = await exec(u.name, u.input); results.push({ type: 'tool_result', tool_use_id: u.id, content: clip(JSON.stringify(r)) }); }
      messages.push({ role: 'user', content: results });
    }
    return '(Se alcanzó el número máximo de pasos.)';
  }

  async function openaiLoop() {
    const messages = [{ role: 'system', content: system }, { role: 'user', content: task }];
    const spec = tools.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
    for (let step = 0; step < maxSteps && !signal.stop; step++) {
      let res;
      try { res = await window.api.ai.call(cfg, { messages, tools: spec, tool_choice: 'auto', temperature: 0.2 }); }
      catch (e) {
        if (step === 0 && /tool|function/i.test(e.message)) { onEvent({ type: 'text', text: 'El modelo no admite herramientas nativas; se usa el protocolo JSON.' }); return jsonLoop(); }
        throw e;
      }
      const msg = res.choices && res.choices[0] && res.choices[0].message; if (!msg) throw new Error('Respuesta vacía del motor.');
      if (msg.content) onEvent({ type: 'text', text: msg.content });
      messages.push({ role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls });
      if (!msg.tool_calls || !msg.tool_calls.length) return msg.content || '';
      for (const c of msg.tool_calls) {
        let args = {}; try { args = JSON.parse(c.function.arguments || '{}'); } catch { args = {}; }
        const r = await exec(c.function.name, args);
        messages.push({ role: 'tool', tool_call_id: c.id, content: clip(JSON.stringify(r)) });
      }
    }
    return '(Se alcanzó el número máximo de pasos.)';
  }

  async function jsonLoop() {
    const catalog = tools.map(t => `- ${t.name}: ${t.description}\n  argumentos: ${JSON.stringify(t.schema.properties || {})}`).join('\n');
    const sys = `${system}\n\nPuedes usar estas herramientas:\n${catalog}\n\nResponde SIEMPRE con un único bloque JSON y nada más:\n{"herramienta": "<nombre>", "argumentos": {...}}  para usar una herramienta, o\n{"final": "<informe en markdown>"}  cuando termines.`;
    const messages = [{ role: 'system', content: sys }, { role: 'user', content: task }];
    for (let step = 0; step < maxSteps && !signal.stop; step++) {
      const res = await window.api.ai.call(cfg, { messages, temperature: 0.2 });
      const txt = (res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content) || '';
      messages.push({ role: 'assistant', content: txt });
      const m = txt.match(/\{[\s\S]*\}/);
      let obj = null; try { obj = m ? JSON.parse(m[0]) : null; } catch { obj = null; }
      if (!obj) { onEvent({ type: 'text', text: txt }); return txt; }
      if (obj.final !== undefined) { onEvent({ type: 'text', text: obj.final }); return obj.final; }
      const r = await exec(obj.herramienta, obj.argumentos);
      messages.push({ role: 'user', content: 'Resultado de ' + obj.herramienta + ':\n' + clip(JSON.stringify(r)) });
    }
    return '(Se alcanzó el número máximo de pasos.)';
  }
}

// Llamada simple sin herramientas que devuelve JSON (para extraer resultados de una página web)
export async function askJSON(cfg, system, user) {
  if (cfg.kind === 'anthropic') {
    const r = await window.api.ai.call(cfg, { max_tokens: 2048, system, messages: [{ role: 'user', content: user }] });
    return parseJSON((r.content || []).map(b => b.text || '').join(''));
  }
  const r = await window.api.ai.call(cfg, { messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0 });
  return parseJSON(r.choices[0].message.content || '');
}
function parseJSON(t) { const m = t.match(/[\[{][\s\S]*[\]}]/); if (!m) throw new Error('El motor no devolvió JSON.'); return JSON.parse(m[0]); }
