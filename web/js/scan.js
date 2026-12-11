// Phone page /scan.html (owner: Balaji): read a pack's QR code, check it, record it with POST /api/qr/scan.
// Standalone: no app shell, no imports. jsQR comes from /js/vendor/jsQR.js (a classic script, global `jsQR`).

const $ = (id) => document.getElementById(id);
const SECTIONS = ["qrl-start", "qrl-camera", "qrl-pack", "qrl-done"];
const AGG_KEY = "qrl.aggregator";

let current = null;      // the /api/qr/check answer for the code being handled
let stream = null;       // live camera MediaStream
let camTimer = 0;

// ----------------------------------------------------------------- helpers
function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") e.className = v; else e.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k);
  return e;
}
// replaceChildren() would print a null child as the text "null", so drop empty ones
const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
const show = (id) => SECTIONS.forEach((s) => { $(s).hidden = s !== id; });
const hhmm = (iso) => (iso || "").slice(11, 16);
const fmtKg = (kg) => (kg >= 1 ? kg.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : String(+kg.toFixed(3)));
const fmtT = (t) => t.toLocaleString("en-IN", { maximumFractionDigits: 3 });

function store(key, value) {
  try { if (value === undefined) return localStorage.getItem(key) || ""; localStorage.setItem(key, value); } catch { /* private mode */ }
  return "";
}

async function api(method, path, body) {
  let r;
  try {
    r = await fetch(path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    return { status: 0, data: { error: "Can't reach the laptop. Check that the phone is on the same Wi-Fi and the server is running." } };
  }
  let data = null;
  try { data = await r.json(); } catch { data = { error: `Server answered ${r.status}` }; }
  return { status: r.status, data };
}

// Plain words for the server's validation errors ("ValueError: kg -3.0 is out of range").
const plain = (msg) => (msg || "Something went wrong.").replace(/^\w+Error: /, "").replace(/^./, (c) => c.toUpperCase());

// ----------------------------------------------------------------- decoding
function decodeCanvas(source, w, h, maxSide, inversion) {
  const k = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
  const c = document.createElement("canvas");
  c.width = cw; c.height = ch;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(source, 0, 0, cw, ch);
  const hit = window.jsQR(g.getImageData(0, 0, cw, ch).data, cw, ch, { inversionAttempts: inversion });
  return hit ? hit.data : null;
}

function loadImage(file) {
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error("not an image")); };
    img.src = url;
  });
}

const tick = () => new Promise((r) => setTimeout(r, 0));   // let the "Reading…" message paint between tries

async function decodePhoto(file) {
  const img = await loadImage(file);
  const w = img.naturalWidth, h = img.naturalHeight;
  // ~1000 px first (fast, and big phone photos decode better downscaled), then other sizes, then light-on-dark codes.
  // (jsQR 1.4.0 crashes on inversionAttempts "onlyInvert", so inverted tries use "invertFirst".)
  const tries = [[1000, "dontInvert"], [1600, "dontInvert"], [600, "dontInvert"], [1000, "invertFirst"], [2400, "invertFirst"]];
  for (const [side, inv] of tries) {
    if (side > 1000 && Math.max(w, h) <= 1000 && inv === "dontInvert") continue;    // same as the first try
    let code = null;
    try { code = decodeCanvas(img, w, h, side, inv); } catch { /* try the next size */ }
    if (code) return code;
    await tick();
  }
  if (await hasDetector()) {                                // last resort where the browser has its own reader
    try { const r = await new window.BarcodeDetector({ formats: ["qr_code"] }).detect(img); if (r[0]) return r[0].rawValue; } catch { /* ignore */ }
  }
  return null;
}

let detectorOk;
async function hasDetector() {
  if (detectorOk === undefined) {
    try { detectorOk = "BarcodeDetector" in window && (await window.BarcodeDetector.getSupportedFormats()).includes("qr_code"); }
    catch { detectorOk = false; }
  }
  return detectorOk;
}

// ----------------------------------------------------------------- start screen
function startMsg(text, bad) {
  $("qrl-start-msg").textContent = text || "";
  $("qrl-start-msg").classList.toggle("qrl-bad", !!bad);
}

$("qrl-file").addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = "";                   // so the same photo can be picked again
  if (!file) return;
  startMsg("Reading the code…");
  let code = null;
  try { code = await decodePhoto(file); } catch { startMsg("That file isn't a photo this browser can open. Try again.", true); return; }
  if (!code) { startMsg("No QR code found in that photo. Move closer so the code fills most of the frame, and keep it sharp.", true); return; }
  handleCode(code);
});

$("qrl-code-use").addEventListener("click", () => {
  const code = $("qrl-code-text").value.trim();
  if (!code) { startMsg("Type or paste the code text first.", true); return; }
  handleCode(code);
});

