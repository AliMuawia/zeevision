const express = require("express");
const cors = require("cors");
const Database = require("better-sqlite3");
const path = require("path");
const multer = require("multer");
const fs = require("fs");

const app = express();
app.use(cors());
app.use(express.json());

// ---------- database ----------
const db = new Database(path.join(__dirname, "zeevision.db"));
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS scans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    photo_path TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS detections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scan_id INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    score REAL NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    w REAL NOT NULL,
    h REAL NOT NULL
  );
`);

// ---------- photo uploads (this must come BEFORE the routes that use `upload`) ----------
const uploadDir = path.join(__dirname, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });
app.use("/uploads", express.static(uploadDir));

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname)),
  }),
  limits: { fileSize: 5 * 1024 * 1024 }, // max 5 MB
  fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith("image/")),
});

// ---------- routes ----------
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "ZeeVision backend is running" });
});

// If the data is bad, remove the uploaded photo and send an error
function reject(req, res, message) {
  if (req.file) fs.unlink(req.file.path, () => {});
  return res.status(400).json({ error: message });
}

app.post("/api/scans", upload.single("photo"), (req, res) => {
  const name = (req.body.name || "").trim();
  if (!name) return reject(req, res, "name is required");

  let detections;
  try {
    detections = JSON.parse(req.body.detections || "[]");
  } catch {
    return reject(req, res, "detections must be valid JSON");
  }

  const valid =
    Array.isArray(detections) &&
    detections.every(
      (d) =>
        typeof d.label === "string" &&
        typeof d.score === "number" &&
        Array.isArray(d.bbox) &&
        d.bbox.length === 4 &&
        d.bbox.every(Number.isFinite)
    );
  if (!valid) return reject(req, res, "each detection needs label, score and bbox [x, y, w, h]");

  const insertScan = db.prepare("INSERT INTO scans (name, photo_path) VALUES (?, ?)");
  const insertDetection = db.prepare(
    "INSERT INTO detections (scan_id, label, score, x, y, w, h) VALUES (?, ?, ?, ?, ?, ?, ?)"
  );

  // transaction: the scan and all its detections are saved together, or not at all
  const save = db.transaction(() => {
    const info = insertScan.run(name, req.file ? "/uploads/" + req.file.filename : null);
    for (const d of detections) {
      const [x, y, w, h] = d.bbox;
      insertDetection.run(info.lastInsertRowid, d.label, d.score, x, y, w, h);
    }
    return info.lastInsertRowid;
  });

  try {
    const id = save();
    const scan = db.prepare("SELECT * FROM scans WHERE id = ?").get(id);
    res.status(201).json({ ...scan, count: detections.length });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// ---------- read routes (GET) ----------

// Each scan with its list of detected objects (label + score)
function withItems(scans) {
  const getItems = db.prepare("SELECT label, score FROM detections WHERE scan_id = ?");
  return scans.map((s) => ({ ...s, items: getItems.all(s.id) }));
}

app.get("/api/scans", (req, res) => {
  const scans = db.prepare("SELECT * FROM scans ORDER BY id DESC").all();
  res.json(withItems(scans));
});

// One scan with every detection and its box position
app.get("/api/scans/:id", (req, res) => {
  const scan = db.prepare("SELECT * FROM scans WHERE id = ?").get(req.params.id);
  if (!scan) return res.status(404).json({ error: "Scan not found" });

  const detections = db
    .prepare("SELECT label, score, x, y, w, h FROM detections WHERE scan_id = ?")
    .all(scan.id);
  res.json({ ...scan, detections });
});

// Numbers for the dashboard
app.get("/api/stats", (req, res) => {
  const totals = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM scans) AS scans,
              COUNT(*) AS objects,
              COUNT(DISTINCT label) AS types,
              AVG(score) AS avg_score
       FROM detections`
    )
    .get();

  const top = db
    .prepare("SELECT label, COUNT(*) AS count FROM detections GROUP BY label ORDER BY count DESC LIMIT 6")
    .all();

  res.json({ ...totals, top });
});

// ---------- delete routes ----------

function removePhoto(photoPath) {
  if (photoPath) fs.unlink(path.join(__dirname, photoPath), () => {});
}

// Delete one scan (its detections go with it because of ON DELETE CASCADE)
app.delete("/api/scans/:id", (req, res) => {
  const scan = db.prepare("SELECT * FROM scans WHERE id = ?").get(req.params.id);
  if (!scan) return res.status(404).json({ error: "Scan not found" });

  db.prepare("DELETE FROM scans WHERE id = ?").run(scan.id);
  removePhoto(scan.photo_path);
  res.json({ success: true });
});

// Delete every scan (the "Clear history" button)
app.delete("/api/scans", (req, res) => {
  const scans = db.prepare("SELECT photo_path FROM scans").all();
  db.prepare("DELETE FROM scans").run();
  scans.forEach((s) => removePhoto(s.photo_path));
  res.json({ success: true });
});

// Turn upload errors (for example a file over 5 MB) into a clean JSON message
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: "Server error" });
});

// ---------- start ----------
app.listen(5000, "0.0.0.0", () => {
  console.log("Server running on port 5000");
});