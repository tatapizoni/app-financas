/* Leitores: transformam texto (do PDF, da foto ou digitado) em lançamentos.
   Lançamento: {data:'yyyy-mm-dd', desc, valor (positivo), sinal: +1 entrada | -1 saída | 0 não sei, forma} */
(function (root) {
  'use strict';

  var MOEDA = /(?:^|[\s(])([-−–—+]?)\s*(?:R[\$S]\s*)?([-−–—+]?)(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})(?!\d)\s*([DC]\b|-)?/g;
  var DATA = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/;
  var DATA_EXT = /\b(\d{1,2})\s+(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s+(?:de\s+)?(\d{4}))?/i;
  var MES3 = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };

  var SAI = /(enviad|pagament|pago\b|compra|tarifa|d[eé]bito|saque|transfer[eê]ncia enviada|pix enviado|boleto|iof|anuidade|aplica[cç][aã]o)/i;
  var ENT = /(recebid|dep[oó]sito|rendiment|devolu[cç]|estorno|reembolso|cr[eé]dito em conta|vendas?\b|resgate|pix recebido|transfer[eê]ncia recebida)/i;
  var NAO_E_LANC = /(saldo|total|limite|dispon[ií]vel|per[ií]odo|extrato|ag[eê]ncia|conta corrente|cpf|cnpj|p[aá]gina)/i;

  function num(s) { return Number(String(s).replace(/\./g, '').replace(',', '.')); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hojeISO() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  // ano: se não veio, usa o ano de hoje; se o mês é depois do mês de hoje, é do ano passado
  function montaData(d, m, a, hoje) {
    hoje = hoje || hojeISO();
    var ya = +hoje.slice(0, 4), ma = +hoje.slice(5, 7);
    var y = a ? (String(a).length === 2 ? 2000 + +a : +a) : (m > ma ? ya - 1 : ya);
    if (m < 1 || m > 12 || d < 1 || d > 31) return '';
    return y + '-' + pad(m) + '-' + pad(d);
  }

  function achaData(linha, hoje) {
    var m = linha.match(DATA);
    if (m) return { iso: montaData(+m[1], +m[2], m[3], hoje), txt: m[0] };
    m = linha.match(DATA_EXT);
    if (m) return { iso: montaData(+m[1], MES3[m[2].toLowerCase().slice(0, 3)], m[3], hoje), txt: m[0] };
    // print do app do banco: cabeçalho "Hoje" / "Ontem"
    m = linha.match(/^\s*(hoje|ontem)\b/i);
    if (m) {
      var h = hoje || hojeISO(), dt = new Date(+h.slice(0, 4), +h.slice(5, 7) - 1, +h.slice(8, 10), 12);
      if (/ontem/i.test(m[1])) dt.setDate(dt.getDate() - 1);
      return { iso: dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate()), txt: m[0] };
    }
    return null;
  }

  function limpaDesc(s) {
    return s.replace(/\bR[\$S](?=\s|\d|$)/g, '').replace(/[|•·]+/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s\-–:]+|[\s\-–:]+$/g, '').trim();
  }

  function formaDe(desc) {
    if (/pix/i.test(desc)) return 'Pix';
    if (/(compra|d[eé]bito|cart[aã]o|visa|master|elo\b)/i.test(desc)) return 'Débito';
    if (/(dinheiro|esp[eé]cie)/i.test(desc)) return 'Dinheiro';
    return 'Pix';
  }

  /* Extrato genérico: uma linha por lançamento, ou descrição numa linha e valor na seguinte.
     Reconhece "saldo anterior/inicial" e "saldo final/atual" para a conferência. */
  function lerExtrato(texto, hoje) {
    var linhas = String(texto).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var itens = [], saldos = [], dataAtual = '', descPendente = [], ultimo = null;
    // no print do app, o nome vem na linha DEPOIS do valor: "Pix enviado  - R$ 80,00" / "MARCIO GABRIEL"
    var GENERICO = /^(pix( enviado| recebido)?|compra( no)?( d[eé]bito| cr[eé]dito)?|transfer[eê]ncia( enviada| recebida)?|pagamento( de boleto)?|ted|doc|dep[oó]sito)$/i;
    linhas.forEach(function (l) {
      var d = achaData(l, hoje);
      if (d && d.iso) dataAtual = d.iso;
      var valores = [], m;
      MOEDA.lastIndex = 0;
      while ((m = MOEDA.exec(l))) valores.push({ v: num(m[3]), neg: /[-−–]/.test(m[1] + m[2]) || m[4] === 'D' || m[4] === '-', pos: m[1] + m[2] === '+' || m[4] === 'C', txt: m[0] });
      if (/saldo/i.test(l)) {
        if (valores.length) saldos.push({ tipo: /anterior|inicial/i.test(l) ? 'ini' : (/final|atual|do dia|dispon/i.test(l) ? 'fim' : 'meio'), valor: (valores[valores.length - 1].neg ? -1 : 1) * valores[valores.length - 1].v, data: dataAtual });
        descPendente = []; ultimo = null;
        return;
      }
      if (!valores.length) {
        var sem = limpaDesc(d ? l.replace(d.txt, '') : l);
        if (ultimo && !d && sem && GENERICO.test(ultimo.desc) && !SAI.test(sem) && !ENT.test(sem) && !NAO_E_LANC.test(sem) && /[a-z]{3}/i.test(sem)) {
          ultimo.desc += ' ' + sem; ultimo = null; return;
        }
        ultimo = null;
        if (sem && !NAO_E_LANC.test(sem) && /[a-z]{3}/i.test(sem)) descPendente.push(sem);
        if (descPendente.length > 3) descPendente.shift();
        return;
      }
      var val = valores[0];                       // 1º valor da linha = valor do lançamento (o 2º costuma ser o saldo)
      var resto = l; valores.forEach(function (x) { resto = resto.replace(x.txt.trim(), ' '); });
      if (d) resto = resto.replace(d.txt, ' ');
      var desc = limpaDesc(resto);
      if (!/[a-z]{3}/i.test(desc) && descPendente.length) desc = descPendente.join(' ');
      else if (descPendente.length && desc.length < 6) desc = descPendente.join(' ') + ' ' + desc;
      descPendente = [];
      if (NAO_E_LANC.test(desc) && !SAI.test(desc) && !ENT.test(desc)) return;
      if (!val.v || !dataAtual) return;
      var sinal = val.neg ? -1 : val.pos ? 1 : SAI.test(desc) ? -1 : ENT.test(desc) ? 1 : 0;
      ultimo = { data: dataAtual, desc: desc || 'sem descrição', valor: val.v, sinal: sinal, forma: formaDe(desc) };
      itens.push(ultimo);
    });
    return { itens: itens, saldos: saldos };
  }

  /* Conferência: saldo inicial + entradas − saídas = saldo final */
  function conferir(r) {
    var ent = 0, sai = 0, duvida = 0;
    r.itens.forEach(function (i) { if (i.sinal > 0) ent += i.valor; else if (i.sinal < 0) sai += i.valor; else duvida++; });
    var ini = null, fim = null;
    r.saldos.forEach(function (s) { if (s.tipo === 'ini' && ini === null) ini = s.valor; });
    for (var k = r.saldos.length - 1; k >= 0; k--) if (r.saldos[k].tipo !== 'ini') { fim = r.saldos[k].valor; break; }
    var out = { entradas: round(ent), saidas: round(sai), duvida: duvida, ini: ini, fim: fim, confere: null, diferenca: null };
    if (ini !== null && fim !== null && !duvida) {
      out.diferenca = round(ini + ent - sai - fim);
      out.confere = Math.abs(out.diferenca) < 0.01;
    }
    return out;
  }
  function round(x) { return Math.round(x * 100) / 100; }

  /* Texto livre da Dai: "gastei 200 de gasolina em dinheiro", "recebi 499 da Ana no pix" */
  var PALAVRAS = [
    [/mercad|giassi|supermerc|feira|a[cç]ougue|padaria/i, 'casa', 'Mercado'],
    [/gasolina|combust|posto|etanol|[aá]lcool/i, '', 'Gasolina'],
    [/farm[aá]cia|rem[eé]dio|drogaria/i, 'casa', 'Farmácia'],
    [/ifood|lanche|restaurante|comida|pizza|almo[cç]o|jantar/i, '', 'Restaurante / lanche'],
    [/roupa|cal[cç]ado|sapato|sal[aã]o|unha/i, 'casa', 'Roupas e beleza'],
    [/presente/i, 'casa', 'Presentes'],
    [/m[eé]dico|consulta|exame|academia|sa[uú]de/i, 'casa', 'Saúde'],
    [/cinema|passeio|lazer|viagem/i, 'casa', 'Lazer'],
    [/maquiagem|base|batom|p[oó] compacto|c[ií]lio|pincel/i, 'atelie', 'Materiais de maquiagem'],
    [/cabelo|grampo|spray|pomada/i, 'atelie', 'Produtos de cabelo'],
    [/descart[aá]vel|limpeza|algod[aã]o|len[cç]o/i, 'atelie', 'Descartáveis e limpeza'],
    [/caf[eé]/i, '', 'Café e lanche'],
    [/conserto|manuten[cç]|reforma/i, '', 'Manutenção'],
    [/facebook|instagram|an[uú]ncio|marketing|site|dom[ií]nio/i, 'atelie', 'Marketing'],
    [/uber|estacionamento|ped[aá]gio|[oô]nibus|aeroporto/i, '', 'Transporte']
  ];
  function lerFrase(t, hoje) {
    var s = ' ' + String(t).toLowerCase() + ' ';
    var mv = s.match(/(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:reais|real|r\$)?/);
    if (!mv) return null;
    var vtxt = mv[1];
    var valor = /,/.test(vtxt) ? num(vtxt.replace(/,(\d)$/, ',$10')) : Number(vtxt.replace(/\.(\d{3})(?!\d)/g, '$1'));
    if (!valor) return null;
    var sinal = /(recebi|entrou|ganhei|pagaram|me pagou|vendi|recebido|cliente|noiva|curso|parcela|atendimento)/.test(s) ? 1
      : /(gastei|paguei|comprei|gasto|pagamento|conta de|enviei|mandei)/.test(s) ? -1 : 0;
    var d = achaData(s, hoje);
    if (!d && /ontem/.test(s)) { var o = new Date(); o.setDate(o.getDate() - 1); d = { iso: o.getFullYear() + '-' + pad(o.getMonth() + 1) + '-' + pad(o.getDate()) }; }
    var forma = /dinheiro|esp[eé]cie/.test(s) ? 'Dinheiro' : /cr[eé]dito|cart[aã]o de cr/.test(s) ? 'Cartão de crédito' : /d[eé]bito|cart[aã]o/.test(s) ? 'Débito' : 'Pix';
    var lado = /ateli[eê]/.test(s) ? 'atelie' : /\bcasa\b/.test(s) ? 'casa' : '';
    var categoria = '';
    for (var i = 0; i < PALAVRAS.length; i++) if (PALAVRAS[i][0].test(s)) { categoria = PALAVRAS[i][2]; if (!lado) lado = PALAVRAS[i][1]; break; }
    if (!sinal && categoria) sinal = -1;           // "200 de gasolina": é gasto
    var desc = s.replace(mv[0], ' ').replace(d && d.txt ? d.txt.toLowerCase() : '\u0000', ' ')
      .replace(/\b(gastei|paguei|comprei|recebi|entrou|de|do|da|no|na|em|com|reais|real|hoje|ontem|para|pra|pro|o|a)\b/g, ' ')
      .replace(/\b(dinheiro|pix|d[eé]bito|cr[eé]dito|cart[aã]o|casa|ateli[eê])\b/g, ' ')
      .replace(/\s{2,}/g, ' ').trim();
    desc = desc ? desc.charAt(0).toUpperCase() + desc.slice(1) : (categoria || 'Lançamento');
    return { data: (d && d.iso) || hojeISO(), desc: desc, valor: valor, sinal: sinal, forma: forma, lado: lado, categoria: categoria };
  }

  /* ---------- FATURA DO CARTÃO (Bradesco e parecidos) ----------
     Linha de compra: "21/05 ATUAL VEICULOS LT 005/010 219,23"  (crédito/estorno: "173,00-" ou "-173,00")
     Vencimento: "Vencimento 20/12/2026". Total: "Total da fatura ... 3.519,91". */
  var NAO_COMPRA = /(pagamento|pagto|saldo anterior|total|limite|vencimento|encargos? (do )?pr[oó]x|cr[eé]dito rotativo|parcelamento de fatura|juros do rotativo|m[ií]nimo|resumo|cet\b|taxa (de )?juros)/i;
  function ehFatura(texto) {
    var t = String(texto);
    return /venc(imento|\.)/i.test(t) && /(fatura|cart[aã]o de cr[eé]dito|visa|mastercard|elo\b)/i.test(t) && !/saldo anterior[^\n]*\n[\s\S]*pix (enviado|recebido)/i.test(t);
  }
  function lerFatura(texto, hoje) {
    var linhas = String(texto).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var venc = '', total = null, itens = [];
    linhas.forEach(function (l) {
      var mv = l.match(/venc(?:imento|\.)?\s*:?\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i);
      if (mv && !venc) venc = montaData(+mv[1], +mv[2], mv[3], hoje);
      if (/total (da|desta) fatura/i.test(l)) { var mt = l.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/); if (mt) total = num(mt[1]); }
    });
    if (!venc) venc = hoje || hojeISO();
    var vy = +venc.slice(0, 4), vm = +venc.slice(5, 7);
    linhas.forEach(function (l) {
      // "dd/mm HISTÓRICO [cidade] [US$ 0,00] R$ 219,23[-]": o último valor da linha é o em reais
      var m = l.match(/^(\d{2})\/(\d{2})\s+(.+)$/);
      if (!m) return;
      var vals = [], re = /(-\s?)?(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})(\s?-)?(?=\s|$)/g, x;
      while ((x = re.exec(m[3]))) vals.push(x);
      if (!vals.length) return;
      var ult = vals[vals.length - 1];
      var hist = m[3].slice(0, vals[0].index).replace(/\s{2,}/g, ' ').trim();
      if (!hist || NAO_COMPRA.test(hist)) return;
      var v = num(ult[2]), neg = !!(ult[1] || ult[3]);
      var d = +m[1], mes = +m[2], y = mes > vm ? vy - 1 : vy;
      var parc = null, faltam = 0, mp = hist.match(/\s(?:parc(?:ela)?\.?\s*)?(\d{1,3})\s?\/\s?(\d{1,3})(?=\s|$)/i);
      if (mp && +mp[1] >= 1 && +mp[1] <= +mp[2] && +mp[2] > 1 && +mp[2] <= 48) { parc = (+mp[1]) + '/' + (+mp[2]); faltam = +mp[2] - +mp[1]; hist = (hist.slice(0, mp.index) + hist.slice(mp.index + mp[0].length)).replace(/\s{2,}/g, ' ').trim(); }
      itens.push({ data: y + '-' + pad(mes) + '-' + pad(d), desc: hist, valor: neg ? -v : v, parc: parc, faltam: faltam });
    });
    var soma = Math.round(itens.reduce(function (a, i) { return a + i.valor; }, 0) * 100) / 100;
    return { venc: venc, total: total, soma: soma, confere: total === null ? null : Math.abs(soma - total) < 0.01, itens: itens };
  }
  // palpite de categoria da compra no cartão (as categorias da tabela do cartão)
  var CAT_CARTAO = [
    [/apple\.com|spotify|netflix|livelo|melimais|youtube|google|disney|deezer|amazon ?prime|max\.com|globoplay|icloud|microsoft|canva|chatgpt|openai/i, 'Assinaturas', 'Fixo'],
    [/giassi|supermerc|atacad|angeloni|bistek|fort atac|comper|super ?mercado|hiper/i, 'Mercado'],
    [/posto|combust|shell|ipiranga|petrobras|br mania|auto ?posto/i, 'Gasolina'],
    [/restaur|ifood|lanch|pizz|burger|mc ?donald|subway|padaria|cafe|caf[eé]|sorvet|bar\b/i, 'Restaurante'],
    [/hotel|pousada|booking|airbnb|hoteis/i, 'Viagem – hotel'],
    [/latam|gol linhas|voegol|azul linhas|voeazul|decolar|123milhas|smiles/i, 'Viagem – aéreo'],
    [/farm|drog|unimed|cl[ií]nica|m[eé]dic|hospital|laborat|raia|panvel|odonto/i, 'Saúde'],
    [/veicul|auto pe[cç]|mec[aâ]nic|pneu|detran|ipva|estaciona/i, 'Veículo'],
    [/renner|riachuelo|c&a|zara|shein|cal[cç]ad|sal[aã]o|boticario|natura|sephora|centauro/i, 'Roupas e beleza'],
    [/curso|escola|udemy|hotmart|faculdade|livraria/i, 'Educação']
  ];
  function palpiteCartao(desc) {
    for (var i = 0; i < CAT_CARTAO.length; i++) if (CAT_CARTAO[i][0].test(desc)) return { cat: CAT_CARTAO[i][1], tipo: CAT_CARTAO[i][2] || 'Variável' };
    return null;
  }

  /* chave curta do nome, para as regras aprendidas: "PIX ENVIADO JOAO DA SILVA 06/12" -> "joao da silva" */
  function chave(desc) {
    return String(desc).toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/\d+[\/\-.]\d+([\/\-.]\d+)?/g, ' ')
      .replace(/\b(pix|enviado|recebido|transferencia|transf|ted|doc|pagamento|pagto|compra|cartao|debito|credito|de|da|do|para|em|no|na|qr|code|via|ltda|me|eireli|sa)\b/g, ' ')
      .replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ');
  }

  var API = { ehFatura: ehFatura, lerFatura: lerFatura, palpiteCartao: palpiteCartao, lerExtrato: lerExtrato, conferir: conferir, lerFrase: lerFrase, chave: chave, achaData: achaData, hojeISO: hojeISO };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.Leitores = API;
})(this);
