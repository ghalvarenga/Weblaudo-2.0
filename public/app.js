'use strict';
const ROTULOS = {
  paciente: 'Identificação do Paciente:',
  protocolo: 'Número do Protocolo:',
  solicitante: 'Login do Solicitante:',
  convenio: 'Código do Convênio:'
};
let tipo = 'paciente', token = null;
document.getElementById('ano').textContent = new Date().getFullYear();

const $ = id => document.getElementById(id);
function aviso(texto) { $('modal-texto').textContent = texto; $('modal').hidden = false; }
$('modal-ok').onclick = $('modal-fechar').onclick = () => { $('modal').hidden = true; };

document.querySelectorAll('.aba').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.aba').forEach(b => b.classList.toggle('ativa', b === btn));
    tipo = btn.dataset.tipo;
    $('rotulo-id').textContent = ROTULOS[tipo];
    $('erro-login').hidden = true;
  };
});

async function api(caminho, opcoes) {
  const resp = await fetch(caminho, {
    ...opcoes,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
  });
  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(dados.erro || 'Erro inesperado.');
  return dados;
}

$('form-login').onsubmit = async e => {
  e.preventDefault();
  const identificacao = $('campo-id').value.trim();
  if (tipo === 'paciente' && !/^\d+$/.test(identificacao)) {
    aviso('O código do paciente só aceita números!');
    return;
  }
  try {
    const r = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ tipo, identificacao, senha: $('campo-senha').value })
    });
    token = r.token;
    tipo = r.tipo;
    $('filtro-paciente-wrap').hidden = !['solicitante', 'convenio'].includes(tipo);
    $('nome-usuario').textContent = r.nome || '';
    $('tela-login').hidden = true;
    $('tela-resultados').hidden = false;
    await carregarProtocolos();
  } catch (err) {
    $('erro-login').textContent = err.message;
    $('erro-login').hidden = false;
  }
};

$('botao-sair').onclick = () => location.reload();

async function carregarProtocolos() {
  const q = new URLSearchParams();
  if ($('filtro-protocolo').value.trim()) q.set('protocolo', $('filtro-protocolo').value.trim());
  if (!$('filtro-paciente-wrap').hidden && $('filtro-paciente').value.trim()) q.set('paciente', $('filtro-paciente').value.trim());
  if ($('filtro-inicio').value) q.set('inicio', $('filtro-inicio').value);
  if ($('filtro-fim').value) q.set('fim', $('filtro-fim').value);
  const lista = await api('/api/protocolos?' + q.toString());
  $('area-exames').hidden = true;
  const tbody = document.querySelector('#grade-protocolos tbody');
  tbody.innerHTML = '';
  $('sem-protocolos').hidden = lista.length > 0;
  lista.forEach((p, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td></td><td></td><td class="col-paciente"></td><td class="col-data"></td><td></td>';
    tr.children[0].textContent = i + 1;
    tr.children[1].textContent = p.protocolo;
    tr.children[2].textContent = p.paciente;
    tr.children[3].textContent = p.dataEntrada ? new Date(p.dataEntrada).toLocaleDateString('pt-BR') : '';
    const btn = document.createElement('button');
    btn.className = 'botao secundario'; btn.textContent = 'Exames';
    btn.onclick = () => carregarExames(p);
    tr.children[4].appendChild(btn);
    tbody.appendChild(tr);
  });
}

$('form-filtro').onsubmit = async e => { e.preventDefault(); await carregarProtocolos(); };

$('limpar-filtros').onclick = async () => {
  $('filtro-protocolo').value = '';
  $('filtro-paciente').value = '';
  $('filtro-inicio').value = '';
  $('filtro-fim').value = '';
  await carregarProtocolos();
};

async function carregarExames(protocolo) {
  const lista = await api('/api/protocolos/' + protocolo.id + '/exames');
  $('titulo-exames').textContent = 'Exames do protocolo ' + protocolo.protocolo;
  const concluido = ex => ['Liberado', 'Impresso', 'Entregue'].includes(ex.status);
  lista.sort((a, b) => (concluido(a) - concluido(b)) || a.exame.localeCompare(b.exame, 'pt-BR'));
  const concluidos = lista.filter(concluido).length;
  const processando = lista.length - concluidos;
  $('resumo-exames').innerHTML =
    '<span class="status-concluido">' + concluidos + (concluidos === 1 ? ' exame concluído' : ' exames concluídos') + '</span> - ' +
    '<span class="status-processando">' + processando + (processando === 1 ? ' exame em processamento' : ' exames em processamento') + '</span>';
  const tbody = document.querySelector('#grade-exames tbody');
  tbody.innerHTML = '';
  lista.forEach(ex => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td></td><td></td><td></td>';
    tr.children[0].textContent = ex.exame;
    tr.children[1].textContent = concluido(ex) ? ex.status : 'Em Processamento';
    tr.children[1].className = concluido(ex) ? 'status-concluido' : 'status-processando';
    if (ex.status === 'Liberado' || ex.status === 'Impresso') {
      const btn = document.createElement('button');
      btn.className = 'botao'; btn.textContent = 'Laudo';
      btn.onclick = async () => {
        try {
          const r = await api('/api/exames/' + ex.id + '/laudo', { method: 'POST', body: '{}' });
          window.open(r.url, '_blank');
        } catch (err) { aviso(err.message); }
      };
      tr.children[2].appendChild(btn);
    }
    tbody.appendChild(tr);
  });
  $('baixar-todos').onclick = async () => {
    try {
      const r = await api('/api/protocolos/' + protocolo.id + '/laudos-todos', { method: 'POST', body: '{}' });
      window.open(r.url, '_blank');
    } catch (err) { aviso(err.message); }
  };
  $('area-exames').hidden = false;
  $('area-exames').scrollIntoView({ behavior: 'smooth' });
}
