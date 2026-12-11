/* App da Dai — conversa que lê extratos e lança na Planilha Viva.
   Nada sai do celular a não ser para a planilha da própria Dai (Apps Script com senha). */
{
  const L = window.Leitores;
  const $ = (s) => document.querySelector(s);
  const chat = $('#chat'), entrada = $('#texto'), arquivo = $('#arquivo');
  const brl = (v) => 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dm = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '';
  const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  const mesDe = (iso) => MESES[+iso.slice(5, 7) - 1] + ' ' + iso.slice(2, 4);
  const guarda = {
    get(k, d) { try { const v = localStorage.getItem('dai.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('dai.' + k, JSON.stringify(v)); } catch (e) { /* sem espaço: segue */ } }
  };

  /* ---------- configuração: o link que a Tamara manda traz #u=...&t=...
     (depois do #, a senha nunca sai do celular: o site não recebe essa parte) ---------- */
  // O link fica no endereço de propósito: no iPhone, o app da tela de início não enxerga
  // o que o Safari guardou, então ele precisa trazer o link junto.
  // Aceita o link (#u=...&t=...) mesmo se o WhatsApp mexer nele (&amp;, %3A...).
  function ligar(texto) {
    const s = decodeURIComponent(String(texto).replace(/&amp;/g, '&'));
    if (/[#?&]u=demo\b/.test(s)) { guarda.set('url', 'demo'); guarda.set('token', 'x'); return true; }
    const t = s.match(/t=([0-9a-f]{20})(?![0-9a-f])/i);
    if (!t) return false;
    const u = s.match(/u=(https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec)/);
    if (!u) return false;
    guarda.set('url', u[1]); guarda.set('token', t[1].toLowerCase());
    return true;
  }
  ligar(location.hash || location.search);
  const cfg = () => ({ url: guarda.get('url', ''), token: guarda.get('token', '') });

  /* ---------- servidor (Apps Script). "demo" = teste sem planilha ---------- */
  async function api(acao, dados) {
    const { url, token } = cfg();
    if (!url) throw new Error('Falta ligar o app: cole aqui embaixo o link que a Tamara mandou.');
    if (url === 'demo') return Demo[acao](dados);
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(Object.assign({ acao, token }, dados)) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.erro || 'A planilha não respondeu.');
    return j;
  }

  /* ---------- balões ---------- */
  const rolar = () => requestAnimationFrame(() => chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' }));
  function balao(quem, html) {
    const b = document.createElement('div');
    b.className = 'b ' + quem;
    b.innerHTML = html;
    chat.appendChild(b); rolar();
    return b;
  }
  const app = (html) => balao('ap', html);
  const eu = (txt) => { const b = balao('me', ''); b.textContent = txt; return b; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // pergunta com botões; devolve a escolha (ou o texto que ela digitar, se "livre")
  let esperando = null;
  function perguntar(html, opcoes, livre) {
    return new Promise((ok) => {
      const b = app(html);
      const box = document.createElement('div');
      box.className = 'chips';
      opcoes.forEach((o) => {
        const bt = document.createElement('button');
        bt.type = 'button'; bt.className = 'chip' + (o.forte ? ' forte' : '');
        bt.textContent = o.t;
        bt.onclick = () => fecha(o.v !== undefined ? o.v : o.t, o.t);
        box.appendChild(bt);
      });
      b.appendChild(box); rolar();
      function fecha(v, t) {
        box.querySelectorAll('button').forEach((x) => { x.disabled = true; if (x.textContent === t) x.classList.add('sel'); });
        esperando = null;
        if (t) eu(t);
        ok(v);
      }
      esperando = livre ? (txt) => fecha({ texto: txt }, txt) : null;
    });
  }
  const escrever = (html) => new Promise((ok) => { app(html); entrada.focus(); esperando = (t) => { esperando = null; eu(t); ok(t); }; });

  /* ---------- envio do campo de texto ---------- */
  $('#form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = entrada.value.trim();
    if (!t) return;
    entrada.value = '';
    if (esperando) return esperando(t);
    if (!cfg().url || /[#?&][ut]=/.test(t)) {
      if (ligar(t)) {
        app('Testando a ligação…');
        api('pendentes', {}).then(() => { app('<span class="ok">✓ Pronto, liguei na planilha!</span> Agora mande o extrato pelo <b>+</b>.'); contarPendentes(); })
          .catch((e) => { guarda.set('url', ''); app('Não ligou: ' + esc(e.message) + '<br>Confira se colou o link inteiro.'); });
      } else app('Não achei a senha no que você colou. Cole aqui o <b>link inteiro</b> que a Tamara mandou e toque em enviar.');
      return;
    }
    if (ocupado) { app('Calma, ainda estou terminando o anterior.'); return; }
    eu(t); fraseLivre(t);
  });
  $('#anexo').addEventListener('click', () => arquivo.click());
  arquivo.addEventListener('change', () => {
    const f = arquivo.files[0]; arquivo.value = '';
    if (!f) return;
    if (esperandoArquivo) { const cb = esperandoArquivo; esperandoArquivo = null; cb(f); return; }
    if (ocupado) { app('Calma, ainda estou terminando o anterior.'); return; }
    eu('📎 ' + f.name); lerArquivo(f);
  });
  let esperandoArquivo = null, ocupado = false;

  /* ---------- carregar bibliotecas só quando precisar ---------- */
  const carregados = {};
  function script(src) {
    if (!carregados[src]) carregados[src] = new Promise((ok, erro) => {
      const s = document.createElement('script'); s.src = src; s.onload = ok;
      s.onerror = () => erro(new Error('Sem internet para carregar o leitor. Tente de novo.'));
      document.head.appendChild(s);
    });
    return carregados[src];
  }
  async function textoDoPDF(f) {
    await script('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
    const linhas = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const c = await (await pdf.getPage(p)).getTextContent();
      const porY = new Map();                         // junta pedaços da mesma linha
      c.items.forEach((it) => {
        const y = Math.round(it.transform[5] / 3) * 3;
        if (!porY.has(y)) porY.set(y, []);
        porY.get(y).push({ x: it.transform[4], s: it.str });
      });
      [...porY.keys()].sort((a, b) => b - a).forEach((y) => linhas.push(porY.get(y).sort((a, b) => a.x - b.x).map((i) => i.s).join(' ')));
    }
    return linhas.join('\n');
  }
  async function textoDaFoto(f, aviso) {
    await script('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js');
    const r = await Tesseract.recognize(f, 'por', { logger: (m) => { if (m.status === 'recognizing text' && aviso) aviso.textContent = 'Lendo a foto… ' + Math.round(m.progress * 100) + '%'; } });
    return r.data.text;
  }

  /* ---------- fluxo principal ---------- */
  async function lerArquivo(f) {
    ocupado = true;
    const aviso = app('Lendo…');
    try {
      const ehPDF = /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
      const texto = ehPDF ? await textoDoPDF(f) : await textoDaFoto(f, aviso);
      if (L.ehFatura(texto)) { aviso.remove(); await lerFaturaCartao(texto, ehPDF); return; }
      const r = L.lerExtrato(texto);
      aviso.remove();
      if (!r.itens.length) { app('Não achei lançamentos nesse arquivo. Tente uma foto mais de perto, ou escreva o gasto.'); return; }
      await conferirSoma(r, ehPDF ? 'PDF' : 'foto');
      await classificarELancar(r.itens.map((i, k) => Object.assign(i, { origem: f.name, n: k })));
    } catch (e) { aviso.remove(); app('Ops: ' + esc(e.message)); }
    finally { ocupado = false; }
  }

  /* ---------- FATURA DO CARTÃO: vai na tabela do cartão da aba do mês do vencimento ---------- */
  const CATS_CARTAO = ['Mercado', 'Gasolina', 'Restaurante', 'Assinaturas', 'Saúde', 'Veículo', 'Casa', 'Roupas e beleza',
    'Ateliê – materiais', 'Educação', 'Presentes', 'Viagem – hotel', 'Viagem – aéreo', 'Outros'];
  async function lerFaturaCartao(texto, ehPDF) {
    const f = L.lerFatura(texto);
    if (!f.itens.length) { app('Parece a fatura do cartão, mas não achei as compras.' + (ehPDF ? '' : ' Mande o <b>PDF</b> da fatura, que eu leio melhor.')); return; }
    const mes = mesDe(f.venc);
    app(`💳 É a <b>fatura do cartão</b> que vence ${dm(f.venc)}. Vai na tabela do cartão da aba <b>${mes}</b>.<br>Achei <b>${f.itens.length} compras</b>, total ${brl(f.soma)}.` +
      (f.confere === true ? '<br><span class="ok">✓ Bate com o total da fatura.</span>'
        : f.confere === false ? `<br><span class="erro">A fatura diz ${brl(f.total)}. Diferença de ${brl(f.total - f.soma)}: confira depois.</span>` : ''));
    const aviso = app('Abrindo a planilha…');
    let cx;
    try { cx = await api('cartaoContexto', { mes }); } finally { aviso.remove(); }
    if (cx.falta) { app(`A aba ${mes} ainda não existe na planilha. Fale com a Tamara.`); return; }
    const k = (d, v) => L.chave(d) + '|' + Number(v).toFixed(2);
    const ja = new Set(cx.linhas.map((x) => k(x.desc, x.valor)));
    const novos = f.itens.filter((i) => !ja.has(k(i.desc, i.valor)));
    if (f.itens.length > novos.length) app(`${f.itens.length - novos.length} já estavam na tabela do cartão. Não vou repetir.`);
    if (!novos.length) { app('<span class="ok">✓ Essa fatura já está toda na planilha.</span>'); return; }
    const regras = {}; (cx.regras || []).forEach((g) => { if (g.tipo === 'cartao') regras[g.padrao] = g.categoria; });
    const antigas = {}; cx.linhas.forEach((x) => { if (x.cat && x.cat !== 'A revisar') antigas[L.chave(x.desc)] = x.cat; });
    const nestaVez = {};
    const itens = [];
    for (const i of novos) {
      // nomes genéricos (Mercado Pago, PagSeguro…) podem ser qualquer coisa: pergunta sempre
      const generico = /^(mp\s*\*\s*mp|mercado ?pago|pagseguro|pag\*|picpay|paypal|ebanx|pagarme|stone|sumup|ton\b|ifood\*?$)/i.test(i.desc.trim());
      const ch = generico ? '' : L.chave(i.desc), palp = L.palpiteCartao(i.desc);
      let cat = (ch && (antigas[ch] || regras['cartao:' + ch] || nestaVez[ch])) || (palp && palp.cat);
      if (!cat) {
        cat = await perguntar(`💳 ${dm(i.data)} · ${esc(i.desc)} · <b>${brl(i.valor)}</b>${i.parc ? ' (parcela ' + i.parc + ')' : ''}<br><b>Que gasto foi?</b>`,
          CATS_CARTAO.map((c) => ({ t: c })).concat([{ t: 'Não sei agora', v: 'A revisar' }]));
        if (cat !== 'A revisar' && ch.length >= 4) { nestaVez[ch] = cat; api('salvarRegra', { regra: { padrao: 'cartao:' + ch, tipo: 'cartao', categoria: cat } }).then(() => {}, () => {}); }
      }
      const tipo = i.parc ? 'Parcelado' : cat === 'Assinaturas' ? 'Fixo' : 'Variável';
      itens.push({ id: ['cartao', mes, i.data, i.valor.toFixed(2), ch || L.chave(i.desc), i.parc || ''].join('|'), data: i.data, desc: i.desc, cat, tipo, parc: i.parc || '', faltam: i.parc ? i.faltam : '', valor: i.valor });
    }
    const porCat = {};
    itens.forEach((x) => { porCat[x.cat] = (porCat[x.cat] || 0) + x.valor; });
    const resumo = Object.keys(porCat).sort((a, b) => porCat[b] - porCat[a]).map((c) => `<div class="lin"><span>${esc(c)}</span><b>${brl(porCat[c])}</b></div>`).join('');
    const ok = await perguntar(`Vou lançar <b>${itens.length} compras</b> no cartão de ${mes}:${resumo}`, [{ t: 'Lançar na planilha', v: 's' }, { t: 'Cancelar', v: 'n' }]);
    if (ok !== 's') { app('Tudo bem, não lancei nada.'); return; }
    const av = app('Lançando…');
    try {
      const res = await api('lancarCartao', { mes, itens });
      av.remove();
      app(`<span class="ok">✓ ${res.lancados} compras na tabela do cartão de ${mes}.</span>` + (res.pulados ? `<br>${res.pulados} já estavam lá.` : '') +
        (res.revisar ? `<br>${res.revisar} ficaram como "A revisar": dá para arrumar depois na planilha.` : '') + (res.erro ? '<br><span class="erro">' + esc(res.erro) + '</span>' : ''));
    } catch (e) { av.remove(); app('Ops: ' + esc(e.message) + '<br>Nada foi perdido. Tente de novo.'); }
  }

  async function conferirSoma(r, tipo) {
    let c = L.conferir(r);
    const datas = r.itens.map((i) => i.data).sort(), periodo = dm(datas[0]) + ' a ' + dm(datas[datas.length - 1]);
    app(`Achei <b>${r.itens.length} lançamentos</b> (${periodo}).<br>Entrou ${brl(c.entradas)} · saiu ${brl(c.saidas)}.`);
    // sinal que não deu para saber: pergunta antes de conferir
    for (const i of r.itens.filter((x) => !x.sinal)) {
      i.sinal = await perguntar(`${dm(i.data)} · ${esc(i.desc)} · <b>${brl(i.valor)}</b><br>Esse dinheiro entrou ou saiu?`, [{ t: 'Entrou', v: 1 }, { t: 'Saiu', v: -1 }]);
    }
    c = L.conferir(r);
    if (c.confere === true) { app(`<span class="ok">✓ A soma confere com o saldo do extrato: ${brl(c.fim)}</span>`); return; }
    if (c.confere === false) {
      app(`<span class="erro">A soma não bateu. Faltam ${brl(Math.abs(c.diferenca))}.</span><br>Pode ter um lançamento que a ${tipo} não mostrou, ou um número lido errado. Confira a lista:`);
    } else {
      app('Não achei o saldo no extrato para conferir. Confira os valores com a ' + tipo + ':');
    }
    await revisarLista(r);
  }

  // lista editável: ela corrige valor, apaga linha que não existe, ou confirma
  function revisarLista(r) {
    return new Promise((ok) => {
      const b = app('');
      const linhas = r.itens.map((i, k) => `<div class="lin"><span>${dm(i.data)} ${esc(i.desc)}</span>
        <input inputmode="decimal" data-k="${k}" value="${i.valor.toFixed(2).replace('.', ',')}" aria-label="valor">
        <button type="button" class="x" data-k="${k}" aria-label="apagar">✕</button></div>`).join('');
      b.innerHTML = `<div class="lista">${linhas}</div><div class="chips"><button type="button" class="chip forte">Os valores estão certos</button></div>`;
      b.querySelectorAll('.x').forEach((x) => x.onclick = () => { r.itens[x.dataset.k].apagado = true; x.parentElement.classList.add('apagada'); });
      b.querySelector('.forte').onclick = () => {
        b.querySelectorAll('input').forEach((inp) => { const v = Number(inp.value.replace(/\./g, '').replace(',', '.')); if (v > 0) r.itens[inp.dataset.k].valor = v; });
        r.itens = r.itens.filter((i) => !i.apagado);
        b.querySelectorAll('input,button').forEach((x) => x.disabled = true);
        eu('Os valores estão certos');
        const c = L.conferir(r);
        if (c.confere === true) app(`<span class="ok">✓ Agora a soma confere: ${brl(c.fim)}</span>`);
        ok();
      };
      rolar();
    });
  }

  /* ---------- classificação ---------- */
  let ctx = null;
  async function contexto(itens) {
    const meses = [...new Set(itens.map((i) => mesDe(i.data)))];
    ctx = await api('contexto', { meses });
    const faltam = meses.filter((m) => ctx.meses[m] && ctx.meses[m].falta);
    if (faltam.length) app('A planilha ainda não tem a aba ' + faltam.join(', ') + '. Esses lançamentos vão ficar de fora. Fale com a Tamara.');
    return ctx;
  }

  // já está na planilha? mesma data (ou data em que entra) e mesmo valor
  function jaLancado(i) {
    const m = ctx.meses[mesDe(i.data)];
    if (!m || m.falta) return true;
    const id = idDe(i);
    if (ctx.log.includes(id)) return true;
    return m.existentes.some((e) => Math.abs(e.valor - i.valor) < 0.005 && (e.data === i.data || e.entra === i.data) && (i.sinal > 0) === (e.onde === 'entrada'));
  }
  const idDe = (i) => [i.data, i.sinal > 0 ? 'E' : 'S', i.valor.toFixed(2), L.chave(i.desc)].join('|');

  async function classificarELancar(itens) {
    const aviso = app('Abrindo a planilha…');
    try { await contexto(itens); } catch (e) { aviso.remove(); app('Ops: ' + esc(e.message)); return; }
    aviso.remove();
    let novos = itens.filter((i) => !jaLancado(i));
    const pulados = itens.length - novos.length;
    if (pulados) app(`${pulados} já estavam na planilha. Não vou lançar de novo.`);
    const guardados = novos.filter((i) => (ctx.pend || []).includes(idDe(i)));
    if (guardados.length) { app(`${guardados.length} já estão em <b>Falta classificar</b>.`); novos = novos.filter((i) => !guardados.includes(i)); }
    if (!novos.length) { app('Nada novo para lançar. Tudo em dia ✓'); return; }

    const prontos = [];
    let sabidos = 0;
    for (const i of novos) {
      const regra = ctx.regras.find((g) => g.padrao && g.padrao === L.chave(i.desc));
      if (regra) {
        sabidos++;
        const rows = deRegra(i, regra);
        if (regra.tipo === 'entrada' && ATEND.includes(regra.categoria)) {
          app(`${dm(i.data)} · entrou ${brl(i.valor)} · ${esc(i.desc)} → ${esc(regra.categoria)}`);
          comQuem(rows, await quemFez(i, regra.categoria));
        }
        prontos.push(...rows); continue;
      }
      prontos.push(...await perguntarItem(i));
    }
    if (sabidos) app(`${sabidos} eu já sabia o que era (aprendi antes).`);
    await confirmar(prontos.filter(Boolean));
  }

  function deRegra(i, g) {
    if (g.tipo === 'ignorar') return [];
    if (g.tipo === 'gasto') return [gasto(i, g.lado, g.categoria, g.descricao)];
    if (g.tipo === 'entrada') return entradas(i, g.categoria);
    return [];
  }

  const gasto = (i, lado, categoria, nome) => ({ tipo: 'gasto', id: idDe(i), data: i.data, valor: i.valor, lado, categoria,
    desc: nome ? nome + (nome.toLowerCase() === i.desc.toLowerCase() ? '' : ' (' + i.desc + ')') : i.desc, pagouCom: i.forma || 'Pix' });

  // R$ 499 = parcela do curso (399) + curso online (100): vira duas linhas
  function entradas(i, servico) {
    const base = { tipo: 'entrada', data: i.data, entra: i.data, cliente: nomeCliente(i.desc), quemFez: 'Dai', forma: i.forma === 'Dinheiro' ? 'Dinheiro' : 'Pix', obs: i.desc };
    if (servico === 'Curso + online') return [
      Object.assign({}, base, { id: idDe(i) + '#1', servico: 'Curso em grupo', valor: Math.round((i.valor - 100) * 100) / 100 }),
      Object.assign({}, base, { id: idDe(i) + '#2', servico: 'Curso online', valor: 100 })];
    return [Object.assign({}, base, { id: idDe(i), servico, valor: i.valor })];
  }
  const nomeCliente = (d) => d.replace(/pix|recebido|transfer[eê]ncia|ted|doc|de\b|\d+[/\-]\d+/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()).slice(0, 40);

  async function perguntarItem(i) {
    const cab = `${dm(i.data)} · ${i.sinal > 0 ? 'entrou' : 'saiu'} <b>${brl(i.valor)}</b><br>${esc(i.desc)}<br><b>O que foi?</b>`;
    if (i.sinal > 0) return perguntarEntrada(i, cab);
    return perguntarSaida(i, cab);
  }

  // atendimento (maquiagem, penteado): SEMPRE pergunta quem fez; se foi outra pessoa, quem e quanto ela recebeu
  const ATEND = ['Maquiagem', 'Penteado', 'Maquiagem + penteado'];
  async function quemFez(i, servico) {
    if (!ATEND.includes(servico)) return {};
    const r = await perguntar(`${esc(servico)} · ${brl(i.valor)}<br><b>Quem fez: a Dai ou outra pessoa?</b>`, [{ t: 'Dai' }, { t: 'Outra pessoa', v: 'outra' }]);
    if (r === 'Dai') return { quemFez: 'Dai' };
    const nome = await escrever('Quem fez?');
    let custo = NaN;
    for (let k = 0; k < 2 && !(custo >= 0); k++) {
      const t = await escrever(k ? 'Não entendi. Escreva só o valor (ex.: 180):' : `Quanto você pagou para ${esc(nome)}? (ex.: 180)`);
      custo = Number(String(t).replace(/[^\d,.]/g, '').replace(/\.(?=\d{3})/g, '').replace(',', '.'));
    }
    return { quemFez: 'Outra profissional', profissional: nome, custo: custo >= 0 ? custo : '' };
  }
  const comQuem = (rows, q) => rows.map((e) => Object.assign(e, q));

  async function perguntarEntrada(i, cab) {
    // entrada é sempre do ateliê (renda da Dai): primeiro curso ou atendimento, depois o detalhe
    const op = [{ t: 'Curso', v: 'g:curso' }, { t: 'Atendimento', v: 'g:atend' }, { t: 'Outra coisa', v: 'g:outra' },
      { t: 'Escrever', v: 'escrever' }, { t: 'Deixar para depois', v: 'depois' }, { t: 'Ignorar', v: 'ignorar' }];
    const r = await perguntar(cab, op, true);
    let v = typeof r === 'object' ? 'texto:' + r.texto : r;
    const SUB = {
      'g:curso': ['Que curso?', [{ t: 'Curso em grupo (parcela)', v: 'Curso em grupo' }, { t: 'Curso online' }, { t: 'Curso + online', v: 'Curso + online' }, { t: 'Curso individual' }]],
      'g:atend': ['Que atendimento?', [{ t: 'Maquiagem' }, { t: 'Penteado' }, { t: 'Maquiagem + penteado' }]],
      'g:outra': ['O que foi?', [{ t: 'Venda de produto' }, { t: 'Vendas da maquininha', v: 'maquininha' }, { t: 'Transferência minha', v: 'ignorar' }]]
    };
    if (SUB[v]) v = await perguntar(SUB[v][0], SUB[v][1]);
    if (v === 'depois') return depois(i);
    if (v === 'ignorar') { if (!i.revisao) aprender(i, { tipo: 'ignorar' }); return []; }
    if (v === 'maquininha') { app('Certo. As vendas da maquininha entram pela lista de vendas. Não lancei esse depósito para não contar duas vezes.'); return []; }
    if (v === 'escrever' || v.startsWith('texto:')) {
      const t = v.startsWith('texto:') ? v.slice(6) : await escrever('Escreva o que foi (ex.: "maquiagem da noiva Ana"):');
      const s = /online/i.test(t) ? 'Curso online' : /curso/i.test(t) ? 'Curso em grupo' : /penteado/i.test(t) && /maqui/i.test(t) ? 'Maquiagem + penteado' : /penteado/i.test(t) ? 'Penteado' : /maqui/i.test(t) ? 'Maquiagem' : /venda|produto/i.test(t) ? 'Venda de produto' : 'Outro';
      return comQuem(entradas(i, s).map((e) => Object.assign(e, { obs: t + ' · ' + i.desc })), await quemFez(i, s));
    }
    if (!i.revisao) aprender(i, { tipo: 'entrada', categoria: v });
    return comQuem(entradas(i, v), await quemFez(i, v));
  }

  // pagamento da fatura do cartão: pergunta e só marca na planilha depois que a Dai confirmar
  const PARECE_FATURA = /(fatura|pagto\.?\s*cart|pagamento\s*(de\s*)?cart|bradescard|cart[aã]o\s*de\s*cr[eé]dito)/i;
  async function perguntarFatura(i) {
    const mes = mesDe(i.data), m = ctx.meses[mes], c = m && m.cartao;
    if (!c) { app(`Não achei a fatura do cartão na aba ${mes}.`); return null; }
    if (c.status === 'Paga total') { app(`A fatura do cartão de ${mes} já está marcada como paga.`); return null; }
    const falta = Math.round((c.total - c.pago) * 100) / 100, quita = i.valor >= falta - 0.01;
    const r = await perguntar(`💳 Isso parece o pagamento da <b>fatura do cartão</b> de ${mes}.<br>Fatura: ${brl(c.total)}` +
      (c.pago ? ` (já pago ${brl(c.pago)})` : '') + ` · você pagou ${brl(i.valor)}.<br><b>Marco a fatura como ${quita ? 'paga' : 'paga em parte'}?</b>`,
      [{ t: 'Sim, marcar', v: 's' }, { t: 'Não é a fatura', v: 'n' }]);
    if (r !== 's') return null;
    return [{ tipo: 'fatura', id: idDe(i), data: i.data, valor: i.valor, mes, desc: `Fatura do cartão ${mes} · ${quita ? 'paga' : 'paga em parte'}` }];
  }

  async function perguntarSaida(i, cab) {
    if (!i.revisao && !i.frase && PARECE_FATURA.test(i.desc)) { const x = await perguntarFatura(i); if (x) return x; }
    const r = await perguntar(cab, [{ t: 'Casa', v: 'casa' }, { t: 'Ateliê', v: 'atelie' }].concat(i.revisao ? [] : [{ t: 'Conta fixa paga', v: 'conta' }, { t: 'Fatura do cartão', v: 'fatura' }],
      [{ t: 'Escrever', v: 'escrever' }, { t: 'Mandar comprovante', v: 'comprovante' }, { t: 'Deixar para depois', v: 'depois' }, { t: 'Ignorar', v: 'ignorar' }]), true);
    let lado = r, nome = '', categoria = '';
    if (r === 'depois') return depois(i);
    if (r === 'ignorar') { if (!i.revisao) aprender(i, { tipo: 'ignorar' }); return []; }
    if (r === 'conta') return perguntarConta(i);
    if (r === 'fatura') { const x = await perguntarFatura(i); return x || perguntarSaida(i, cab); }
    if (r === 'comprovante' || typeof r === 'object' || r === 'escrever') {
      let t = '';
      if (r === 'comprovante') t = await lerComprovante();
      else t = typeof r === 'object' ? r.texto : await escrever('Escreva o que foi (ex.: "mercado da casa", "gasolina do ateliê"):');
      const f = L.lerFrase('gastei 1 ' + t) || {};
      nome = t.length < 60 ? t.charAt(0).toUpperCase() + t.slice(1) : '';
      lado = f.lado || ''; categoria = f.categoria || '';
      if (!lado) lado = await perguntar('É da casa ou do ateliê?', [{ t: 'Casa', v: 'casa' }, { t: 'Ateliê', v: 'atelie' }]);
    }
    if (!categoria) {
      const cats = lado === 'atelie' ? ctx.catAtel : ctx.catCasa;
      categoria = await perguntar('Que tipo de gasto ' + (lado === 'atelie' ? 'do ateliê' : 'da casa') + '?', cats.map((c) => ({ t: c })));
    }
    if (!i.revisao) aprender(i, { tipo: 'gasto', lado, categoria, descricao: nome });
    return [gasto(i, lado, categoria, nome)];
  }

  async function perguntarConta(i) {
    const m = ctx.meses[mesDe(i.data)];
    const abertas = m.contas.filter((c) => !c.pago);
    if (!abertas.length) { app('Não tem conta fixa em aberto em ' + mesDe(i.data) + '.'); return perguntarSaida(i, 'Então o que foi?'); }
    abertas.sort((a, b) => Math.abs(a.valor - i.valor) - Math.abs(b.valor - i.valor));   // a de valor mais parecido primeiro
    const r = await perguntar('Qual conta?', abertas.slice(0, 10).map((c, k) => ({ t: `${c.desc} · ${brl(c.valor)}`, v: k })).concat([{ t: 'Nenhuma destas', v: -1 }]));
    if (r < 0) return perguntarSaida(i, 'Então o que foi?');
    const c = abertas[r];
    c.pago = true;
    if (Math.abs(c.valor - i.valor) > 0.009) app(`Atenção: na planilha a conta é ${brl(c.valor)} e saiu ${brl(i.valor)}. Vou marcar como paga.`);
    return [{ tipo: 'conta', id: idDe(i), data: i.data, valor: i.valor, mes: mesDe(i.data), linha: c.linha, col: c.col, desc: c.desc }];
  }

  function lerComprovante() {
    return new Promise((ok) => {
      app('Mande a foto ou o PDF do comprovante.');
      esperandoArquivo = async (f) => {
        eu('📎 ' + f.name);
        const aviso = app('Lendo o comprovante…');
        let t = '';
        try { t = /pdf/i.test(f.type) ? await textoDoPDF(f) : await textoDaFoto(f, aviso); } catch (e) { /* segue sem */ }
        aviso.remove();
        const nome = (t.split('\n').map((l) => l.trim()).find((l) => /^(para|destino|favorecido|nome|estabelecimento)/i.test(l)) || '').replace(/^[^:]*:\s*/, '');
        const r = await escrever((nome ? `No comprovante aparece: <b>${esc(nome)}</b>.<br>` : 'Não consegui ler o nome no comprovante.<br>') + 'Escreva em poucas palavras o que foi:');
        ok(r);
      };
      arquivo.click();
    });
  }

  // aprende: da próxima vez, o mesmo nome no extrato já vem classificado
  function aprender(i, g) {
    const padrao = L.chave(i.desc);
    if (!padrao || padrao.length < 4) return;
    const regra = Object.assign({ padrao }, g);
    ctx.regras = ctx.regras.filter((x) => x.padrao !== padrao).concat(regra);
    api('salvarRegra', { regra }).then(() => {}, () => {});
  }

  /* ---------- deixar para depois / menu "Falta classificar" ---------- */
  async function depois(i) {
    if (i.revisao) { app('Tudo bem, fica para depois.'); return []; }
    try {
      await api('guardarPendente', { item: { id: idDe(i), data: i.data, valor: i.valor, sinal: i.sinal, desc: i.desc, forma: i.forma || '' } });
      app('Guardei em <b>Falta classificar</b> (botão lá em cima).');
      contarPendentes();
    } catch (e) { app('Não consegui guardar: ' + esc(e.message)); }
    return [];
  }

  const botaoPend = $('#pendentes'), numPend = $('#num-pend');
  async function contarPendentes() {
    if (!cfg().url) return;
    try {
      const p = await api('pendentes', {});
      const n = p.app.length + p.revisar.length;
      numPend.textContent = n; numPend.hidden = !n;
      return p;
    } catch (e) { return null; }
  }

  /* ---------- ÚLTIMOS: ver o que já está na planilha ---------- */
  $('#ultimos').addEventListener('click', async () => {
    if (ocupado) { app('Calma, ainda estou terminando o anterior.'); return; }
    if (!cfg().url) { app('Falta ligar o app: cole aqui embaixo o link que a Tamara mandou.'); return; }
    ocupado = true;
    eu('Últimos');
    try {
      const qual = await perguntar('O que você quer ver?', [{ t: 'Últimas entradas', v: 'e' }, { t: 'Últimas saídas', v: 's' }]);
      const aviso = app('Abrindo a planilha…');
      const h = new Date(), ant = new Date(h.getFullYear(), h.getMonth() - 1, 15);
      const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-15';
      let r;
      try { r = await api('ultimos', { meses: [mesDe(iso(h)), mesDe(iso(ant))] }); } finally { aviso.remove(); }
      const lista = (qual === 'e' ? r.entradas : r.saidas).slice(0, 15);
      if (!lista.length) { app('Ainda não tem nada lançado.'); return; }
      const mesAtual = mesDe(iso(h));
      const doMes = (qual === 'e' ? r.entradas : r.saidas).filter((x) => x.data ? mesDe(x.data) === mesAtual : x.mes === mesAtual);
      const total = doMes.reduce((a, x) => a + x.valor, 0);
      const linhas = lista.map((x) => {
        const sub = qual === 'e'
          ? [x.servico, x.forma, x.quem && x.quem !== 'Dai' ? 'fez: ' + x.quem : ''].filter(Boolean).join(' · ')
          : [x.onde, x.cat, x.forma].filter(Boolean).join(' · ');
        return `<div class="lin"><span>${x.data ? dm(x.data) : 'conta'} ${esc(x.desc || '—')}<small>${esc(sub)}</small></span><b>${brl(x.valor)}</b></div>`;
      }).join('');
      app(`<div class="ult"><b>${qual === 'e' ? 'Últimas entradas' : 'Últimas saídas'}</b>${linhas}</div>` +
        `<br>Total ${qual === 'e' ? 'que entrou' : 'que saiu'} em ${mesAtual}: <b>${brl(total)}</b>`);
    } catch (e) { app('Não consegui abrir a planilha agora. Tente de novo.'); }
    finally { ocupado = false; }
  });

  botaoPend.addEventListener('click', async () => {
    if (ocupado) { app('Calma, ainda estou terminando o anterior.'); return; }
    ocupado = true;
    eu('Falta classificar');
    const aviso = app('Procurando…');
    try {
      const p = await contarPendentes();
      aviso.remove();
      if (!p) { app('Não consegui abrir a planilha agora. Tente de novo.'); return; }
      const lista = p.app.map((x) => Object.assign(x, { guardado: true }))
        .concat(p.revisar.map((x) => Object.assign(x, { revisao: true, sinal: x.onde === 'entrada' ? 1 : -1 })))
        .sort((a, b) => a.data < b.data ? -1 : 1);
      if (!lista.length) { app('<span class="ok">✓ Tudo classificado.</span>'); return; }
      const linhas = lista.map((x) => `<div class="lin"><span>${dm(x.data)} ${esc(x.desc)}</span><b>${x.sinal > 0 ? '+' : '−'} ${brl(x.valor)}</b></div>`).join('');
      const ir = await perguntar(`<b>Falta classificar: ${lista.length}</b>${linhas}`, [{ t: 'Responder agora', v: 1, forte: true }, { t: 'Agora não', v: 0 }]);
      if (!ir) return;
      await contexto(lista);
      const prontos = [];
      let arrumados = 0;
      for (const i of lista) {
        if (!ctx.meses[mesDe(i.data)] || ctx.meses[mesDe(i.data)].falta) continue;
        const res = await perguntarItem(i);
        if (!i.revisao) { prontos.push(...res); continue; }
        if (!res.length) continue;
        const x = res[0];
        const novo = x.tipo === 'gasto' ? { lado: x.lado, categoria: x.categoria, desc: x.desc }
          : { servico: x.servico, nota: res.length > 1 ? 'curso + online' : '', quemFez: x.quemFez, profissional: x.profissional, custo: x.custo };
        try { await api('reclassificar', { item: i, novo }); arrumados++; } catch (e) { app('Não deu para arrumar: ' + esc(e.message)); }
      }
      if (arrumados) app(`<span class="ok">✓ ${arrumados} arrumado${arrumados === 1 ? '' : 's'} na planilha.</span>`);
      if (prontos.length) await confirmar(prontos);
      contarPendentes();
    } catch (e) { aviso.remove(); app('Ops: ' + esc(e.message)); }
    finally { ocupado = false; }
  });

  /* ---------- frase livre: "gastei 200 de gasolina em dinheiro" ---------- */
  async function fraseLivre(t) {
    const f = L.lerFrase(t);
    if (!f) { app('Não entendi o valor. Escreva assim: "gastei 200 de gasolina em dinheiro".'); return; }
    ocupado = true;
    try {
      const i = { data: f.data, desc: f.desc, valor: f.valor, sinal: f.sinal, forma: f.forma, frase: true };
      const aviso = app('Abrindo a planilha…');
      try { await contexto([i]); } finally { aviso.remove(); }
      let itens;
      if (!i.sinal) i.sinal = await perguntar(`${brl(i.valor)} · ${esc(i.desc)}<br><b>Entrou ou saiu?</b>`, [{ t: 'Entrou (recebi)', v: 1 }, { t: 'Saiu (paguei)', v: -1 }]);
      if (i.sinal > 0) itens = await perguntarEntrada(i, `${dm(i.data)} · entrou <b>${brl(i.valor)}</b> · ${esc(i.desc)}<br><b>O que foi?</b>`);
      else {
        let lado = f.lado;
        if (!lado) lado = await perguntar(`${brl(f.valor)} de ${esc(f.desc.toLowerCase())}, pago com ${f.forma.toLowerCase()}.<br><b>É da casa ou do ateliê?</b>`, [{ t: 'Casa', v: 'casa' }, { t: 'Ateliê', v: 'atelie' }]);
        let cat = f.categoria;
        if (!cat) cat = await perguntar('Que tipo de gasto?', (lado === 'atelie' ? ctx.catAtel : ctx.catCasa).map((c) => ({ t: c })));
        i.id = idDe(i) + '|' + Date.now();      // frase: dois gastos iguais no mesmo dia podem existir
        itens = [Object.assign(gasto(i, lado, cat, f.desc), { id: i.id })];
      }
      await confirmar(itens);
    } catch (e) { app('Ops: ' + esc(e.message)); }
    finally { ocupado = false; }
  }

  /* ---------- confirmar e lançar ---------- */
  async function confirmar(itens) {
    if (!itens.length) { app('Nada para lançar.'); return; }
    const grupo = (f) => itens.filter(f);
    const rotulo = (x) => x.desc.toLowerCase() === x.categoria.toLowerCase() ? x.categoria : x.categoria + ' · ' + x.desc;
    const ls = (arr, fmt) => arr.map((x) => `<div class="lin"><span>${dm(x.data)} ${esc(fmt(x))}</span><b>${brl(x.valor)}</b></div>`).join('');
    const ent = grupo((x) => x.tipo === 'entrada'), casa = grupo((x) => x.tipo === 'gasto' && x.lado === 'casa'),
      atel = grupo((x) => x.tipo === 'gasto' && x.lado === 'atelie'), contas = grupo((x) => x.tipo === 'conta'), fat = grupo((x) => x.tipo === 'fatura');
    let html = '<b>Vou lançar assim:</b>';
    if (ent.length) html += `<div class="grupo">Entradas (${ent.length})</div>` + ls(ent, (x) => x.servico + (x.cliente ? ' · ' + x.cliente : '') + (x.quemFez === 'Outra profissional' ? ` · fez: ${x.profissional}` + (x.custo !== '' ? ` (pagou ${brl(x.custo)})` : '') : ''));
    if (casa.length) html += `<div class="grupo">Gastos da casa (${casa.length})</div>` + ls(casa, rotulo);
    if (atel.length) html += `<div class="grupo">Gastos do ateliê (${atel.length})</div>` + ls(atel, rotulo);
    if (contas.length) html += `<div class="grupo">Contas fixas pagas (${contas.length})</div>` + ls(contas, (x) => x.desc);
    if (fat.length) html += `<div class="grupo">Cartão de crédito</div>` + ls(fat, (x) => x.desc);
    const r = await perguntar(html, [{ t: 'Lançar na planilha', v: 1, forte: true }, { t: 'Cancelar', v: 0 }]);
    if (!r) { app('Cancelado. Nada foi lançado.'); return; }
    const aviso = app('Lançando…');
    try {
      const res = await api('lancar', { itens });
      aviso.remove();
      const ok = res.resultados.filter((x) => x.ok).length, pul = res.resultados.filter((x) => x.pulado).length;
      const erros = res.resultados.filter((x) => !x.ok && !x.pulado);
      app(`<span class="ok">✓ ${ok} lançado${ok === 1 ? '' : 's'} na planilha.</span>` + (pul ? `<br>${pul} já estavam lá.` : '') +
        (erros.length ? '<br><span class="erro">Não deu: ' + erros.map((x) => esc(x.msg)).join('; ') + '</span>' : '') +
        '<br>O saldo da planilha já se ajustou sozinho.');
      guarda.set('ultimo', new Date().toISOString());
    } catch (e) { aviso.remove(); app('Ops: ' + esc(e.message) + '<br>Nada foi perdido. Tente de novo.'); }
  }

  /* ---------- modo teste (u=demo): uma planilha de mentira no próprio celular ---------- */
  const Demo = {
    contexto({ meses }) {
      const r = { ok: true, catCasa: ['Mercado', 'Farmácia', 'Gasolina', 'Restaurante / lanche', 'Casa', 'Roupas e beleza', 'Lazer', 'Presentes', 'Saúde', 'Outros'],
        catAtel: ['Materiais de maquiagem', 'Produtos de cabelo', 'Descartáveis e limpeza', 'Café e lanche', 'Manutenção', 'Marketing', 'Transporte', 'Outros'],
        regras: guarda.get('demo.regras', []), log: guarda.get('demo.log', []), pend: guarda.get('demo.pend', []).map((p) => p.id), meses: {} };
      meses.forEach((m) => r.meses[m] = { contas: [{ bloco: 'Casa', linha: 27, col: 5, desc: 'Energia casa', valor: 210, pago: false }, { bloco: 'Ateliê', linha: 28, col: 11, desc: 'Aluguel ateliê', valor: 1500, pago: false }],
        existentes: [{ onde: 'casa', data: '2026-12-03', valor: 602.78, desc: 'Giassi (mercado)' }], cartao: { linha: 24, status: 'Não paga', total: 1009.84, pago: 0 } });
      return r;
    },
    pendentes() { return { ok: true, app: guarda.get('demo.pend', []), revisar: [{ mes: 'DEZ 26', onde: 'atelie', linha: 75, data: '2026-12-03', valor: 180, desc: 'Fulana de Tal (exemplo)', forma: 'Pix' }] }; },
    ultimos() { return { ok: true, entradas: [{ data: '2026-12-08', desc: 'Noiva Exemplo', servico: 'Maquiagem', valor: 450, forma: 'Pix', quem: 'Dai' }, { data: '2026-12-05', desc: 'Cliente Teste', servico: 'Curso (parcela)', valor: 399, forma: 'Pix', quem: '' }],
      saidas: [{ data: '2026-12-09', desc: 'Giassi', valor: 152.37, onde: 'Casa', cat: 'Mercado', forma: 'Débito' }, { data: '', desc: 'Aluguel ateliê', valor: 1500, onde: 'Ateliê', cat: 'Conta fixa', forma: 'Pix', mes: 'DEZ 26' }] }; },
    cartaoContexto() { return { ok: true, linhas: [{ linha: 24, desc: 'ATUAL VEICULOS LT', valor: 219.23, cat: 'Veículo', parc: '7/10' }], regras: guarda.get('demo.regras', []) }; },
    lancarCartao({ itens }) { console.log('cartao', itens); return { ok: true, lancados: itens.length, pulados: 0, revisar: itens.filter((x) => x.cat === 'A revisar').length }; },
    guardarPendente({ item }) { const p = guarda.get('demo.pend', []); if (!p.some((x) => x.id === item.id)) p.push(item); guarda.set('demo.pend', p); return { ok: true }; },
    reclassificar({ item, novo }) { console.log('reclassificar', item, novo); return { ok: true }; },
    salvarRegra({ regra }) { guarda.set('demo.regras', guarda.get('demo.regras', []).filter((x) => x.padrao !== regra.padrao).concat(regra)); return { ok: true }; },
    lancar({ itens }) { const log = guarda.get('demo.log', []); guarda.set('demo.pend', guarda.get('demo.pend', []).filter((p) => !itens.some((i) => i.id.split('#')[0] === p.id))); const res = itens.map((i) => log.includes(i.id) ? { id: i.id, pulado: true } : (log.push(i.id), { id: i.id, ok: true })); guarda.set('demo.log', log); console.table(itens); return { ok: true, resultados: res }; }
  };

  // só no modo teste: roda o fluxo do extrato a partir de um texto (sem PDF nem foto)
  if (cfg().url === 'demo') window.testarExtrato = async (texto) => {
    if (L.ehFatura(texto)) return lerFaturaCartao(texto, true);
    const r = L.lerExtrato(texto);
    await conferirSoma(r, 'foto');
    await classificarELancar(r.itens.map((i, k) => Object.assign(i, { origem: 'teste', n: k })));
  };

  /* ---------- abertura ---------- */
  const nomeOi = new Date().getHours() < 12 ? 'Bom dia' : new Date().getHours() < 18 ? 'Boa tarde' : 'Boa noite';
  if (!cfg().url) app(`${nomeOi}, Dai! Falta ligar o app na planilha: <b>cole aqui embaixo o link</b> que a Tamara mandou e toque em enviar.`);
  else app(`${nomeOi}, Dai! Mande o <b>extrato</b> (PDF ou print) pelo <b>+</b>, ou escreva um gasto.<br><span class="dica">Ex.: "gastei 200 de gasolina em dinheiro"</span>` + (cfg().url === 'demo' ? '<br><span class="erro">Modo teste: nada vai para a planilha.</span>' : ''));

  contarPendentes();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