// ----------------------------------------------------------------- live camera
const canCamera = window.isSecureContext && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function";
$("qrl-cam-btn").hidden = !canCamera;
$("qrl-cam-note").hidden = !!canCamera;

$("qrl-cam-btn").addEventListener("click", startCamera);
$("qrl-cam-stop").addEventListener("click", () => { stopCamera(); show("qrl-start"); });

async function startCamera() {
  startMsg("");
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
  } catch (err) {
    startMsg(err && err.name === "NotAllowedError" ? "Camera permission was refused. Use Take photo." : "Couldn't open the camera. Use Take photo.", true);
    return;
  }
  const video = $("qrl-video");
  video.srcObject = stream;
  show("qrl-camera");
  try { await video.play(); } catch { /* autoplay attribute covers it */ }
  const detector = (await hasDetector()) ? new window.BarcodeDetector({ formats: ["qr_code"] }) : null;
  $("qrl-cam-msg").textContent = "Point the camera at the QR code.";
  const loop = async () => {
    if (!stream) return;
    let code = null;
    if (video.readyState >= 2 && video.videoWidth) {
      try {
        if (detector) { const r = await detector.detect(video); code = r[0] ? r[0].rawValue : null; }
        else code = decodeCanvas(video, video.videoWidth, video.videoHeight, 640, "dontInvert");
      } catch { /* a bad frame; keep going */ }
    }
    if (code) { stopCamera(); handleCode(code); return; }
    camTimer = setTimeout(loop, 150);
  };
  loop();
}

function stopCamera() {
  clearTimeout(camTimer);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  $("qrl-video").srcObject = null;
}

// ----------------------------------------------------------------- check and show the pack
async function handleCode(code) {
  startMsg("Checking…");
  const { status, data } = await api("GET", "/api/qr/check?attempt=1&code=" + encodeURIComponent(code));   // attempt=1: a repeat serial shows on the laptop too
  if (status !== 200) { show("qrl-start"); startMsg(plain(data.error), true); return; }
  startMsg("");
  current = data;
  renderPack(data);
  show("qrl-pack");
  window.scrollTo(0, 0);
}

function row(label, value, mono) {
  return el("div", { class: "qrl-kv" }, el("dt", {}, label), el("dd", mono ? { class: "qrl-mono" } : {}, value));
}

function renderPack(c) {
  const p = c.pack;
  const card = $("qrl-pack-card");
  const form = $("qrl-form-msg");
  form.textContent = "";
  $("qrl-submit").disabled = false;
  card.className = "qrl-card-r";
  const dupStop = p.registered && c.duplicate;   // a repeat serial: nothing to fill in, only the red card and Scan next
  $("qrl-form").hidden = dupStop;
  $("qrl-dup-next").hidden = !dupStop;

  if (p.registered) {
    const dup = c.duplicate;
    card.classList.add(dup ? "qrl-is-bad" : "qrl-is-ok");
    fill(card, 
      dup ? el("div", { class: "qrl-flag qrl-flag-bad" }, `Duplicate: already scanned at ${hhmm(c.first.time)}`)
          : el("div", { class: "qrl-flag qrl-flag-ok" }, "Registered pack"),
      el("div", { class: "qrl-brand" }, c.brand_name),
      p.product ? el("div", { class: "qrl-product" }, p.product) : null,
      el("dl", {},
        row("Material", `${p.material} · ${c.material_name || ""}`),
        row("Plastic", `${p.grams} g`),
        row("Serial", p.serial, true)),
      dup ? el("p", { class: "qrl-small" }, "Each printed code counts once. A second scan of the same serial is refused, so one sheet can't be scanned many times.") : null);
    $("qrl-brand-field").hidden = true;
    $("qrl-kg-label").textContent = "Weight, kg";
    $("qrl-kg").value = String(+(p.grams / 1000).toFixed(3));
    $("qrl-kg-hint").textContent = `Pack weight filled in. Weighed a whole bale of these? Enter the bale weight instead.`;
    $("qrl-submit").disabled = !!dup;
  } else {
    card.classList.add("qrl-is-warn");
    const text = p.code.length > 80 ? p.code.slice(0, 77) + "…" : p.code;
    fill(card, 
      el("div", { class: "qrl-flag qrl-flag-warn" }, "Unregistered pack"),
      el("div", { class: "qrl-product" }, "A real shop pack: its code is not in our EPR1 format."),
      el("dl", {}, row("Code", text, true)),
      el("p", { class: "qrl-note qrl-warn-note" }, "Unserialised: uniqueness can't be proven."),
      c.duplicate ? el("p", { class: "qrl-small" }, `This phone sent this code at ${c.first.time.slice(11, 19)}. Wait 10 s before recording another pack of the same product.`) : null);
    const sel = $("qrl-brand");
    sel.replaceChildren(el("option", { value: "" }, "Choose a brand…"), ...c.brands.map((b) => el("option", { value: b.id }, `${b.name} (${b.id})`)));
    $("qrl-brand-field").hidden = false;
    $("qrl-kg-label").textContent = "Weight, kg (required)";
    $("qrl-kg").value = "";
    $("qrl-kg-hint").textContent = "Weigh the pack or the bale and enter it in kg.";
  }
  $("qrl-agg").value = store(AGG_KEY);
  $("qrl-gps-row").hidden = !(window.isSecureContext && "geolocation" in navigator);
}

