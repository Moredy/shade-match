/* Shade Match (carregador leve). Valida a configuracao do bloco, decora o seletor
 * de tons do tema e so baixa o restante (shade-match-app.js) quando o cliente
 * demonstra interesse. */
(function () {
  "use strict";

  var appPromise = null;
  function loadApp(src) {
    if (window.ShadeMatch) return Promise.resolve(window.ShadeMatch);
    if (!appPromise) {
      appPromise = new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        s.src = src;
        s.async = true;
        s.onload = function () { window.ShadeMatch ? resolve(window.ShadeMatch) : reject(new Error("load")); };
        s.onerror = function () { appPromise = null; reject(new Error("load")); };
        document.head.appendChild(s);
      });
    }
    return appPromise;
  }

  function norm(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  // Mapa "nome normalizado do tom" -> "#HEX", so com tons que existem como variante.
  function shadeMap(cfg) {
    var map = {};
    String(cfg.shades || "").split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\s*(.+?)\s*[=:]\s*#?([0-9a-fA-F]{6})\s*$/);
      if (!m) return;
      var name = norm(m[1]);
      var hit = cfg.variants.some(function (v) {
        return norm(v.title) === name || (v.options || []).some(function (o) { return norm(o) === name; });
      });
      if (hit) map[name] = "#" + m[2];
    });
    return map;
  }

  /* ---------- integracao com o seletor de variantes do tema ---------- */
  function ownText(node) {
    var t = "";
    for (var i = 0; i < node.childNodes.length; i++) {
      if (node.childNodes[i].nodeType === 3) t += node.childNodes[i].nodeValue;
    }
    return t.trim();
  }
  var OPT = "label, button, [role='radio'], [role='option']";
  // Rotulos/botoes do tema cujo texto proprio e o nome de um tom.
  function shadeNodes(scope, map) {
    var out = [];
    var els = scope.querySelectorAll("label, label span, button, button span, [role='radio'], [role='option'], .sm-vh");
    for (var i = 0; i < els.length; i++) {
      var n = els[i];
      if (n.closest(".sm-widget, .sm-modal, select")) continue;
      var name = n.classList.contains("sm-vh") ? n.textContent.trim() : ownText(n);
      var hex = map[norm(name)];
      if (!hex) continue;
      if (n.classList.contains("sm-vh")) n = n.parentNode;
      out.push({ node: n, target: n.closest(OPT) || n, hex: hex, name: name });
    }
    return out;
  }
  function makeDot(hex) {
    var dot = document.createElement("span");
    dot.className = "sm-vdot";
    dot.setAttribute("aria-hidden", "true");
    dot.style.background = hex;
    return dot;
  }
  function isSelected(el) {
    if (el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true") return true;
    var input = el.htmlFor ? document.getElementById(el.htmlFor) : el.querySelector("input");
    return !!(input && input.checked);
  }
  // mode: "dot_text" = bolinha + nome; "swatch" = so bolinha (nome em dica e ao lado da opcao).
  function paintOptions(nodes, mode) {
    nodes.forEach(function (x) {
      if (mode === "swatch") {
        var t = x.target;
        if (!t.classList.contains("sm-swatch-mode")) {
          t.classList.add("sm-swatch-mode");
          t.title = x.name;
          // Esconde so visualmente o nome (continua disponivel para leitores de tela).
          for (var i = x.node.childNodes.length - 1; i >= 0; i--) {
            var c = x.node.childNodes[i];
            if (c.nodeType === 3 && c.nodeValue.trim()) {
              var vh = document.createElement("span");
              vh.className = "sm-vh";
              vh.textContent = c.nodeValue;
              x.node.replaceChild(vh, c);
            }
          }
          t.insertBefore(makeDot(x.hex), t.firstChild);
        }
        t.classList.toggle("sm-is-selected", isSelected(t));
      } else if (!x.node.querySelector(".sm-vdot")) {
        x.node.insertBefore(makeDot(x.hex), x.node.firstChild);
      }
    });
  }
  // Mostra o tom escolhido ao lado do nome da opcao: "Tom: Tom 3".
  function showSelectedName(nodes) {
    if (!nodes.length) return;
    var group = nodes[0].node.closest("fieldset");
    var legend = group && group.querySelector("legend");
    if (!legend) return;
    var sel = nodes.filter(function (x) { return isSelected(x.target); })[0];
    var val = legend.querySelector(".sm-legend-value");
    if (!val) {
      val = document.createElement("span");
      val.className = "sm-legend-value";
      legend.insertBefore(val, legend.querySelector("[data-sm-open]"));
    }
    var text = sel ? ": " + sel.name : "";
    // So escreve se mudou: escrever sempre dispararia o observer em loop.
    if (val.textContent !== text) val.textContent = text;
  }
  // Coloca o link na linha do nome da opcao ("Tom"), a direita. Devolve false se nao achar.
  function placeTrigger(trigger, nodes) {
    if (!nodes.length) return false;
    var group = nodes[0].node.closest("fieldset");
    var legend = group && group.querySelector("legend");
    if (!legend) return false;
    if (trigger.parentNode !== legend) {
      legend.classList.add("sm-legend-row");
      legend.appendChild(trigger);
    }
    return true;
  }

  // Os temas re-renderizam o seletor ao trocar de variante; o observer reaplica tudo.
  function watchPicker(root, map, cfg, trigger) {
    var scope = root.closest(".shopify-section") || document.body;
    var pending = false;
    var mode = cfg.variantDisplay || "swatch";
    function apply() {
      var nodes = shadeNodes(scope, map);
      if (mode !== "none") paintOptions(nodes, mode);
      if (cfg.placement === "auto" && trigger) {
        var placed = placeTrigger(trigger, nodes);
        if (!placed && !root.contains(trigger)) root.insertBefore(trigger, root.firstChild);
      }
      if (mode === "swatch") showSelectedName(nodes);
    }
    apply();
    // Alguns temas trocam a variante sem redesenhar o seletor.
    scope.addEventListener("change", function () { requestAnimationFrame(apply); });
    new MutationObserver(function () {
      if (pending) return;
      pending = true;
      requestAnimationFrame(function () { pending = false; apply(); });
    }).observe(scope, { childList: true, subtree: true });
  }

  function init(root) {
    if (root.dataset.smReady) return;
    root.dataset.smReady = "1";
    var cfgEl = root.querySelector("[data-sm-config]");
    var btn = root.querySelector("[data-sm-open]");
    if (!cfgEl || !btn) return;
    var cfg;
    try { cfg = JSON.parse(cfgEl.textContent); } catch (e) { return; }

    var map = shadeMap(cfg);
    var ready = Object.keys(map).length >= 2;

    if (!ready) {
      if (window.Shopify && window.Shopify.designMode) {
        var w = root.querySelector("[data-sm-warning]");
        w.textContent = "Shade Match: configure pelo menos 2 variantes em \"Cor de cada variante\". " +
          "Os nomes precisam ser iguais aos das variantes deste produto (" +
          cfg.variants.slice(0, 4).map(function (v) { return v.title; }).join(", ") + "...).";
        w.hidden = false;
        btn.hidden = true;
      } else {
        root.hidden = true;
      }
      if (Object.keys(map).length) watchPicker(root, map, { variantDisplay: cfg.variantDisplay }, null);
      return;
    }

    // No editor do tema, avisa o lojista sobre variantes sem cor (elas ficariam sem bolinha).
    if (window.Shopify && window.Shopify.designMode) {
      var missing = cfg.variants.filter(function (v) {
        return !map[norm(v.title)] && !(v.options || []).some(function (o) { return map[norm(o)]; });
      }).map(function (v) { return v.title; });
      if (missing.length) {
        var mw = root.querySelector("[data-sm-warning]");
        mw.textContent = "Shade Match: estas variantes estão sem cor em \"Cor de cada variante\": " +
          missing.slice(0, 8).join(", ") + (missing.length > 8 ? "…" : "") + ".";
        mw.hidden = false;
      }
    }

    watchPicker(root, map, cfg, btn);

    var src = root.getAttribute("data-sm-app");
    // Comeca a baixar assim que o cliente encosta no link, para abrir sem espera.
    ["pointerenter", "touchstart", "focus"].forEach(function (ev) {
      btn.addEventListener(ev, function () { loadApp(src).catch(function () {}); }, { once: true, passive: true });
    });
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      btn.setAttribute("aria-busy", "true");
      loadApp(src).then(function (app) {
        btn.removeAttribute("aria-busy");
        app.open(cfg, root);
      }).catch(function () {
        btn.removeAttribute("aria-busy");
        alert("Não foi possível abrir o Shade Match. Verifique sua conexão e tente novamente.");
      });
    });
  }

  function initAll() { document.querySelectorAll("[data-sm-widget]").forEach(init); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initAll);
  else initAll();
  // O editor de temas recarrega blocos sem recarregar a pagina.
  document.addEventListener("shopify:section:load", initAll);
  document.addEventListener("shopify:block:select", initAll);
})();
