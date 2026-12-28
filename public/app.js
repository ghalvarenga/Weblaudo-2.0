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
  if ($('filtro-todos').checked) q.set('todos', '1');
  if ($('filtro-inicio').value) q.set('inicio', $('filtro-inicio').value);
  if ($('filtro-fim').value) q.set('fim', $('filtro-fim').value);
  const lista = await api('/api/protocolos?' + q.toString());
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

async function carregarExames(protocolo) {
  const lista = await api('/api/protocolos/' + protocolo.id + '/exames');
  $('titulo-exames').textContent = 'Exames do protocolo ' + protocolo.protocolo;
  const tbody = document.querySelector('#grade-exames tbody');
  tbody.innerHTML = '';
  lista.forEach(ex => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td></td><td></td><td></td>';
    tr.children[0].textContent = ex.exame;
    tr.children[1].textContent = ex.status;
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