$("qrl-cancel").addEventListener("click", () => { current = null; show("qrl-start"); });

// ----------------------------------------------------------------- submit
function position(timeoutMs) {
  // optional: resolves null on refusal, error or timeout, never blocks the submit for long
  return new Promise((ok) => {
    const t = setTimeout(() => ok(null), timeoutMs);
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => { clearTimeout(t); ok({ lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5) }); },
        () => { clearTimeout(t); ok(null); }, { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 });
    } catch { clearTimeout(t); ok(null); }
  });
}

$("qrl-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!current) return;
  const p = current.pack, msg = $("qrl-form-msg");
  const body = { code: p.code };
  if (!p.registered) {
    body.brand_id = $("qrl-brand").value;
    if (!body.brand_id) { msg.textContent = "Choose which brand this pack belongs to."; $("qrl-brand").focus(); return; }
  }
  const kgText = $("qrl-kg").value.trim().replace(",", ".");
  if (kgText) {
    const kg = Number(kgText);
    if (!(kg > 0 && kg <= 5000)) { msg.textContent = "Enter a weight between 0.001 and 5000 kg."; $("qrl-kg").focus(); return; }
    body.kg = kg;
  } else if (!p.registered) { msg.textContent = "Enter the weight in kg."; $("qrl-kg").focus(); return; }
  const agg = $("qrl-agg").value.trim();
  if (agg) body.aggregator = agg;
  store(AGG_KEY, agg);

  const btn = $("qrl-submit");
  btn.disabled = true;
  msg.textContent = "";
  if (!$("qrl-gps-row").hidden && $("qrl-gps").checked) {
    btn.textContent = "Getting location…";
    const pos = await position(4000);
    if (pos) Object.assign(body, pos);
  }
  btn.textContent = "Sending…";
  const { status, data } = await api("POST", "/api/qr/scan", body);
  btn.textContent = "Submit";
  btn.disabled = false;
  showOutcome(status, data, body);
});

function showOutcome(status, d, sent) {
  const box = $("qrl-outcome");
  box.className = "qrl-outcome";
  if (status === 200) {
    const s = d.scan, b = d.brand;
    box.classList.add("qrl-is-ok");
    fill(box, 
      el("div", { class: "qrl-big-word" }, "Recorded"),
      el("div", { class: "qrl-brand" }, s.brand_name),
      el("dl", {},
        row("This scan", `${fmtKg(s.kg)} kg`),
        row("Brand total scanned back", `${fmtT(b.qr_scanned)} t`),
        row("Of certificates claimed", `${(b.ratio * 100).toFixed(2)} %`),
        s.serial ? row("Serial", s.serial, true) : null,
        s.lat != null ? row("Location", `${s.lat}, ${s.lon}`, true) : null),
      d.serialised ? null : el("p", { class: "qrl-note qrl-warn-note" }, "Unserialised pack: uniqueness can't be proven."));
  } else if (status === 409) {
    box.classList.add("qrl-is-bad");
    const first = d.first || {};
    fill(box, 
      el("div", { class: "qrl-big-word" }, d.serialised === false ? "Already sent" : "Duplicate"),
      el("p", { class: "qrl-lede" }, d.serialised === false ? d.message : `Already scanned at ${hhmm(first.time)}. Not counted again.`),
      first.brand_name ? el("dl", {}, row("Brand", first.brand_name), first.serial ? row("Serial", first.serial, true) : null) : null);
  } else {
    box.classList.add("qrl-is-bad");
    fill(box, 
      el("div", { class: "qrl-big-word" }, "Not recorded"),
      el("p", { class: "qrl-lede" }, plain(d && d.error)));
  }
  show("qrl-done");
  window.scrollTo(0, 0);
}

const scanNext = () => { current = null; startMsg(""); show("qrl-start"); window.scrollTo(0, 0); };
$("qrl-next").addEventListener("click", scanNext);
$("qrl-dup-next").addEventListener("click", scanNext);

window.addEventListener("pagehide", stopCamera);
document.addEventListener("visibilitychange", () => { if (document.hidden && stream) { stopCamera(); show("qrl-start"); } });
