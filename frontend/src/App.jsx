import { useEffect, useMemo, useRef, useState } from "react";
import "@tensorflow/tfjs";
import * as cocoSsd from "@tensorflow-models/coco-ssd";
import "./App.css";
import emptyImg from "./zee.png"; 

const MIN_SCORE = 0.2; 
const PALETTE = ["#2dd4bf", "#fbbf24", "#fb7185", "#60a5fa", "#a78bfa", "#a3e635", "#fb923c", "#22d3ee"];

const API = `http://${window.location.hostname}:5000`; 
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pct = (n) => Math.round(n * 100);
const timeLabel = (d) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function colorFor(label) {
  let h = 0;
  for (const ch of label) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function countBy(items, key) {
  const out = {};
  items.forEach((i) => {
    out[i[key]] = (out[i[key]] || 0) + 1;
  });
  return out;
}

function summarize(items) {
  if (items.length === 0) return "No objects found";
  return Object.entries(countBy(items, "label"))
    .sort((a, b) => b[1] - a[1])
    .map(([label, n]) => `${n} ${label}`)
    .join(", ");
}
function drawScene(canvas, img, detections) {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, W, H);

  const unit = Math.max(W, H) / 700; 
  const lineWidth = Math.max(2, 2.5 * unit);
  const fontSize = Math.max(13, 13 * unit);
  ctx.font = `700 ${fontSize}px Manrope, system-ui, sans-serif`;
  ctx.textBaseline = "middle";

  detections.forEach((d) => {
    const [x, y, w, h] = d.bbox;
    const color = colorFor(d.class);
    const arm = Math.min(w, h) * 0.22;

    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "square";

    ctx.globalAlpha = 0.35;
    ctx.strokeRect(x, y, w, h);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x, y + h, 1, -1],
      [x + w, y + h, -1, -1],
    ].forEach(([cx, cy, dx, dy]) => {
      ctx.moveTo(cx + dx * arm, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * arm);
    });
    ctx.stroke();

    const text =`${d.class} ${pct(d.score)}%`;
    const pad= fontSize* 0.55;
    const boxH= fontSize* 1.8;
    const boxW =ctx.measureText(text).width + pad * 2;
    const lx =Math.min(Math.max(0, x), W - boxW);
    const ly =y -boxH>=0?y-boxH:y;
    ctx.fillStyle = color;
    ctx.fillRect(lx, ly, boxW, boxH);
    ctx.fillStyle = "#0c1a22";
    ctx.fillText(text,lx+pad,ly+boxH / 2);
  });
}

const Icon = {
  dashboard: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="3" width="8" height="10" rx="1.5" />
      <rect x="13" y="3" width="8" height="6" rx="1.5" />
      <rect x="13" y="11" width="8" height="10" rx="1.5" />
      <rect x="3" y="15" width="8" height="6" rx="1.5" />
    </svg>
  ),
  detector: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
      <circle cx="12" cy="12" r="3.2" />
    </svg>
  ),
  upload: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 16V5m0 0L8 9m4-4 4 4M5 19h14" />
    </svg>
  ),
};
function Confetti() {
  const pieces = useMemo(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return Array.from({ length: 80 }, (_, i) => ({
      id: i,
      left: 5 + Math.random() * 90, 
      dx: (Math.random() - 0.5) * vw * 0.35, 
      dy: -(vh * (0.45 + Math.random() * 0.45)), 
      rot: (Math.random() - 0.5) * 1080, 
      size: 7 + Math.random() * 7,
      color: PALETTE[i % PALETTE.length],
      delay: Math.random() * 0.25,
      duration: 1.9 + Math.random() * 1.2,
      round: Math.random() > 0.6,
    }));
  }, []);

  return (
    <div className="confetti">
      <div aria-hidden="true">
        {pieces.map((p) => (
          <span
            key={p.id}
            style={{
              left: `${p.left}%`,
              width: p.size,
              height: p.round ? p.size : p.size * 1.7,
              background: p.color,
              borderRadius: p.round ? "50%" : 2,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              "--dx": `${p.dx}px`,
              "--dy": `${p.dy}px`,
              "--rot": `${p.rot}deg`,
            }}
          />
        ))}
      </div>
      <p className="cheer" role="status">
        Detection complete!
      </p>
    </div>
  );
}


