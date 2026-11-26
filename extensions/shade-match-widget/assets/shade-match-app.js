/* Shade Match (carregado sob demanda): camera, analise da pele e recomendacao.
 * Toda a analise roda no navegador; a imagem nunca sai do aparelho. */
(function () {
  "use strict";

  // Quanto o tom ideal deve ficar mais claro (+) ou mais escuro (-) que a pele, em L* (CIELAB).
  var L_OFFSET = { base: 0, corretivo: 7, contorno: -18 };

  // Oval guia, em fração do quadro. Os mesmos valores desenham o oval e definem onde a pele é amostrada.
  var OVAL = { cx: 0.5, cy: 0.46, ry: 0.3 };

  /* ---------------- cor ---------------- */
  function hexToRgb(hex) {
    var h = hex.replace("#", "");
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function rgbToHex(rgb) {
    return "#" + rgb.map(function (c) {
      var v = Math.max(0, Math.min(255, Math.round(c)));
      return (v < 16 ? "0" : "") + v.toString(16);
    }).join("").toUpperCase();
  }
  function rgbToLab(rgb) {
    function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    var r = lin(rgb[0]), g = lin(rgb[1]), b = lin(rgb[2]);
    var x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    var y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    var z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    function f(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
    var fx = f(x), fy = f(y), fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function labToRgb(lab) {
    var fy = (lab[0] + 16) / 116, fx = fy + lab[1] / 500, fz = fy - lab[2] / 200;
    function inv(t) { var t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787; }
    var x = inv(fx) * 0.95047, y = inv(fy), z = inv(fz) * 1.08883;
    var r = 3.2406 * x - 1.5372 * y - 0.4986 * z;
    var g = -0.9689 * x + 1.8758 * y + 0.0415 * z;
    var b = 0.0557 * x - 0.204 * y + 1.057 * z;
    function gam(c) { return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(c, 0), 1 / 2.4) - 0.055; }
    return [255 * gam(r), 255 * gam(g), 255 * gam(b)];
  }
  function rad(d) { return (d * Math.PI) / 180; }
  function ciede2000(l1, l2) {
    var L1 = l1[0], a1 = l1[1], b1 = l1[2], L2 = l2[0], a2 = l2[1], b2 = l2[2];
    var C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2;
    var G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
    var a1p = (1 + G) * a1, a2p = (1 + G) * a2;
    var C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
    var h1p = ((Math.atan2(b1, a1p) * 180) / Math.PI + 360) % 360;
    var h2p = ((Math.atan2(b2, a2p) * 180) / Math.PI + 360) % 360;
    var dLp = L2 - L1, dCp = C2p - C1p, dhp = h2p - h1p;
    if (C1p * C2p === 0) dhp = 0; else if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360;
    var dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
    var Lpm = (L1 + L2) / 2, Cpm = (C1p + C2p) / 2, hpm;
    if (C1p * C2p === 0) hpm = h1p + h2p;
    else if (Math.abs(h1p - h2p) <= 180) hpm = (h1p + h2p) / 2;
    else hpm = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
    var T = 1 - 0.17 * Math.cos(rad(hpm - 30)) + 0.24 * Math.cos(rad(2 * hpm)) +
      0.32 * Math.cos(rad(3 * hpm + 6)) - 0.2 * Math.cos(rad(4 * hpm - 63));
    var dTheta = 30 * Math.exp(-Math.pow((hpm - 275) / 25, 2));
    var Rc = 2 * Math.sqrt(Math.pow(Cpm, 7) / (Math.pow(Cpm, 7) + Math.pow(25, 7)));
    var Sl = 1 + (0.015 * Math.pow(Lpm - 50, 2)) / Math.sqrt(20 + Math.pow(Lpm - 50, 2));
    var Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T;
    var Rt = -Math.sin(rad(2 * dTheta)) * Rc;
    return Math.sqrt(Math.pow(dLp / Sl, 2) + Math.pow(dCp / Sc, 2) + Math.pow(dHp / Sh, 2) + Rt * (dCp / Sc) * (dHp / Sh));
  }

  /* ---------------- configuracao ---------------- */
  function norm(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
  }
  function buildShades(cfg) {
    var lines = String(cfg.shades || "").split(/\r?\n/);
    var shades = [];
    lines.forEach(function (line) {
      var m = line.match(/^\s*(.+?)\s*[=:]\s*#?([0-9a-fA-F]{6})\s*$/);
      if (!m) return;
      var name = norm(m[1]);
      var variant = cfg.variants.find(function (v) {
        return norm(v.title) === name || (v.options || []).some(function (o) { return norm(o) === name; });
      });
      if (variant) shades.push({ variant: variant, hex: "#" + m[2].toUpperCase(), lab: rgbToLab(hexToRgb(m[2])) });
    });
    return shades;
  }

  /* ---------------- analise da pele ---------------- */
  // Regioes (relativas ao oval) onde a pele costuma estar limpa: bochechas e testa.
  var REGIONS = [
    { dx: -0.45, dy: 0.18, r: 0.2 },
    { dx: 0.45, dy: 0.18, r: 0.2 },
    { dx: 0, dy: -0.55, r: 0.17 }
  ];

  function isSkin(r, g, b) {
    var y = 0.299 * r + 0.587 * g + 0.114 * b;
    var cr = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b;
    var cb = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b;
    // Limite inferior de luminancia baixo de proposito, para nao descartar peles muito escuras.
    return y > 12 && y < 250 && cr > 133 && cr < 180 && cb > 77 && cb < 135;
  }
  function median(arr) {
    arr.sort(function (a, b) { return a - b; });
    return arr[Math.floor(arr.length / 2)];
  }

  function analyzeCanvas(canvas) {
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    var W = canvas.width, H = canvas.height;
    var ry = OVAL.ry * H, rx = ry * 0.75, cx = OVAL.cx * W, cy = OVAL.cy * H;
    var R = [], G = [], B = [], total = 0, clipped = 0;

    // Luz avaliada pela foto inteira, nao pela pele: pele escura bem iluminada nao pode ser confundida com foto escura.
    var full = ctx.getImageData(0, 0, W, H).data, frameSum = 0, frameN = 0;
    for (var q = 0; q < full.length; q += 4 * 16) {
      frameSum += 0.299 * full[q] + 0.587 * full[q + 1] + 0.114 * full[q + 2];
      frameN++;
    }
    var frameLum = frameN ? frameSum / frameN : 0;

    REGIONS.forEach(function (reg) {
      var px = cx + reg.dx * rx, py = cy + reg.dy * ry, pr = reg.r * rx;
      var x0 = Math.max(0, Math.floor(px - pr)), y0 = Math.max(0, Math.floor(py - pr));
      var size = Math.ceil(pr * 2);
      var w = Math.min(size, W - x0), h = Math.min(size, H - y0);
      if (w <= 0 || h <= 0) return;
      var data = ctx.getImageData(x0, y0, w, h).data;
      for (var j = 0; j < h; j += 2) {
        for (var i = 0; i < w; i += 2) {
          var ddx = x0 + i - px, ddy = y0 + j - py;
          if (ddx * ddx + ddy * ddy > pr * pr) continue;
          var k = (j * w + i) * 4, r = data[k], g = data[k + 1], b = data[k + 2];
          total++;
          if (r >= 250 || g >= 250 || b >= 250) clipped++;
          if (isSkin(r, g, b)) { R.push(r); G.push(g); B.push(b); }
        }
      }
    });

    if (!total) return { error: "Não foi possível ler a imagem. Tente novamente." };
    if (frameLum < 28) return { error: "Está escuro demais. Procure um lugar com mais luz (de preferência luz natural, de frente para uma janela)." };
    if (R.length / total < 0.25 && clipped / total > 0.3) return { error: "Tem luz forte demais batendo no rosto. Saia do sol direto ou afaste-se da lâmpada e tente de novo." };
    if (R.length / total < 0.25) return { error: "Não consegui identificar sua pele. Encaixe o rosto dentro do oval, sem óculos ou cabelo cobrindo as bochechas." };

    var skin = [median(R), median(G), median(B)];
    var warn = null;
    if (frameLum < 55) warn = "A luz está um pouco fraca; o resultado pode ficar mais escuro que o real.";
    else if (clipped / total > 0.2) warn = "A luz está muito forte no rosto; o resultado pode ficar mais claro que o real.";
    return { skin: skin, warn: warn };
  }

  function recommend(skinRgb, shades, type) {
    var skinLab = rgbToLab(skinRgb);
    var target = [skinLab[0] + (L_OFFSET[type] || 0), skinLab[1], skinLab[2]];
    var ranked = shades.map(function (s) {
      return { shade: s, dist: ciede2000(target, s.lab) };
    }).sort(function (a, b) { return a.dist - b.dist; });
    return { skinHex: rgbToHex(skinRgb), targetHex: rgbToHex(labToRgb(target)), ranked: ranked };
  }

  /* ---------------- interface ---------------- */
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") node.textContent = attrs[k];
      else if (k === "style") node.setAttribute("style", attrs[k]);
      else if (k.indexOf("on") === 0) node.addEventListener(k.slice(2), attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) node.appendChild(c); });
    return node;
  }

  /* ---------- estilo do tema ----------
   * Le o botao de compra da loja e as cores da pagina para o modal e o aviso
   * ficarem com a identidade de cada tema, sem configuracao. */
  function parseColor(s) {
    var m = String(s || "").match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/);
    if (!m) return null;
    var a = m[4] === undefined ? 1 : (m[4].indexOf("%") > 0 ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return [+m[1], +m[2], +m[3], a];
  }
  function lum(c) {
    function ch(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2]);
  }
  function contrast(a, b) {
    var x = lum(a), y = lum(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function css(c) { return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")"; }

  // Primeiro fundo opaco subindo a partir do widget (respeita esquemas de cor por secao).
  function pageBackground(node) {
    for (var n = node; n && n.nodeType === 1; n = n.parentElement) {
      var c = parseColor(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0.5) return c;
    }
    return [255, 255, 255, 1];
  }

  var BUTTONS = [
    "button[name='add']", ".shopify-payment-button__button--unbranded", ".product-form__submit",
    "form[action*='/cart/add'] [type='submit']", ".button--primary", ".btn--primary", ".button", ".btn"
  ];

  function themeStyle(root) {
    var base = root && root.isConnected ? root : document.body;
    var scope = base.closest(".shopify-section") || document;
    var bg = pageBackground(base);
    var fg = parseColor(getComputedStyle(base).color) || [26, 26, 26, 1];
    if (contrast(bg, fg) < 3) { bg = [255, 255, 255, 1]; fg = [26, 26, 26, 1]; }
    var t = { "d-bg": css(bg), "d-fg": css(fg), "p-bg": css(fg), "p-fg": css(bg) };

    // Botao preenchido e visivel sobre o fundo da pagina; botoes so contornados sao ignorados.
    var pick = null;
    for (var i = 0; i < BUTTONS.length && !pick; i++) {
      var list = [].slice.call(scope.querySelectorAll(BUTTONS[i]));
      if (scope !== document) list = list.concat([].slice.call(document.querySelectorAll(BUTTONS[i])));
      for (var j = 0; j < list.length; j++) {
        if (list[j].closest(".sm-modal, .sm-widget, .sm-toast")) continue;
        var cs = getComputedStyle(list[j]), b = parseColor(cs.backgroundColor), f = parseColor(cs.color);
        if (b && f && b[3] > 0.5 && contrast(b, bg) > 1.6 && contrast(b, f) >= 3) { pick = cs; break; }
      }
    }
    if (pick) {
      t["p-bg"] = pick.backgroundColor;
      t["p-fg"] = pick.color;
      t["p-radius"] = pick.borderTopLeftRadius || pick.borderRadius;
      t["p-weight"] = pick.fontWeight;
      t["p-spacing"] = pick.letterSpacing;
      t["p-transform"] = pick.textTransform;
      t["font"] = pick.fontFamily;
      t["p-border"] = parseFloat(pick.borderTopWidth) > 0
        ? pick.borderTopWidth + " " + pick.borderTopStyle + " " + pick.borderTopColor
        : "1px solid " + pick.backgroundColor;
    } else {
      t["font"] = getComputedStyle(base).fontFamily;
    }
    return t;
  }
  function applyTheme(node, t) {
    Object.keys(t).forEach(function (k) { if (t[k]) node.style.setProperty("--sm-" + k, t[k]); });
  }

  /* ---------- aplicar o resultado na pagina do produto ---------- */
  function outside(n) { return !n.closest(".sm-modal, .sm-widget"); }

  // Seleciona um valor de opcao no seletor do tema. Tenta radio, depois select, depois rotulo/botao.
  function selectOption(scope, value) {
    var target = norm(value), i, list;
    list = scope.querySelectorAll("input[type='radio']");
    for (i = 0; i < list.length; i++) {
      if (outside(list[i]) && norm(list[i].value) === target) {
        if (!list[i].checked) list[i].click();
        return true;
      }
    }
    list = scope.querySelectorAll("select");
    for (i = 0; i < list.length; i++) {
      if (!outside(list[i])) continue;
      var opts = list[i].options;
      for (var j = 0; j < opts.length; j++) {
        if (norm(opts[j].value) === target || norm(opts[j].text) === target) {
          if (list[i].value !== opts[j].value) {
            list[i].value = opts[j].value;
            list[i].dispatchEvent(new Event("change", { bubbles: true }));
          }
          return true;
        }
      }
    }
    list = scope.querySelectorAll("label, button, [role='radio'], [role='option']");
    for (i = 0; i < list.length; i++) {
      var n = list[i];
      if (outside(n) && (norm(n.title) === target || norm(n.textContent) === target)) { n.click(); return true; }
    }
    return false;
  }

  // Devolve false quando nao achou o seletor e recarregou a pagina com a variante.
  function selectVariant(v, scope) {
    var values = v.options && v.options.length ? v.options : [v.title];
    var ok = values.every(function (val) { return selectOption(scope, val); });
    if (ok) return true;
    var url = new URL(window.location.href);
    url.searchParams.set("variant", v.id);
    window.location.href = url.toString();
    return false;
  }

  var toastTimer = null;
  function showToast(hex, v, warn, root) {
    var old = document.querySelector(".sm-toast");
    if (old) old.remove();
    clearTimeout(toastTimer);
    var msg = el("div", { class: "sm-toast-text" }, [
      el("strong", { text: v.title }),
      document.createTextNode(v.available ? " foi selecionado para você" : " é o seu tom ideal, mas está esgotado no momento"),
      warn ? el("small", { text: warn }) : null
    ]);
    var toast = el("div", { class: "sm-toast", role: "status", "aria-live": "polite" }, [
      el("span", { class: "sm-toast-dot", style: "background:" + hex, "aria-hidden": "true" }),
      msg,
      el("button", { class: "sm-toast-close", type: "button", "aria-label": "Fechar aviso", text: "×", onclick: hide })
    ]);
    function hide() {
      toast.classList.add("sm-toast--out");
      setTimeout(function () { toast.remove(); }, 200);
    }
    applyTheme(toast, themeStyle(root));
    document.body.appendChild(toast);
    toastTimer = setTimeout(hide, warn ? 7000 : 5000);
  }

  function openModal(cfg, shades, root) {
    var stream = null;
    var lastFocus = document.activeElement;
    var body = el("div");
    var dialog = el("div", { class: "sm-dialog", role: "dialog", "aria-modal": "true", "aria-label": "Descubra seu tom" }, [
      el("button", { class: "sm-close", type: "button", "aria-label": "Fechar", text: "×", onclick: close }),
      body
    ]);
    var modal = el("div", { class: "sm-modal", onclick: function (e) { if (e.target === modal) close(); } }, [dialog]);
    applyTheme(modal, themeStyle(root));
    document.body.appendChild(modal);
    var prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);

    function onKey(e) { if (e.key === "Escape") close(); }
    function stopCamera() {
      if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    }
    function close() {
      stopCamera();
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = prevOverflow;
      modal.remove();
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }
    function render(nodes) {
      body.innerHTML = "";
      nodes.forEach(function (n) { if (n) body.appendChild(n); });
    }

    // O palco tem proporcao fixa 3:4 desde o inicio, para o modal nao mudar de tamanho
    // quando a camera liga. A foto e recortada nessa mesma proporcao antes da analise,
    // assim o oval desenhado coincide com a area analisada.
    var STAGE_W = 300, STAGE_H = 400;
    function cropToStage(src, sw0, sh0) {
      var ar = STAGE_W / STAGE_H, sx = 0, sy = 0, sw = sw0, sh = sh0;
      if (sw0 / sh0 > ar) { sw = sh0 * ar; sx = (sw0 - sw) / 2; } else { sh = sw0 / ar; sy = (sh0 - sh) / 2; }
      var c = document.createElement("canvas");
      c.width = Math.round(Math.min(720, sw));
      c.height = Math.round(c.width / ar);
      c.getContext("2d").drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
      return c;
    }

    var fileInput = el("input", { type: "file", accept: "image/*", capture: "user", style: "display:none" });
    fileInput.addEventListener("change", function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      var img = new Image();
      img.onload = function () {
        var c = cropToStage(img, img.naturalWidth, img.naturalHeight);
        URL.revokeObjectURL(img.src);
        runAnalysis(c, false);
      };
      img.onerror = function () { showError("Não foi possível abrir essa imagem. Tente outra foto (JPG ou PNG)."); };
      img.src = URL.createObjectURL(f);
      fileInput.value = "";
    });
    modal.appendChild(fileInput);

    function ovalSvg() {
      var w = STAGE_W, h = STAGE_H, ry = OVAL.ry * h, rx = ry * 0.75, cx = OVAL.cx * w, cy = OVAL.cy * h;
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 " + w + " " + h);
      svg.setAttribute("aria-hidden", "true");
      svg.innerHTML =
        '<defs><mask id="sm-mask"><rect width="100%" height="100%" fill="white"/>' +
        '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="black"/></mask></defs>' +
        '<rect width="100%" height="100%" fill="rgba(0,0,0,0.45)" mask="url(#sm-mask)"/>' +
        '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry +
        '" fill="none" stroke="white" stroke-width="2" stroke-dasharray="8 5"/>';
      return svg;
    }
    function overlay(text) {
      return el("div", { class: "sm-stage-loading", role: "status" }, [el("div", { class: "sm-spinner sm-spinner--light" }), el("div", { text: text })]);
    }

    function showCamera() {
      var hasCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
      if (!hasCamera) return showUploadOnly();

      var video = el("video", { class: "sm-mirror", playsinline: "", autoplay: "", muted: "" });
      video.muted = true;
      var loading = overlay("Abrindo a câmera…");
      var stage = el("div", { class: "sm-stage" }, [video, ovalSvg(), loading]);
      var snap = el("button", { class: "sm-btn", type: "button", text: "Tirar foto", disabled: "" });
      render([
        el("p", { class: "sm-title", text: "Encaixe seu rosto no oval" }),
        el("p", { class: "sm-sub", text: "De frente, com luz natural, sem maquiagem pesada e sem filtro." }),
        stage,
        el("div", { class: "sm-actions" }, [
          snap,
          el("button", { class: "sm-link", type: "button", text: "Prefiro enviar uma foto", onclick: function () { stopCamera(); fileInput.click(); } })
        ]),
        el("p", { class: "sm-privacy", text: "🔒 A foto é analisada no seu aparelho e não é enviada nem armazenada." })
      ]);

      navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false
      }).then(function (s) {
        if (!modal.isConnected) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
        stream = s;
        video.srcObject = s;
        function ready() {
          if (loading.isConnected) loading.remove();
          snap.removeAttribute("disabled");
        }
        video.addEventListener("playing", ready, { once: true });
        video.addEventListener("loadeddata", ready, { once: true });
        snap.addEventListener("click", function () {
          var c = cropToStage(video, video.videoWidth, video.videoHeight);
          stopCamera();
          runAnalysis(c, true);
        });
      }).catch(function () {
        showUploadOnly("Não foi possível acessar a câmera. Você pode permitir o acesso nas configurações do navegador ou enviar uma selfie.");
      });
    }

    function showUploadOnly(msg) {
      render([
        el("p", { class: "sm-title", text: "Envie uma selfie" }),
        el("p", { class: "sm-sub", text: "De frente, com o rosto centralizado, luz natural e sem filtro." }),
        msg ? el("div", { class: "sm-msg sm-msg--warn", text: msg }) : null,
        el("div", { class: "sm-actions" }, [
          el("button", { class: "sm-btn", type: "button", text: "Tirar ou escolher foto", onclick: function () { fileInput.click(); } })
        ]),
        el("p", { class: "sm-privacy", text: "🔒 A foto é analisada no seu aparelho e não é enviada nem armazenada." })
      ]);
    }

    // Mostra a foto congelada no mesmo palco, com o carregamento por cima, e so entao analisa.
    function runAnalysis(canvas, mirrored) {
      var preview = canvas;
      if (mirrored) preview.classList.add("sm-mirror");
      render([
        el("p", { class: "sm-title", text: "Analisando seu tom" }),
        el("p", { class: "sm-sub", text: "Só um instante…" }),
        el("div", { class: "sm-stage" }, [preview, overlay("Analisando seu tom de pele…")])
      ]);
      setTimeout(function () {
        var a = analyzeCanvas(canvas);
        if (a.error) return showError(a.error);
        finish(recommend(a.skin, shades, cfg.productType), a.warn);
      }, 450);
    }

    function showError(msg) {
      render([
        el("p", { class: "sm-title", text: "Vamos tentar de novo" }),
        el("div", { class: "sm-msg sm-msg--error", text: msg }),
        el("div", { class: "sm-actions" }, [
          el("button", { class: "sm-btn", type: "button", text: "Tentar novamente", onclick: showCamera })
        ])
      ]);
    }

    // Fecha o modal, seleciona o tom recomendado no produto e avisa com um toast.
    function finish(res, warn) {
      var best = res.ranked[0], v = best.shade.variant;
      var scope = (root && root.closest(".shopify-section")) || document;
      close();
      if (selectVariant(v, scope)) showToast(best.shade.hex, v, warn, root);
    }

    showCamera();
    var closeBtn = dialog.querySelector(".sm-close");
    if (closeBtn) closeBtn.focus();
  }

  // Chamado pelo carregador (shade-match.js) quando o cliente clica no botao.
  window.ShadeMatch = {
    open: function (cfg, root) { openModal(cfg, buildShades(cfg), root); }
  };
})();
