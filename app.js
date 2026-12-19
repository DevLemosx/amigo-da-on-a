import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import { normalizeName, makeCode } from "./game.js";

const app = document.querySelector("#app");
const params = new URLSearchParams(location.search);
const page = params.get("pagina") || "inicio";
let view = "";
let room = null;
let selected = null;
let refreshing = false;
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

function pageUrl(name, code) {
  const url = new URL("./", location.href);
  url.searchParams.set("pagina", name);
  if (code) url.searchParams.set("sala", code);
  return url.href;
}
async function request(path, options = {}) {
  const response = await fetch(new URL("/rest/v1/" + path, SUPABASE_URL), {
    ...options,
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...options.headers }
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    const error = new Error(detail.message || "Não foi possível acessar o Supabase.");
    error.status = response.status;
    throw error;
  }
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}
function panel(title, description, content) {
  app.innerHTML = `<div class="flow">
    <a class="back-link" href="./">← Voltar ao início</a>
    <section class="panel"><h1>${escapeHtml(title)}</h1>
    <p class="description">${escapeHtml(description)}</p>${content}</section>
  </div>`;
}
function message(selector, text) {
  const element = app.querySelector(selector);
  if (element) element.textContent = text;
}
function home() {
  app.append(document.querySelector("#home-template").content.cloneNode(true));
  if (page === "como-funciona") app.querySelector(".how-section").scrollIntoView();
}
function createRoom() {
  view = "create";
  panel("Criar sala", "Informe seu nome como organizador e cadastre os participantes.", `
    <form id="create-form">
      <label>Nome da sala <input name="room" maxlength="60" placeholder="Ex.: Natal da família"></label>
      <label>Seu nome, organizador <input name="creator" required maxlength="60" placeholder="Ex.: Guilherme"></label>
      <label class="check-label"><input type="checkbox" name="participates" checked> Também vou participar</label>
      <fieldset><legend>Outros participantes</legend>
        <div id="names" class="stack"></div>
        <button type="button" class="text-button" id="add-name">＋ Adicionar participante</button>
      </fieldset>
      <p class="error" role="alert"></p>
      <button class="button primary" type="submit">Criar sala →</button>
    </form>`);
  const form = app.querySelector("form");
  const names = app.querySelector("#names");
  const add = app.querySelector("#add-name");
  function updateRows() {
    const max = form.elements.participates.checked ? 28 : 29;
    add.disabled = names.children.length >= max;
    [...names.children].forEach((row, i) => {
      const input = row.querySelector("input");
      input.placeholder = "Nome do participante " + (i + 1);
      input.setAttribute("aria-label", "Outro participante " + (i + 1));
      row.querySelector("button").hidden = names.children.length <= 1;
    });
  }
  function addRow() {
    const row = document.createElement("div");
    row.className = "name-row";
    row.innerHTML = '<input required maxlength="60"><button type="button" class="remove" aria-label="Remover participante">×</button>';
    row.querySelector("button").onclick = () => { row.remove(); updateRows(); };
    names.append(row);
    updateRows();
  }
  addRow();
  add.onclick = addRow;
  form.elements.participates.onchange = updateRows;
  form.onsubmit = async event => {
    event.preventDefault();
    const creator = normalizeName(form.elements.creator.value);
    const others = [...names.querySelectorAll("input")].map(input => normalizeName(input.value));
    const people = form.elements.participates.checked ? [creator, ...others] : others;
    if (!creator || people.some(name => !name)) return message(".error", "Preencha todos os nomes.");
    if (people.length < 2 || people.length > 29) return message(".error", "Cadastre de 2 a 29 participantes.");
    if (new Set(people.map(name => name.toLocaleLowerCase("pt-BR"))).size !== people.length) {
      return message(".error", "Use nomes diferentes para identificar os participantes.");
    }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    message(".error", "");
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const code = makeCode();
        try {
          await request("sorteio_salas", {
            method: "POST", headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ codigo: code, nome: normalizeName(form.elements.room.value) || "Jogo da onça", criador: creator, participantes: people })
          });
          location.href = pageUrl("sala", code);
          return;
        } catch (error) {
          if (error.status !== 409 || attempt === 3) throw error;
        }
      }
    } catch {
      message(".error", "Não foi possível criar a sala. Confira a conexão e tente novamente.");
      submit.disabled = false;
    }
  };
}
function joinRoom() {
  view = "join";
  panel("Entrar na sala", "Digite o código enviado pelo organizador.", `
    <form><label>Código da sala <input name="code" required minlength="8" maxlength="8" autocapitalize="characters" placeholder="Ex.: ABCD2345"></label>
      <p class="error" role="alert"></p><button class="button primary">Entrar →</button></form>`);
  app.querySelector("form").onsubmit = event => {
    event.preventDefault();
    const code = event.currentTarget.elements.code.value.trim().toUpperCase();
    if (!/^[A-Z2-9]{8}$/.test(code)) return message(".error", "Informe um código de oito caracteres.");
    location.href = pageUrl("sala", code);
  };
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    message(".feedback", "Copiado.");
  } catch {
    const field = document.createElement("textarea");
    field.readOnly = true;
    field.value = text;
    const feedback = app.querySelector(".feedback");
    if (feedback) {
      feedback.textContent = "Selecione e copie o texto abaixo.";
      feedback.append(field);
      field.focus(); field.select();
    }
  }
}
function renderRoster() {
  const list = app.querySelector(".roster");
  if (!list || !room) return;
  const used = room.participantes_usados || [];
  const total = room.participantes.length;
  list.innerHTML = `<h2>Participantes</h2>
    <p class="note">${used.length} de ${total} já participaram.</p>
    <ul>${room.participantes.map((name, i) => `<li class="participant">
      <span>${escapeHtml(name)}</span>
      ${used.includes(i + 1) ? '<span class="participated">Já participou</span>' :
        `<button class="text-button" data-index="${i}">Selecionar →</button>`}
    </li>`).join("")}</ul>`;
  list.querySelectorAll("[data-index]").forEach(button => {
    button.onclick = () => confirmName(Number(button.dataset.index));
  });
  if (used.length === total) {
    list.insertAdjacentHTML("beforeend", '<p class="note">Sala concluída. Todos já participaram.</p>');
  }
}
function renderRoom() {
  view = "room";
  selected = null;
  panel(room.nome, "Selecione seu próprio nome para sortear.", `
    <p class="note">Organizador: ${escapeHtml(room.criador || "Não informado")}</p>
    <div class="invite"><strong>${escapeHtml(room.codigo)}</strong>
      <button class="button secondary" id="copy-code">Copiar código</button>
      <button class="button secondary" id="copy-link">Copiar link</button>
    </div><p class="feedback" role="status"></p>
    <section class="roster"></section>`);
  app.querySelector("#copy-code").onclick = () => copy(room.codigo);
  app.querySelector("#copy-link").onclick = () => copy(pageUrl("sala", room.codigo));
  renderRoster();
}
async function refreshRoom() {
  const code = (params.get("sala") || "").toUpperCase();
  if (!/^[A-Z2-9]{8}$/.test(code)) return joinRoom();
  if (refreshing) return;
  refreshing = true;
  try {
    const query = new URLSearchParams({ codigo: "eq." + code, select: "codigo,nome,criador,participantes,participantes_usados" });
    const rows = await request("sorteio_salas?" + query);
    if (!rows.length) {
      if (view !== "room") panel("Sala não encontrada", "Confira o código da sala.", `<a class="button primary" href="${pageUrl("entrar")}">Entrar com código</a>`);
      return;
    }
    const previous = JSON.stringify(room?.participantes_usados);
    room = rows[0];
    if (view === "room") {
      if (previous !== JSON.stringify(room.participantes_usados)) renderRoster();
    } else if (view === "loading" || view === "") renderRoom();
  } catch {
    if (view === "loading" || view === "") {
      panel("Sala indisponível", "Confira sua conexão e tente novamente.", '<div class="stack"><button class="button secondary" id="retry">Tentar novamente</button></div>');
      app.querySelector("#retry").onclick = refreshRoom;
    }
  } finally { refreshing = false; }
}
function confirmName(index) {
  if (view !== "room" || room.participantes_usados.includes(index + 1)) return;
  selected = index;
  view = "confirm";
  panel("Confirmar nome", "Confira se este é o seu nome antes de sortear.", `
    <div class="surprise"><span>Você selecionou</span><strong>${escapeHtml(room.participantes[index])}</strong></div>
    <p class="error" role="alert"></p>
    <div class="stack"><button class="button primary" id="draw">Sortear</button>
    <button class="button secondary" id="cancel">Voltar à lista</button></div>`);
  app.querySelector("#cancel").onclick = renderRoom;
  app.querySelector("#draw").onclick = draw;
}
async function draw() {
  if (view !== "confirm" || selected === null) return;
  const button = app.querySelector("#draw");
  const cancel = app.querySelector("#cancel");
  button.disabled = true; cancel.disabled = true;
  view = "drawing";
  try {
    const target = await request("rpc/sortear_participante", {
      method: "POST", body: JSON.stringify({ p_codigo: room.codigo, p_indice: selected + 1 })
    });
    room.participantes_usados = [...room.participantes_usados, selected + 1];
    view = "result";
    selected = null;
    panel("Seu sorteio", "Guarde o nome antes de finalizar.", `
      <div class="surprise"><span>Você sorteou</span><strong tabindex="-1" id="drawn-name">${escapeHtml(target)}</strong></div>
      <div class="stack">
        <button class="button primary" id="finish">Finalizar e sair</button>
        <section class="finish-confirm" hidden aria-labelledby="finish-question">
          <h2 id="finish-question" tabindex="-1">Você conseguiu ler o nome?</h2>
          <div class="actions">
            <button class="button primary" id="confirm-finish">Sim</button>
            <button class="button secondary" id="keep-reading">Não</button>
          </div>
        </section>
      </div>`);
    const finish = app.querySelector("#finish");
    const confirmation = app.querySelector(".finish-confirm");
    finish.onclick = () => {
      finish.hidden = true;
      confirmation.hidden = false;
      app.querySelector("#finish-question").focus();
    };
    app.querySelector("#keep-reading").onclick = () => {
      confirmation.hidden = true;
      finish.hidden = false;
      app.querySelector("#drawn-name").focus();
    };
    app.querySelector("#confirm-finish").onclick = async () => {
      renderRoom();
      await refreshRoom();
    };
  } catch (error) {
    view = "confirm";
    button.disabled = false; cancel.disabled = false;
    if (error.message.includes("JA_PARTICIPOU")) {
      renderRoom();
      await refreshRoom();
      message(".feedback", "Este nome já participou.");
    } else {
      message(".error", "Não foi possível confirmar o sorteio. Volte à lista para conferir a participação.");
    }
  }
}
// Ao sair da página, o resultado exibido deixa de ficar no documento.
window.addEventListener("pagehide", () => {
  if (view === "result") app.replaceChildren();
});
window.addEventListener("pageshow", event => {
  if (event.persisted && page === "sala") location.reload();
});
if (page === "criar") createRoom();
else if (page === "entrar") joinRoom();
else if (page === "sala") {
  view = "loading";
  panel("Sala", "Carregando a lista…", "");
  refreshRoom();
  setInterval(() => { if (view === "room") refreshRoom(); }, 5000);
} else home();