export default function App() {
  const [page, setPage] = useState("dashboard");
  const [model, setModel] = useState(null);
  const [modelError, setModelError] = useState(false);

  const [img, setImg] = useState(null);
  const [fileName, setFileName] = useState("");
  const [preds, setPreds] = useState([]);
  const [status, setStatus] = useState("idle");
  const [threshold, setThreshold] = useState(0.5);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [history, setHistory] = useState([]);
  const [burst, setBurst] = useState(0);
  const [photoFile, setPhotoFile] = useState(null);
  const [backendDown, setBackendDown] = useState(false);

  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const urlRef = useRef(null);
  useEffect(() => {
    cocoSsd
      .load()
      .then(setModel)
      .catch(() => setModelError(true));
  }, []);
  async function loadHistory() {
    try {
      const res = await fetch(`${API}/api/scans`);
      if (!res.ok) throw new Error();
      const scans = await res.json();
      setHistory(
        scans.map((s) => ({
          id: s.id,
          name: s.name,
          thumb: s.photo_path ? API + s.photo_path : "",
          at: new Date(s.created_at.replace(" ", "T") + "Z"), // server time is UTC
          items: s.items.map((i) => ({ label: i.label, score: i.score })),
        }))
      );
      setBackendDown(false);
    } catch {
      setBackendDown(true);
    }
  }

  async function deleteScan(id) {
    try {
      const res = await fetch(`${API}/api/scans/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setHistory((list) => list.filter((x) => x.id !== id));
    } catch {
      setError("Could not delete the scan. Is the backend running?");
    }
  }

  async function clearHistory() {
    try {
      const res = await fetch(`${API}/api/scans`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      setHistory([]);
    } catch {
      setError("Could not clear the history. Is the backend running?");
    }
  }
  useEffect(() => {
    loadHistory();
  }, []);
  useEffect(() => {
    if (!burst) return;
    const t = setTimeout(() => setBurst(0), 4000);
    return () => clearTimeout(t);
  }, [burst]);
  useEffect(() => {
    if (!img || !canvasRef.current) return;
    const shown = status === "done" ? preds.filter((p) => p.score >= threshold) : [];
    drawScene(canvasRef.current, img, shown);
  }, [img, status, preds, threshold, page]);

  function loadFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file (JPG, PNG or WebP).");
      return;
    }
    setError("");
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(file);
    urlRef.current = url;

    const image = new Image();
    image.onload = () => {
      setImg(image);
      setPhotoFile(file);
      setFileName(file.name);
      setPreds([]);
      setStatus("ready");
    };
    image.onerror = () => setError("This image could not be opened. Try another file.");
    image.src = url;
  }

  async function detect() {
    if (!model || !img) return;
    setError("");
    setStatus("detecting");
    await wait(100);
    try {
      const [found] = await Promise.all([model.detect(img, 20, MIN_SCORE), wait(1100)]);
      setPreds(found);
      setStatus("done");

      const kept = found.filter((p) => p.score >= threshold);
      if (kept.length > 0) setBurst(Date.now()); // celebrate
      try {
        const form = new FormData();
        form.append("name", fileName);
        form.append(
          "detections",
          JSON.stringify(kept.map((p) => ({ label: p.class, score: p.score, bbox: p.bbox })))
        );
        form.append("photo", photoFile);
        const res = await fetch(`${API}/api/scans`, { method: "POST", body: form });
        if (!res.ok) throw new Error();
        await loadHistory();
      } catch {
        setError("Detection finished, but the scan could not be saved. Check that the backend is running and the image is under 5 MB.");
      }
    } catch {
      setError("Detection failed. Please try a different image.");
      setStatus("ready");
    }
  }

  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    loadFile(e.dataTransfer.files[0]);
  }
  const visible = preds.filter((p) => p.score >= threshold);
  const resultCounts = Object.entries(countBy(visible.map((p) => ({ label: p.class })), "label")).sort(
    (a, b) => b[1] - a[1]
  );
  const allItems = history.flatMap((h) => h.items);
  const classCounts = countBy(allItems, "label");
  const top = Object.entries(classCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const maxCount = top.length ? top[0][1] : 1;
  const avgConf = allItems.length
    ? `${pct(allItems.reduce((sum, i) => sum + i.score, 0) / allItems.length)}%`
    : "-";

  const modelLabel = modelError ? "Model failed to load" : model ? "Model ready" : "Loading model...";
  const modelState = modelError ? "error" : model ? "ready" : "loading";

  const dashboardPage = (
    <>
      <header className="page-head">
        <h1>Dashboard</h1>
        <p>A summary of your saved scans.</p>
      </header>

      {backendDown && (
        <p className="notice" role="alert">
          Could not reach the backend. Start it (node server.js in the backend folder) to see your saved scans.
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      {history.length === 0 ? (
        <div className="empty-wrap">
        <div className="empty">
          <h2>No scans yet</h2>
          <p>Upload an image and the model will find and count the objects in it.</p>
          <button
            className={`btn primary ${!model && !modelError ? "is-loading" : ""}`}
            onClick={() => setPage("detector")}
            disabled={!model}
          >
            {!model && !modelError && <span className="btn-spinner" />}
            {modelError ? "Model failed to load" : !model ? "Loading model..." : "Detect objects"}
          </button>
        </div>
        <img className="empty-img" src={emptyImg} alt="" />
        </div>
      ) : (
        <>
          <div className="summary">
            <div className="figure">
              <strong>{history.length}</strong>
    <span>Images analyzed</span>           </div>
            <div className="figure">
              <strong>{allItems.length}</strong>              <span>Objects found</span>
 </div>
            <div className="figure">
              <strong>{Object.keys(classCounts).length}</strong>
              <span>Object types</span>
            </div>
            <div className="figure">
              <strong>{avgConf}</strong>
              <span>Average confidence</span>
            </div>
          </div>
          <div className="cols">
   <section className="panel">
              <h2>Most detected</h2>
              {top.length === 0 && <p className="muted">No objects were found yet.</p>}
              {top.map(([label, n]) => (
                <div className="bar-row" key={label}>
                  <span className="bar-label">{label}</span>
     <div className="bar-track">                    <div className="bar-fill" style={{ width: `${(n / maxCount) * 100}%` }} />
                  </div>
            <span className="bar-count">{n}</span>
                </div>
       ))}
            </section>

   <section className="panel">
              <div className="panel-head">
                <h2>Recent scans</h2>
         <button className="link" onClick={clearHistory}>
                  Clear history
</button>
              </div>
              <ul className="recent">
    {history.slice(0, 6).map((h) => (
                  <li key={h.id}>
                    <img src={h.thumb} alt="" />
   <div>
                      <strong title={h.name}>{h.name}</strong>
       <span>{summarize(h.items)}</span>
                    </div>
  <time>{timeLabel(h.at)}</time>
                    <button
                      className="del"
                      title="Delete this scan"
      aria-label={`Delete scan ${h.name}`}
                      onClick={() => deleteScan(h.id)}
                  >                      <svg viewBox="0 0 24 24" aria-hidden="true">
     <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5" />                      </svg>
                    </button>
     </li>
                ))}              </ul>
            </section>
          </div>
        </>
      )}
    </>
  );

  const detectorPage = (
    <>
      <header className="page-head">
        <h1>Detector</h1>
        <p>Upload an image to find and count the objects in it.</p>
      </header>

      <div className="detector">
        <div className="stage-col">
          {!img ? (
            <div
    className={`dropzone ${dragging ? "is-over" : ""}`}              role="button"
         tabIndex={0}
              onClick={() => fileRef.current.click()}              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
  e.preventDefault();                  fileRef.current.click();
                }
 }}
              onDragOver={(e) => {
                e.preventDefault();                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <span className="drop-icon">{Icon.upload}</span>
              <h2>Drop an image here</h2>
              <p>or click to browse. JPG, PNG and WebP work.</p>
     </div>          ) : (
            <div className="stage">
              <div className="viewport">
                <canvas ref={canvasRef} className="scene" />            <span className="mark tl" />
        <span className="mark tr" />                <span className="mark bl" />
                <span className="mark br" />
                {status === "detecting" && (
                  <div className="scan" role="status" aria-live="polite">
                    <div className="scan-line" />
                    <div className="scan-badge">
                      <span className="spinner" />
                      Analyzing image...
                    </div>
                  </div>
                )}
              </div>

              <div className="stage-bar">
                <span className="file-name" title={fileName}>
                  {fileName}
                </span>
                <div className="actions">
                  <button
                    className="btn ghost"
                    onClick={() => fileRef.current.click()}
                    disabled={status === "detecting"}
                  >
                    Change image
                  </button>
                  <button
                    className={`btn primary ${status === "detecting" ? "is-loading" : ""}`}
                    onClick={detect}
                    disabled={!model || status === "detecting"}
                  >
                    {status === "detecting" && <span className="btn-spinner" />}
                    {!model
                      ? "Loading model..."
                      : status === "detecting"
                      ? "Detecting..."
                      : status === "done"
                      ? "Detect again"
                      : "Detect objects"}
                  </button>
                </div>
              </div>
            </div>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              loadFile(e.target.files[0]);
              e.target.value = "";
            }}
          />
          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}
        </div>

        <aside className="results">
          <h2>Results</h2>

          {status === "idle" && (
            <p className="muted">
              Results appear here after you analyze an image. The model recognizes 80 everyday object types, such as
              people, vehicles, laptops and bottles.
            </p>
          )}

          {status === "ready" && <p className="muted">Select Detect objects to scan this image.</p>}

          {status === "detecting" && (
            <div className="skeletons" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          )}

          {status === "done" && (
            <>
              {visible.length === 0 ? (
                <p className="muted">
                  No objects found at this confidence. Lower the minimum confidence or try another image.
                </p>
              ) : (
                <>
                  <p className="total">
                    <strong>{visible.length}</strong> {visible.length === 1 ? "object" : "objects"} found
                  </p>
                  <div className="chips">
                    {resultCounts.map(([label, n]) => (
                      <span className="chip" key={label}>
                        <i style={{ background: colorFor(label) }} />
                        {n} {label}
                      </span>
                    ))}
                  </div>
                  <ul className="found">
                    {visible.map((p, i) => (
                      <li key={i}>
                        <i style={{ background: colorFor(p.class) }} />
                        <span>{p.class}</span>
                        <em>{pct(p.score)}%</em>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <div className="slider">
                <label htmlFor="conf">
                  Minimum confidence <strong>{pct(threshold)}%</strong>
                </label>
                <input
                  id="conf"
                  type="range"
                  min={MIN_SCORE}
                  max="0.9"
                  step="0.05"
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                />
              </div>
            </>
          )}
        </aside>
      </div>
    </>
  );

  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
            <circle cx="12" cy="12" r="2.4" />
          </svg>
          <span>ZeeVision</span>
        </div>

        <nav className="nav">
          <button className={page === "dashboard" ? "active" : ""} onClick={() => setPage("dashboard")}>
            {Icon.dashboard}
            <span>Dashboard</span>
          </button>
          <button className={page === "detector" ? "active" : ""} onClick={() => setPage("detector")}>
            {Icon.detector}
            <span>Detector</span>
          </button>
        </nav>

        <div className={`model-state ${modelState}`}>
          <i />
          {modelLabel}
        </div>
      </aside>

      <main className="main">{page === "dashboard" ? dashboardPage : detectorPage}</main>

      {burst > 0 && <Confetti key={burst} />}
    </div>
  );
}