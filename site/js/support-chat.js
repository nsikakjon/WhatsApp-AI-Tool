// yarnOga support chat: the button in the corner of every page. Questions go to
// the same yarnOga support AI as the WhatsApp line (app.yarnoga.com/tools/support-chat);
// plan prices come from the database. "Talk to a person" sends the visitor's
// details to the yarnOga team. If the chat is switched off, it offers WhatsApp and email.
(function () {
  if (!window.fetch || document.querySelector(".sc-launch")) return;
  var API = "https://app.yarnoga.com/tools/support-chat";
  var WA = "2347048971600";
  var EMAIL = "support@yarnoga.com";
  var KEY = "yarnoga-support-chat";
  var fr = document.documentElement.lang === "fr";
  var t = fr
    ? {
        open: "Aide", title: "Support yarnOga", sub: "Réponses à toute heure. Une personne reprend ce que l'assistant ne peut pas régler.",
        hello: "Bonjour, ici le support yarnOga. Demandez-moi ce que yarnOga peut faire pour votre entreprise, combien il coûte, ou comment régler un souci avec votre assistant.",
        chips: ["Que fait yarnOga pour ma boutique ?", "Combien coûtent les forfaits ?", "Mon assistant ne répond plus", "Parler à une personne"],
        place: "Écrivez votre question", send: "Envoyer", wa: "Continuer sur WhatsApp", openWa: "Ouvrir WhatsApp", person: "Parler à une personne",
        name: "Votre nom", contact: "Numéro WhatsApp ou e-mail", need: "De quoi avez-vous besoin ?", sendTeam: "Envoyer à l'équipe", cancel: "Annuler",
        off: "Le chat se repose pour le moment. Écrivez-nous sur WhatsApp ou par e-mail et l'équipe yarnOga vous répondra.",
        oops: "Je n'ai pas pu envoyer cela. Réessayez, ou continuez sur WhatsApp.", close: "Fermer"
      }
    : {
        open: "Help", title: "yarnOga support", sub: "Answers any time, day or night. A person picks up anything it can't sort out.",
        hello: "Hi, this is yarnOga support. Ask me what yarnOga can do for your business, what it costs, or how to fix something with your assistant.",
        chips: ["What can it do for my shop?", "How much are the plans?", "My assistant stopped replying", "Talk to a person"],
        place: "Type your question", send: "Send", wa: "Continue on WhatsApp", openWa: "Open WhatsApp", person: "Talk to a person",
        name: "Your name", contact: "WhatsApp number or email", need: "What do you need help with?", sendTeam: "Send to the team", cancel: "Cancel",
        off: "The chat is resting right now. Message us on WhatsApp or by email and the yarnOga team will get back to you.",
        oops: "That didn't send. Try again, or continue on WhatsApp.", close: "Close"
      };

  var state = load() || { log: [] };
  var live = null; // null until checked, then true or false
  var busy = false;

  function load() {
    try { return JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { return null; }
  }
  function save() {
    try { sessionStorage.setItem(KEY, JSON.stringify({ log: state.log.slice(-30) })); } catch (e) {}
  }
  function waLink(text) {
    return "https://wa.me/" + WA + (text ? "?text=" + encodeURIComponent(text) : "");
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  // WhatsApp-style *bold* and line breaks, everything else as plain text.
  function rich(node, text) {
    String(text).split(/(\*[^*\n]+\*)/).forEach(function (part) {
      if (/^\*[^*\n]+\*$/.test(part)) node.appendChild(el("b", null, part.slice(1, -1)));
      else part.split("\n").forEach(function (line, i) {
        if (i) node.appendChild(document.createElement("br"));
        if (line) node.appendChild(document.createTextNode(line));
      });
    });
  }

  var icon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 6.5a1.5 1.5 0 1 0 0 .01Zm5 0a1.5 1.5 0 1 0 0 .01Zm5 0a1.5 1.5 0 1 0 0 .01Z"/></svg>';
  var waIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>';

  var launch = el("button", "sc-launch");
  launch.type = "button";
  launch.setAttribute("aria-expanded", "false");
  launch.setAttribute("aria-controls", "sc-panel");
  launch.setAttribute("aria-label", t.title);
  launch.innerHTML = icon + '<span class="lbl"></span>';
  launch.querySelector(".lbl").textContent = t.open;

  var panel = el("section", "sc-panel");
  panel.id = "sc-panel";
  panel.hidden = true;
  panel.setAttribute("aria-label", t.title);
  var head = el("header", "sc-head");
  var titles = el("div");
  titles.appendChild(el("p", "sc-title", t.title));
  titles.appendChild(el("p", "sc-sub", t.sub));
  var close = el("button", "sc-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", t.close);
  head.appendChild(titles);
  head.appendChild(close);

  var log = el("div", "sc-log");
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");
  var chips = el("div", "sc-chips");
  t.chips.forEach(function (c, i) {
    var b = el("button", "sc-chip", c);
    b.type = "button";
    b.onclick = function () { i === 3 ? showForm("") : ask(c); };
    chips.appendChild(b);
  });

  var form = el("form", "sc-input");
  var box = el("textarea");
  box.rows = 1;
  box.maxLength = 1000;
  box.placeholder = t.place;
  box.setAttribute("aria-label", t.place);
  var send = el("button", "sc-send");
  send.type = "submit";
  send.setAttribute("aria-label", t.send);
  send.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 20.5 21 12 3 3.5l2.6 7.1L14 12l-8.4 1.4Z"/></svg>';
  form.appendChild(box);
  form.appendChild(send);

  var foot = el("div", "sc-foot");
  var wa = el("a", null);
  wa.href = waLink("Hi yarnOga, I need help");
  wa.target = "_blank";
  wa.rel = "noopener";
  wa.innerHTML = waIcon;
  wa.appendChild(document.createTextNode(t.wa));
  var mail = el("a", null, EMAIL);
  mail.href = "mailto:" + EMAIL;
  foot.appendChild(wa);
  foot.appendChild(mail);

  panel.appendChild(head);
  panel.appendChild(log);
  panel.appendChild(chips);
  panel.appendChild(form);
  panel.appendChild(foot);
  document.body.appendChild(panel);
  document.body.appendChild(launch);

  function bubble(from, text, extra) {
    var b = el("div", "sc-msg " + (from === "me" ? "sc-me" : "sc-us"));
    rich(b, text);
    if (extra && extra.whatsapp) {
      var a = el("a", "btn btn-neon btn-sm sc-act");
      a.href = waLink(extra.whatsapp);
      a.target = "_blank";
      a.rel = "noopener";
      a.innerHTML = waIcon;
      a.appendChild(document.createTextNode(t.openWa));
      b.appendChild(a);
    }
    if (extra && extra.team) {
      var p = el("button", "btn btn-dark btn-sm sc-act", t.person);
      p.type = "button";
      p.onclick = function () { showForm(lastQuestion()); };
      b.appendChild(p);
    }
    log.appendChild(b);
    log.scrollTop = log.scrollHeight;
    return b;
  }
  function add(from, text, extra) {
    state.log.push({ from: from, text: text, whatsapp: extra && extra.whatsapp, team: extra && extra.team });
    save();
    bubble(from, text, extra);
  }
  function lastQuestion() {
    for (var i = state.log.length - 1; i >= 0; i--) if (state.log[i].from === "me") return state.log[i].text;
    return "";
  }
  function history() {
    return state.log.slice(-8).map(function (m) { return { from: m.from, text: m.text }; });
  }
  function render() {
    log.textContent = "";
    bubble("us", live === false ? t.off : t.hello);
    state.log.forEach(function (m) { bubble(m.from, m.text, m); });
    chips.hidden = live === false || state.log.length > 0;
    form.hidden = live === false;
  }

  function post(path, body) {
    body.website = "";
    return fetch(API + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); });
  }

  function ask(text) {
    text = text.trim();
    if (!text || busy) return;
    var earlier = history();
    add("me", text);
    chips.hidden = true;
    busy = true;
    send.disabled = true;
    var typing = el("div", "sc-msg sc-us sc-typing");
    typing.innerHTML = "<i></i><i></i><i></i>";
    log.appendChild(typing);
    log.scrollTop = log.scrollHeight;
    post("", { message: text, history: earlier })
      .then(function (res) {
        if (!res.ok || !res.body.text) throw new Error(res.body.error || "failed");
        add("us", res.body.text, res.body);
      })
      .catch(function () { bubble("us", t.oops, { whatsapp: text }); })
      .then(function () {
        typing.remove();
        busy = false;
        send.disabled = false;
      });
  }

  function showForm(need) {
    if (log.querySelector(".sc-form")) return;
    var f = el("form", "sc-msg sc-us sc-form");
    var fields = [["name", t.name, "input"], ["contact", t.contact, "input"], ["message", t.need, "textarea"]];
    var inputs = {};
    fields.forEach(function (d) {
      var l = el("label", null, d[1]);
      var i = el(d[2]);
      i.name = d[0];
      i.required = true;
      i.maxLength = d[0] === "message" ? 1000 : 120;
      if (d[0] === "message") { i.rows = 3; i.value = need; }
      if (d[0] === "name") i.autocomplete = "name";
      l.appendChild(i);
      f.appendChild(l);
      inputs[d[0]] = i;
    });
    var err = el("p", "sc-err");
    var row = el("div", "sc-row");
    var go = el("button", "btn btn-neon btn-sm", t.sendTeam);
    go.type = "submit";
    var no = el("button", "btn btn-dark btn-sm", t.cancel);
    no.type = "button";
    no.onclick = function () { f.remove(); };
    row.appendChild(go);
    row.appendChild(no);
    f.appendChild(err);
    f.appendChild(row);
    f.onsubmit = function (e) {
      e.preventDefault();
      go.disabled = true;
      err.textContent = "";
      post("/handoff", { name: inputs.name.value, contact: inputs.contact.value, message: inputs.message.value, history: history() })
        .then(function (res) {
          if (!res.ok) { err.textContent = res.body.error || t.oops; go.disabled = false; return; }
          f.remove();
          add("us", res.body.text);
        })
        .catch(function () { err.textContent = t.oops; go.disabled = false; });
    };
    log.appendChild(f);
    log.scrollTop = log.scrollHeight;
    inputs.name.focus();
  }

  function toggle(open) {
    panel.hidden = !open;
    launch.setAttribute("aria-expanded", String(open));
    launch.classList.toggle("is-open", open);
    if (!open) return launch.focus();
    if (live === null) {
      fetch(API).then(function (r) { live = r.ok; }).catch(function () { live = false; }).then(render);
      render();
    }
    if (!form.hidden) box.focus();
    if (window.gtag) window.gtag("event", "support_chat_open");
  }

  launch.onclick = function () { toggle(panel.hidden); };
  close.onclick = function () { toggle(false); };
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) toggle(false); });
  form.onsubmit = function (e) {
    e.preventDefault();
    var text = box.value;
    box.value = "";
    ask(text);
  };
  box.onkeydown = function (e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.onsubmit(e); }
  };
})();
